// Node-only bridge: resolve IPv4 once, reject non-public IPs, then pin the
// actual TLS connection to the approved address. No DNS rebinding window.
import {resolve4} from 'node:dns/promises';
import {request} from 'node:https';
import {isIPv4} from 'node:net';
import {redirectTarget,HOP_TIMEOUT} from '../cloud/quick.mjs';
export function isPublicIPv4(ip){
 if(!isIPv4(ip))return false;
 const [a,b,c]=ip.split('.').map(Number);
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export async function localQuick(req,{resolve=resolve4,head=pinnedHead}={}){
 let hostname='',timer;
 try{
  const url=redirectTarget(req.url,req.url);
  if(req.method!=='GET')throw Error('Invalid bridge request');
  const parsed=new URL(url);hostname=parsed.hostname;const start=Date.now();
  const requested=Number(req.headers.get('X-Pulse-Timeout')||HOP_TIMEOUT);
  const timeout=Number.isFinite(requested)?Math.max(1,Math.min(HOP_TIMEOUT,Math.floor(requested))):HOP_TIMEOUT;
  const addresses=await Promise.race([resolve(hostname),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('DNS timed out')),Math.min(3000,timeout))})]);clearTimeout(timer);
  if(!addresses.length||addresses.some(ip=>!isPublicIPv4(ip)))throw Error('Non-public or unavailable DNS address');
  const remaining=timeout-(Date.now()-start);if(remaining<=0)throw Error('Deadline reached');
  const result=await head(hostname,addresses[0],remaining,parsed.pathname+parsed.search);
  return Response.json({code:result.code,location:result.location,ms:Date.now()-start});
 }catch(e){console.warn('[Local quick check]',hostname,'Network or destination validation failed');return Response.json({error:'No response'},{status:502});}
 finally{clearTimeout(timer);}
}
function pinnedHead(hostname,ip,timeout,path){
 return new Promise((resolve,reject)=>{
  const req=request({hostname:ip,servername:hostname,port:443,method:'HEAD',path,agent:false,headers:{Host:hostname,'User-Agent':'PulseQuickCheck/2.2',Accept:'*/*'},signal:AbortSignal.timeout(timeout)},res=>{res.destroy();resolve({code:res.statusCode,location:typeof res.headers.location==='string'?res.headers.location.slice(0,2049):null});});
  req.on('error',reject);req.end();
 });
}
