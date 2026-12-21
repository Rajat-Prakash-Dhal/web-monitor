import {DAY,classify} from './core.mjs';
import {first} from './db.mjs';
export const QUICK_LIMIT=100, QUICK_GAP=10000, MAX_REDIRECTS=5, HOP_TIMEOUT=8000, CHECK_TIMEOUT=25000;
// Initial input is an HTTPS domain root; redirects can include safe HTTPS paths.
// No incoming headers, cookies, credentials, nonstandard ports or IP literals.
export function normalizeDomain(value){
 if(typeof value!=='string'||value.length>253||!value.trim())throw Error('Enter a public website domain.');
 const raw=value.trim();
 if(!/^(?:https:\/\/)?[a-z0-9.-]+\/?$/i.test(raw))throw Error('Use a domain such as github.com or https://github.com (no paths, ports or queries).');
 const hostname=new URL(raw.toLowerCase().startsWith('https://')?raw:'https://'+raw).hostname;
 const parts=hostname.split('.');
 if(parts.length<2||!parts.every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p))||!/[a-z]/.test(parts.at(-1))||!/^([a-z]{2,63}|xn--[a-z0-9-]+)$/.test(parts.at(-1))||/\.(local|localhost|internal|test|invalid|onion|lan|home|arpa|corp|example)$/.test(hostname))throw Error('Enter a public DNS hostname, not an IP or private network name.');
 return 'https://'+hostname+'/';
}
async function limitedJSON(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))throw Error('Expected a JSON request.');
 const reader=req.body?.getReader();if(!reader)throw Error('Missing website domain.');
 let size=0,parts=[];
 while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>512){await reader.cancel();throw Error('Request too large.');}parts.push(value);}
 const bytes=new Uint8Array(size);let pos=0;for(const part of parts){bytes.set(part,pos);pos+=part.byteLength;}
 const body=JSON.parse(new TextDecoder().decode(bytes));
 return normalizeDomain(body?.url);
}
// Resolve relative Location values ourselves; validate each destination before
// reserving another request. The URL parser canonicalizes numeric/IP variants.
export function redirectTarget(location,base){
 if(typeof location!=='string'||!location.trim()||location.length>2048||/[\\\x00-\x20\x7f]/.test(location))throw Error('Missing or invalid redirect location');
 const u=new URL(location,base);
 if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Redirect must use public HTTPS without credentials or custom ports');
 normalizeDomain(u.origin);
 u.hash='';
 if(u.href.length>2048)throw Error('Redirect URL too long');
 return u.href;
}
// Omit redirect query values and fragments from UI output (and never log them).
const displayUrl=value=>{const u=new URL(value);return u.origin+u.pathname+(u.search?'?…':'');};
const redirects=new Set([301,302,303,307,308]);
const statusDetail=code=>code===405||code===501?'This site may not support HEAD requests.':code>=500?'Server or intermediary returned an error; one check is not an outage.':code>=400?'HTTP request was restricted or unsuccessful.':code>=300?'Received an HTTP 3xx response without a supported redirect.':'Website responded to the HTTPS request.';
export async function quickCheck(req,env,now,send,fetcher=fetch){
 const mode=env.QUICK_CHECK_MODE;
 if(mode!=='public'&&!(mode==='local'&&env.QUICK_FETCH))return send({error:'Quick checks are disabled on this backend.'},503);
 let url;
 try{url=await limitedJSON(req);}catch(e){return send({error:e instanceof SyntaxError?'Invalid JSON request.':e.message},400);}
 const own=[new URL(req.url).hostname,...String(env.FRONTEND_ORIGIN||'').split(',').map(s=>{try{return new URL(s.trim()).hostname}catch{return ''}})];
 if(own.includes(new URL(url).hostname))return send({error:'Checking this Pulse instance is disabled.'},400);
 // First slot also enforces the cooldown between check submissions.
 const day=Math.floor(now/DAY);
 const reservation=await first(env.DB,`INSERT INTO quick_check_budget(id,day,used,last_at) VALUES(1,?,1,?)
 ON CONFLICT(id) DO UPDATE SET day=excluded.day,used=CASE WHEN quick_check_budget.day<excluded.day THEN 1 ELSE quick_check_budget.used+1 END,last_at=excluded.last_at
 WHERE excluded.last_at>=quick_check_budget.last_at+? AND (quick_check_budget.day<excluded.day OR (quick_check_budget.day=excluded.day AND quick_check_budget.used<?))
 RETURNING used`,day,now,QUICK_GAP,QUICK_LIMIT);
 if(!reservation)return send({error:"Quick checks are busy or today’s shared limit is reached. Try again in 10 seconds; the daily budget resets at midnight UTC."},429);
 const start=Date.now(),chain=[],visited=new Set();let current=url,code=null,note='',stop=null,charged=1,complete=false;
 for(let hop=0;hop<=MAX_REDIRECTS;hop++){
  const remaining=CHECK_TIMEOUT-(Date.now()-start);
  if(remaining<=0){stop='timeout';note='Total check time limit reached before reaching a final destination.';break;}
  if(hop>0){
   // A separate atomic reservation for each actual outbound attempt, without
   // changing the submission cooldown. Stop at the UTC rollover rather than
   // borrowing from a different day's counter (including another isolate).
   if(Math.floor((now+Date.now()-start)/DAY)!==day){stop='quota';note='UTC day changed during the check; try again.';break;}
   let next;
   try{next=await first(env.DB,'UPDATE quick_check_budget SET used=used+1 WHERE id=1 AND day=? AND used<? RETURNING used',day,QUICK_LIMIT);}
   catch{stop='quota';note='Unable to reserve another request. Redirect check stopped.';break;}
   if(!next){stop='quota';note='Shared daily request budget reached before the final destination.';break;}
   charged++;
  }
  visited.add(current);
  const hopStart=Date.now();let received=null,location=null,latency=null;
  try{
   const timeout=Math.max(1,Math.min(HOP_TIMEOUT,CHECK_TIMEOUT-(Date.now()-start)));
   if(mode==='local'){
    const response=await env.QUICK_FETCH.fetch(current,{method:'GET',headers:{'X-Pulse-Timeout':String(timeout)},signal:AbortSignal.timeout(timeout)});
    const result=await response.json();
    if(!response.ok||!Number.isInteger(result.code)||result.code<200||result.code>599)throw Error('No response');
    received=result.code;location=result.location;latency=Number.isFinite(result.ms)?Math.max(0,Math.round(result.ms)):Date.now()-hopStart;
   }else{
    const response=await fetcher(current,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(timeout),headers:{'User-Agent':'PulseQuickCheck/2.2',Accept:'*/*'}});
    received=response.status;location=response.headers.get('Location');latency=Math.max(0,Date.now()-hopStart);
    await response.body?.cancel().catch(()=>{});
   }
  }catch{chain.push({url:displayUrl(current),code:null,ms:Math.max(0,Date.now()-hopStart)});stop='network';note='No HTTP response received. DNS, TLS, timeout or network restrictions may be responsible.';break;}
  chain.push({url:displayUrl(current),code:received,ms:latency});
  if(!redirects.has(received)){code=received;complete=true;note=statusDetail(code);break;}
  if(hop===MAX_REDIRECTS){stop='limit';note='Maximum of five redirects reached; final destination not verified.';break;}
  let next;
  try{next=redirectTarget(location,current);if(own.includes(new URL(next).hostname))throw Error('Pulse self-request');}
  catch{stop='blocked';note='Redirect missing, invalid or blocked by public HTTPS destination rules.';break;}
  if(visited.has(next)){stop='loop';note='Redirect loop detected; final destination not verified.';break;}
  current=next;
 }
 const elapsed=Math.max(0,Date.now()-start);
 const status=complete?classify(code,elapsed).status:'unknown';
 return send({url,status,code,ms:elapsed,checkedAt:Date.now(),method:'HEAD',detail:note,chain,finalUrl:complete?displayUrl(current):null,redirects:Math.max(0,chain.length-1),requestsUsed:charged,complete,stop});
}
