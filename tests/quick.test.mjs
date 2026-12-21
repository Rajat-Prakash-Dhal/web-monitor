import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import {normalizeDomain,redirectTarget,MAX_REDIRECTS,QUICK_LIMIT,QUICK_GAP} from '../cloud/quick.mjs';
import {isPublicIPv4,localQuick} from '../scripts/local-quick.mjs';
import {handle} from '../cloud/api.mjs';
import {DAY} from '../cloud/core.mjs';
const migration=async mf=>{
 const DB=await mf.getD1Database('DB');
 for(const name of ['0001_initial.sql','0002_quick_checks.sql']){
  const sql=await readFile(new URL('../cloud/migrations/'+name,import.meta.url),'utf8');
  await DB.batch(sql.split(';').map(s=>s.trim()).filter(Boolean).map(s=>DB.prepare(s)));
 }return DB;
};
const post=(url,origin='https://pulse.pages.dev')=>new Request('https://pulse-api.example/api/quick-check',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({url})});
test('quick check normalizes hostname only and rejects private, encoded, credentials, paths and IP variants',()=>{
 assert.equal(normalizeDomain(' GitHub.COM '),'https://github.com/');
 assert.equal(normalizeDomain('https://www.github.com/'),'https://www.github.com/');
 for(const v of ['http://github.com','https://foo.local','https://foo.internal','localhost','127.0.0.1','2130706433','0x7f000001','127.1','[::1]','https://github.com:443','https://github.com/path','github.com?x=1','github.com#abc','user@github.com','github.com\\foo','github.com%2f','https://-github.com','github.com.','foo.arpa'])assert.throws(()=>normalizeDomain(v),v);
});
test('local DNS pinning rejects non-public and mixed answers, uses first vetted IP',async()=>{
 for(const ip of ['0.0.0.0','10.0.0.1','127.1.0.1','169.254.1.1','172.16.0.1','192.168.1.1','100.64.1.1','198.18.0.1','192.0.2.1','224.1.1.1','::1','203.0.113.1'])assert.equal(isPublicIPv4(ip),false,ip);
 assert.equal(isPublicIPv4('8.8.8.8'),true);
 let invoked=0;
 const head=async(host,ip)=>{invoked++;assert.equal(host,'github.com');assert.equal(ip,'8.8.8.8');return {code:301,location:'https://www.github.com/'}};
 const request=new Request('https://github.com/');
 let r=await localQuick(request,{resolve:async()=>['8.8.8.8','127.0.0.1'],head});assert.equal(r.status,502);assert.equal(invoked,0);
 r=await localQuick(request,{resolve:async()=>['8.8.8.8'],head});assert.equal((await r.json()).code,301);assert.equal(invoked,1);
});
test('public quick checks use atomic shared quota, refuse cross-origin and invalid requests, never schedule or save URLs',async t=>{
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-01-01',d1Databases:['DB']}));
 t.after(()=>mf.dispose());const DB=await migration(mf);const env={DB,FRONTEND_ORIGIN:'https://pulse.pages.dev',QUICK_CHECK_MODE:'public'};
 let calls=0;const f=async(url,options)=>{calls++;assert.equal(url,'https://github.com/');assert.equal(options.method,'HEAD');assert.equal(options.redirect,'manual');return new Response(null,{status:301,headers:{Location:'http://127.0.0.1/'}})};
 const now=DAY*30000+100000;
 assert.equal((await handle(post('localhost'),env,now,f)).status,400);
 assert.equal((await handle(post('github.com','https://evil.example'),env,now,f)).status,403);
 assert.equal((await handle(post('pulse-api.example'),env,now,f)).status,400);
 assert.equal((await handle(post('github.com'),{...env,QUICK_CHECK_MODE:'local'},now,f)).status,503);
 const pair=await Promise.all([handle(post('github.com'),env,now,f),handle(post('github.com'),env,now,f)]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[200,429]);const result=await pair.find(x=>x.ok).json();assert.equal(result.status,'unknown');assert.equal(result.code,null);assert.equal(result.chain[0].code,301);assert.equal(result.stop,'blocked');assert.equal(calls,1);
 const budget=await DB.prepare('SELECT used FROM quick_check_budget').first();assert.equal(budget.used,1);
 await DB.prepare('UPDATE quick_check_budget SET used=?').bind(QUICK_LIMIT).run();
 assert.equal((await handle(post('github.com'),env,now+QUICK_GAP,f)).status,429);
 assert.equal((await handle(post('github.com'),env,now+DAY,f)).status,200);assert.equal(calls,2);
 for(const table of ['monitors','checks','incidents'])assert.equal((await DB.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0);
 const error=await handle(post('github.com'),env,now+DAY+QUICK_GAP,async()=>{throw Error('DNS')});assert.equal((await error.json()).status,'unknown');
});
test('bundled Worker runtime executes provider summary requests with manual redirects and local quick binding',async t=>{
 const bundle=await build({entryPoints:['cloud/local.mjs'],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
 let feeds=0,quick=0;
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-01-01',d1Databases:['DB'],bindings:{QUICK_CHECK_MODE:'local',FRONTEND_ORIGIN:'https://pulse.pages.dev'},serviceBindings:{QUICK_FETCH:async request=>{quick++;if(quick===1){assert.equal(request.url,'https://github.com/');return Response.json({code:301,location:'https://www.github.com/',ms:12});}assert.equal(request.url,'https://www.github.com/');return Response.json({code:200,ms:42});}},outboundService:async request=>{
  if(request.url.endsWith('/summary.json')){feeds++;return Response.json({status:{indicator:'none',description:'Fixture operational'},components:[],incidents:[]});}
  return new Response('OK');
 }}));
 t.after(()=>mf.dispose());await migration(mf);
 const tick=await mf.dispatchFetch('http://localhost/__pulse_local_tick',{method:'POST'});assert.equal(tick.status,200,await tick.text());
 const snapshot=await (await mf.dispatchFetch('http://localhost/api/dashboard')).json();assert.equal(feeds,2);assert.equal(snapshot.services.filter(s=>s.status==='up').length,2);
 const result=await mf.dispatchFetch('http://localhost/api/quick-check',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:'github.com'})});assert.equal(result.status,200);const data=await result.json();assert.deepEqual(data.chain.map(h=>h.code),[301,200]);assert.equal(data.chain[1].ms,42);assert.equal(data.finalUrl,'https://www.github.com/');assert.equal(data.requestsUsed,2);assert.equal(quick,2);
});
test('redirect validator handles relative HTTPS URLs, rejects private, downgrade, credentials and unsafe ports',()=>{
 assert.equal(redirectTarget('/products?q=x#section','https://github.com/'),'https://github.com/products?q=x');
 for(const v of ['http://github.com/','https://127.0.0.1/','https://2130706433/','https://[::1]/','https://foo.internal/','https://a:b@github.com/','https://github.com:8443/','javascript:alert(1)','https://github.com\\evil','https://foo.localhost/',''])assert.throws(()=>redirectTarget(v,'https://github.com/'),v);
});
test('redirect chain follows validated hops; detects loops, missing locations, self redirects and limit; charges each attempt',async t=>{
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-01-01',d1Databases:['DB']}));
 t.after(()=>mf.dispose());const DB=await migration(mf);const env={DB,FRONTEND_ORIGIN:'https://pulse.pages.dev',QUICK_CHECK_MODE:'public'};
 const start=DAY*30000+100000;let time=start;
 const check=async fn=>{time+=QUICK_GAP;const r=await handle(post('github.com'),env,time,fn);assert.equal(r.status,200);return r.json()};
 const redirect=location=>new Response(null,{status:301,headers:location?{Location:location}:{}});
 let calls=[];
 const ok=await check(async (url,options)=>{calls.push(url);assert.equal(options.redirect,'manual');assert.equal(options.method,'HEAD');return calls.length===1?redirect('https://www.github.com/'):calls.length===2?redirect('/landing?session=secret'):new Response(null,{status:200});});
 assert.equal(ok.complete,true);assert.equal(ok.code,200);assert.deepEqual(ok.chain.map(h=>h.code),[301,301,200]);assert.equal(ok.finalUrl,'https://www.github.com/landing?…');assert.equal(ok.requestsUsed,3);assert.equal(ok.redirects,2);assert.ok(!JSON.stringify(ok).includes('secret'));assert.deepEqual(calls,['https://github.com/','https://www.github.com/','https://www.github.com/landing?session=secret']);
 assert.equal((await DB.prepare('SELECT used FROM quick_check_budget').first()).used,3);
 const loop=await check(async url=>redirect(url.endsWith('/x')?'/':'/x'));assert.equal(loop.stop,'loop');assert.equal(loop.chain.length,2);assert.equal(loop.code,null);
 const missing=await check(async()=>redirect(null));assert.equal(missing.stop,'blocked');assert.equal(missing.chain.length,1);
 const self=await check(async()=>redirect('https://pulse.pages.dev/'));assert.equal(self.stop,'blocked');assert.equal(self.requestsUsed,1);
 let n=0;const cap=await check(async()=>redirect('/hop-'+ ++n));assert.equal(cap.stop,'limit');assert.equal(cap.chain.length,MAX_REDIRECTS+1);assert.equal(n,6);assert.equal(cap.requestsUsed,6);
 await DB.prepare('UPDATE quick_check_budget SET used=?').bind(QUICK_LIMIT-1).run();
 let last=0;const quota=await check(async()=>{last++;return redirect('/next')});assert.equal(last,1);assert.equal(quota.stop,'quota');assert.equal(quota.requestsUsed,1);assert.equal((await DB.prepare('SELECT used FROM quick_check_budget').first()).used,100);
});
test('local redirect bridge revalidates DNS for every destination and pins path and query',async()=>{
 const seen=[];const resolve=async host=>{seen.push(host);return host==='github.com'?['8.8.8.8']:['10.0.0.1']};
 const head=async(host,ip,timeout,path)=>{assert.equal(host,'github.com');assert.equal(ip,'8.8.8.8');assert.equal(path,'/path?a=1');assert.ok(timeout>0&&timeout<=2000);return {code:302,location:'https://another.com/'}};
 let r=await localQuick(new Request('https://github.com/path?a=1',{headers:{'X-Pulse-Timeout':'2000'}}),{resolve,head});assert.equal((await r.json()).location,'https://another.com/');
 r=await localQuick(new Request('https://another.com/'),{resolve,head});assert.equal(r.status,502);assert.deepEqual(seen,['github.com','another.com']);
});
