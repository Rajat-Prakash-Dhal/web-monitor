import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {tick} from '../cloud/monitor.mjs';import {handle} from '../cloud/api.mjs';import {MIN,DAY,LIMITS} from '../cloud/core.mjs';
const schema=await readFile(new URL('../cloud/migrations/0001_initial.sql',import.meta.url),'utf8');
const list=[{id:'example',name:'Example',url:'https://example.com/'}];
async function setup(t){
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-01-01',d1Databases:['DB']}));
 t.after(()=>mf.dispose());const DB=await mf.getD1Database('DB');await DB.batch(schema.split(';').map(s=>s.trim()).filter(Boolean).map(s=>DB.prepare(s)));
 return {DB,FRONTEND_ORIGIN:'https://pulse.pages.dev'};
}
const json=(j)=>new Response(JSON.stringify(j),{headers:{'Content-Type':'application/json'}});
const fixture=(code=200,indicator='none')=>async url=>url.endsWith('summary.json')?json({status:{indicator,description:indicator},components:[{name:'Healthy',status:'operational'},{name:'Affected',status:'degraded_performance'}],incidents:[]}):new Response('test',{status:code});
const req=(path,options)=>new Request('https://pulse-api.example'+path,options);
const get=async(env,path,now)=>{const r=await handle(req(path),env,now);assert.equal(r.status,200);return r.json();};
const start=Math.floor(Date.now()/MIN)*MIN;
test('D1 scheduler persists samples, aggregate stats, snapshots and idempotent ticks',async t=>{
 const env=await setup(t);await tick(env,{now:start,fetcher:fixture(),list});const s=await get(env,'/api/dashboard',start);
 assert.equal(s.monitors[0].status,'up');assert.equal(s.monitors[0].uptime,100);assert.equal(s.monitors[0].total,1);assert.equal(s.monitors[0].history.length,0);assert.equal(s.stale,false);assert.equal(s.services.filter(p=>p.status==='up').length,2);
 const dup=await tick(env,{now:start,fetcher:fixture(500),list});assert.equal(dup.skipped,'duplicate');
 const p=await get(env,'/api/profile/example',start);assert.equal(p.history.length,1);
 const h=await get(env,'/api/profile/example?period=hourly',start);assert.equal(h.history[0].total,1);assert.equal(h.history[0].uptime,100);
 const d=await get(env,'/api/profile/example?period=daily',start);assert.equal(d.history[0].reachable,1);
 const stale=await get(env,'/api/dashboard',start+4*MIN);assert.equal(stale.monitors[0].status,'unknown');
});
test('D1 repeated failures create one observed incident, recover after two successes',async t=>{
 const env=await setup(t);
 for(let i=0;i<3;i++)await tick(env,{now:start+i*MIN,fetcher:fixture(503),list});
 let s=await get(env,'/api/dashboard',start+2*MIN);assert.equal(s.monitors[0].status,'endpoint_failure');assert.equal(s.activeCount,1);
 await tick(env,{now:start+4*MIN,fetcher:fixture(503),list});s=await get(env,'/api/dashboard',start+4*MIN);assert.equal(s.activeCount,1);
 await tick(env,{now:start+6*MIN,fetcher:fixture(200),list});s=await get(env,'/api/dashboard',start+6*MIN);assert.equal(s.monitors[0].status,'recovering');assert.equal(s.activeCount,1);
 await tick(env,{now:start+8*MIN,fetcher:fixture(200),list});s=await get(env,'/api/dashboard',start+8*MIN);assert.equal(s.monitors[0].status,'up');assert.equal(s.activeCount,0);assert.equal(s.monitors[0].uptime,100*2/6);
 const inc=await get(env,'/api/incidents',start+8*MIN);assert.equal(inc.items.length,1);assert.ok(inc.items[0].resolved);
 const logs=await get(env,'/api/logs',start+8*MIN);assert.ok(logs.items.some(l=>l.message.includes('Incident resolved')));
});
test('provider feed unavailable never resolves an existing reported incident',async t=>{
 const env=await setup(t);await tick(env,{now:start,fetcher:fixture(200,'major'),list:[]});
 const initial=await get(env,'/api/dashboard',start);assert.equal(initial.activeCount,2);const p=initial.services.find(x=>x.status==='provider_outage');
 const detail=await get(env,'/api/providers/'+p.id,start);assert.equal(detail.components[0].name,'Affected');assert.equal(initial.services.find(x=>x.id===p.id).components.length,0);
 // Force the selected provider due to exercise handling of feed errors.
 await env.DB.prepare('UPDATE providers SET next_due=? WHERE id=?').bind(start+MIN,p.id).run();await env.DB.prepare('UPDATE providers SET next_due=? WHERE id<>?').bind(start+100*MIN,p.id).run();
 await tick(env,{now:start+MIN,fetcher:async()=>{throw Error('network')},list:[]});
 const current=await get(env,'/api/dashboard',start+MIN);assert.equal(current.activeCount,2);assert.equal(current.services.find(x=>x.id===p.id).status,'unknown');
});
test('public API denies mutations, rejects bad origins and reports unavailable DB honestly',async t=>{
 const env=await setup(t);assert.equal((await handle(req('/api/monitors',{method:'POST',body:'{}'}),env)).status,405);
 assert.equal((await handle(req('/api/dashboard',{headers:{Origin:'https://evil.com'}}),env)).status,403);
 const r=await handle(req('/api/dashboard',{headers:{Origin:'https://pulse.pages.dev'}}),env);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://pulse.pages.dev');
 assert.equal((await handle(req('/api/dashboard'),{})).status,503);
 assert.equal((await handle(req('/api/profile/example?before=NaN'),env)).status,404); // monitor not configured
});
test('daily budget prevents network work and resets next UTC day',async t=>{
 const env=await setup(t);await env.DB.prepare('UPDATE engine SET budget_day=?,budget_used=? WHERE id=1').bind(Math.floor(start/DAY),LIMITS.budget).run();
 let n=0;const f=async()=>{n++;return new Response('ok')};
 const r=await tick(env,{now:start,fetcher:f,list});assert.equal(r.skipped,'budget');assert.equal(n,0);
 await tick(env,{now:start+DAY,fetcher:fixture(),list});const d=await get(env,'/api/dashboard',start+DAY);assert.equal(d.monitors[0].status,'up');
});
test('bounded pagination and retention remove old checks but preserve recent data',async t=>{
 const env=await setup(t);await tick(env,{now:start,fetcher:fixture(),list});
 const insert=[];for(let i=1;i<=55;i++)insert.push(env.DB.prepare('INSERT INTO checks VALUES(?,?,?,?,?,?,?,?)').bind('example',start-i*MIN,'up',200,20,'HTTP 200',1,1));
 insert.push(env.DB.prepare('INSERT INTO checks VALUES(?,?,?,?,?,?,?,?)').bind('example',start-31*DAY,'up',200,20,'Old',1,1));await env.DB.batch(insert);
 const p=await get(env,'/api/profile/example',start);assert.equal(p.history.length,50);assert.ok(p.next);
 const older=await get(env,'/api/profile/example?before='+p.next,start);assert.ok(older.history.every(x=>x.ts<p.next));
 const n=start+(Math.floor(start/MIN)%2===0?2:1)*MIN;await tick(env,{now:n,fetcher:fixture(),list});
 const old=await env.DB.prepare('SELECT COUNT(*) n FROM checks WHERE ts<?').bind(start-30*DAY).first();assert.equal(old.n,0);
});
test('unapproved target configuration cannot send arbitrary URL; removal pauses target',async t=>{
 const env=await setup(t);await tick(env,{now:start,fetcher:fixture(),list});
 await assert.rejects(tick(env,{now:start+MIN,fetcher:fixture(),list:[{...list[0],url:'https://example.org/'}]}),/new ID/);
 await tick(env,{now:start+2*MIN,fetcher:fixture(),list:[]});const s=await get(env,'/api/dashboard',start+2*MIN);assert.equal(s.monitors.length,0);
});
test('persistent local D1 database survives emulator restart',async t=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'pulse-d1-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const config=()=>convertV4MiniflareOptions({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-01-01',d1Databases:{DB:'pulse-persistence-test'},resourcePersistencePath:dir});
 let m=new Miniflare(config());
 try{const db=await m.getD1Database('DB');await db.batch(schema.split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));await tick({DB:db},{now:start,fetcher:fixture(),list});}finally{await m.dispose();}
 m=new Miniflare(config());try{const db=await m.getD1Database('DB');const s=await get({DB:db},'/api/dashboard',start);assert.equal(s.monitors[0].status,'up');assert.equal(s.monitors[0].total,1);}finally{await m.dispose();}
});
test('batch caps and on-demand date boundaries keep work bounded',async t=>{
 const env=await setup(t),targets=Array.from({length:20},(_,i)=>({id:'target-'+i,name:'Target '+i,url:'https://example.com/'+i}));
 let requests=0;const fetcher=async u=>{requests++;return fixture()(u);};
 let statements=0;const counted={prepare(sql){statements++;return env.DB.prepare(sql)},batch:env.DB.batch.bind(env.DB)};const r=await tick({...env,DB:counted},{now:start,fetcher,list:targets});assert.ok(statements<=48,'D1 statement count '+statements);assert.ok(r.checked>=2&&r.checked<=4);assert.equal(r.feeds,2);assert.equal(requests,r.checked+r.feeds);
 const s=await get(env,'/api/dashboard',start);assert.equal(s.monitors.length,20);assert.equal(s.monitors.filter(x=>x.last).length,r.checked);
 const id=s.monitors.find(x=>x.last).id;
 const report=await get(env,'/api/profile/'+id+'?from='+(start+1),start);assert.equal(report.history.length,0);
 assert.equal((await handle(req('/api/profile/'+id+'?period=bad'),env)).status,400);
 const b=await env.DB.prepare('SELECT budget_used FROM engine WHERE id=1').first();assert.ok(b.budget_used>0&&b.budget_used<LIMITS.budget);
});
test('scheduler failure makes snapshot stale rather than manufacturing an outage',async t=>{
 const env=await setup(t);await tick(env,{now:start,fetcher:fixture(),list});
 await assert.rejects(tick(env,{now:start+MIN,fetcher:fixture(),list:[{...list[0],url:'https://example.org/'}]}));
 const s=await get(env,'/api/dashboard',start+MIN);assert.equal(s.stale,true);assert.equal(s.monitors[0].status,'unknown');assert.equal(s.activeCount,0);
});
test('removed monitors discontinue open incidents without claiming recovery',async t=>{
 const env=await setup(t);
 for(let i=0;i<3;i++)await tick(env,{now:start+i*MIN,fetcher:fixture(503),list});
 assert.equal((await get(env,'/api/dashboard',start+2*MIN)).activeCount,1);
 await tick(env,{now:start+3*MIN,fetcher:fixture(),list:[]});
 const s=await get(env,'/api/dashboard',start+3*MIN);assert.equal(s.activeCount,0);assert.equal(s.monitors.length,0);
 const i=(await get(env,'/api/incidents',start+3*MIN)).items[0];assert.equal(i.status,'discontinued');assert.match(i.summary,/recovery not verified/);assert.ok(i.resolved);
});

test('V2.5 default configuration retires temporary GitHub probe, retains official feeds and allows future portfolio',async t=>{
 const {targets}=await import('../cloud/targets.mjs');
 assert.deepEqual(targets,[]);
 const env=await setup(t);
 const old=[{id:'github-status-api',name:'GitHub Status API',url:'https://www.githubstatus.com/api/v2/status.json'}];
 await tick(env,{now:start,fetcher:fixture(),list:old});
 const calls=[];const fetcher=async u=>{calls.push(u);return fixture()(u)};
 for(let i=1;i<=3;i++){const result=await tick(env,{now:start+i*MIN,fetcher});assert.equal(result.checked,0);}
 assert.ok(calls.length>0);assert.ok(calls.every(u=>u.endsWith('summary.json')));
 const snapshot=await get(env,'/api/dashboard',start+3*MIN);assert.equal(snapshot.monitors.length,0);
 assert.equal(snapshot.services.length,6);assert.ok(snapshot.services.every(p=>p.status==='up'));
 assert.equal((await env.DB.prepare('SELECT paused FROM monitors WHERE id=?').bind(old[0].id).first()).paused,1);
 assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM checks WHERE monitor_id=?').bind(old[0].id).first()).n,1);
 const portfolio=[{id:'portfolio',name:'Future Portfolio',url:'https://example.com/'}];
 await tick(env,{now:start+4*MIN,fetcher,list:portfolio});
 const live=await get(env,'/api/dashboard',start+4*MIN);assert.equal(live.monitors[0].id,'portfolio');assert.equal(live.monitors[0].status,'up');
 const report=await get(env,'/api/profile/portfolio',start+4*MIN);assert.equal(report.history.length,1);
});

test('latest API assertion report is persisted in existing provider payload; failures log once without changing outage state',async t=>{
 const env=await setup(t);let calls=0;
 const bad=async()=>{calls++;return json({status:{indicator:'none'}})};
 const initial=await tick(env,{now:start,fetcher:bad,list:[]});
 assert.equal(calls,initial.feeds);
 let s=await get(env,'/api/dashboard',start);
 const p=s.services.find(p=>p.assertions);
 assert.ok(p);assert.equal(p.status,'up');assert.equal(p.assertions.tests[2].result,'FAIL');assert.equal(s.activeCount,0);
 const raw=await env.DB.prepare('SELECT payload FROM providers WHERE id=?').bind(p.id).first();
 assert.equal(JSON.parse(raw.payload).assertions.checkedAt,start);
 const getLogs=async()=> (await get(env,'/api/logs',start+2*MIN)).items.filter(l=>l.source===p.name && l.message.includes('API assertion'));
 assert.equal((await getLogs()).length,1);
 const force=async now=>{await env.DB.prepare('UPDATE providers SET next_due=? WHERE id=?').bind(now,p.id).run();await env.DB.prepare('UPDATE providers SET next_due=? WHERE id<>?').bind(now+100*MIN,p.id).run()};
 await force(start+MIN);await tick(env,{now:start+MIN,fetcher:bad,list:[]});assert.equal((await getLogs()).length,1);
 await force(start+2*MIN);await tick(env,{now:start+2*MIN,fetcher:fixture(),list:[]});
 s=await get(env,'/api/dashboard',start+2*MIN);
 assert.equal(s.services.find(x=>x.id===p.id).assertions.tests[2].result,'PASS');
 assert.ok((await getLogs()).some(l=>l.message.includes('cleared')));
 assert.equal(s.activeCount,0);
});
