import {assertionEvent,failedAssertions} from './assertions.mjs';
import {targets} from './targets.mjs';
import {MIN,HOUR,DAY,LIMITS,providers,initialProvider,validateTargets,probe,providerProbe,transition,available} from './core.mjs';
import {stmt,rows,first,run,log,aggregate} from './db.mjs';
const writes=r=>Math.max(0,r?.meta?.rows_written??r?.meta?.changes??0);
const batchWrites=rs=>rs.reduce((n,r)=>n+writes(r),0);
async function syncTargets(db,list,now){
 const existing=await rows(db,'SELECT id,name,url,paused FROM monitors LIMIT 100');
 const map=new Map(existing.map(m=>[m.id,m])),ids=new Set(list.map(t=>t.id)),changes=[],inserts=[];
 const removed=existing.filter(m=>!ids.has(m.id)&&!m.paused).map(m=>m.id);
 if(removed.length)changes.push(stmt(db,'UPDATE monitors SET paused=1 WHERE id IN ('+removed.map(()=>'?').join(',')+')',...removed));
 // Close discontinued probes without asserting recovery. The existing resolved
 // column holds a close timestamp; status distinguishes discontinued from recovered.
 changes.push(stmt(db,`UPDATE incidents SET resolved=?,status='discontinued',summary=substr(summary||' · Monitoring stopped; recovery not verified',1,500)
 WHERE id IN (SELECT i.id FROM incidents i JOIN monitors m ON m.id=i.monitor_id WHERE i.kind='http' AND i.resolved IS NULL AND m.paused=1 LIMIT 20)`,now));
 for(const t of list){const m=map.get(t.id);
  if(!m)inserts.push(t);
  else if(m.url!==t.url)throw Error('Changing an existing target URL requires a new ID');
  else if(m.name!==t.name||m.paused)changes.push(stmt(db,'UPDATE monitors SET name=?,failures=CASE WHEN paused=1 THEN 0 ELSE failures END,successes=CASE WHEN paused=1 THEN 0 ELSE successes END,failure_type=CASE WHEN paused=1 THEN NULL ELSE failure_type END,paused=0,next_due=? WHERE id=?',t.name,now,t.id));
 }
 // 20 rows × 5 bindings = D1's 100-parameter maximum; one statement.
 if(inserts.length)changes.unshift(stmt(db,'INSERT INTO monitors(id,name,url,created,next_due) VALUES '+inserts.map(()=>'(?,?,?,?,?)').join(','),...inserts.flatMap(t=>[t.id,t.name,t.url,now,now])));
 const bounded=changes.slice(0,12);
 return {writes:bounded.length?batchWrites(await db.batch(bounded)):0,queries:bounded.length};
}
async function checkOne(db,m,now,fetcher){
 const r=await probe(m.url,fetcher),open=await first(db,"SELECT * FROM incidents WHERE monitor_id=? AND resolved IS NULL AND kind='http'",m.id);
 const st=transition(m,r,open);const prior=m.last?JSON.parse(m.last):null;const interval=prior?Math.max(MIN,m.next_due-prior.ts):5*MIN;r.missed=prior?Math.max(0,Math.floor((now-m.next_due)/interval)):0;const sample={id:now,monitor_id:m.id,ts:now,status:st.status,code:r.code,ms:r.ms,detail:r.detail,valid:r.valid,reachable:r.reachable};
 const batch=[
  stmt(db,'INSERT INTO checks VALUES(?,?,?,?,?,?,?,?)',m.id,now,st.status,r.code,r.ms,r.detail,r.valid,r.reachable),
  stmt(db,'UPDATE monitors SET status=?,last=?,failures=?,successes=?,failure_type=?,next_due=? WHERE id=?',st.status,JSON.stringify(sample),st.failures,st.successes,st.failure_type,now+st.next,m.id),
  aggregate(db,'hourly_stats',m.id,Math.floor(now/HOUR)*HOUR,r),
  aggregate(db,'daily_stats',m.id,Math.floor(now/DAY)*DAY,r),
 ];
 if(st.incident==='open')batch.push(stmt(db,'INSERT INTO incidents VALUES(?,?,?,?,?,?,?,?)',m.id+'-'+now,m.id,m.name,'http',now,null,st.status,st.status==='endpoint_failure'?'Three consecutive HTTP 5xx responses; endpoint failure only':'Three consecutive unreachable checks from one probe; outage unconfirmed'));
 else if(st.incident==='escalate')batch.push(stmt(db,'UPDATE incidents SET status=?,summary=? WHERE id=?',st.status,'Repeated HTTP 5xx from one probe; endpoint failure only',open.id));
 else if(st.incident==='resolve')batch.push(stmt(db,'UPDATE incidents SET resolved=? WHERE id=?',now,open.id));
 if(m.status!==st.status||st.incident!=='none')batch.push(log(db,now,st.incident==='resolve'||st.status==='up'?'INFO':'WARN',m.name,st.incident==='resolve'?'Incident resolved after two reachable checks':`Status: ${st.status}; ${r.detail}`));
 return batchWrites(await db.batch(batch));
}
async function feedOne(db,row,now,fetcher){
 const p=providers.find(p=>p.id===row.id);if(!p)return;
 const fresh=await providerProbe(p,fetcher,now),old=row.payload?JSON.parse(row.payload):initialProvider(p);
 if(fresh.status==='unknown'){fresh.lastSuccess=old.lastSuccess;fresh.incidents=old.incidents||[];fresh.components=old.components||[];}
 const batch=[stmt(db,'UPDATE providers SET next_due=?,payload=?,updated=? WHERE id=?',now+5*MIN,JSON.stringify(fresh),now,p.id)];
 const assertionChange=assertionEvent(old.assertions,fresh.assertions);
 // Keep the original maximum of one log statement per feed; log only changes.
 if(fresh.status!==old.status||assertionChange){
  const warning=fresh.status!=='up'||failedAssertions(fresh.assertions).length>0||(assertionChange?.includes('skipped')??false);
  const message=[fresh.status!==old.status?fresh.description:null,assertionChange].filter(Boolean).join(' · ');
  batch.push(log(db,now,warning?'WARN':'INFO',p.name,message));
 }
 // Provider status transition incident, deliberately separate from independent checks.
 const open=await first(db,"SELECT * FROM incidents WHERE monitor_id=? AND kind='provider' AND resolved IS NULL LIMIT 1",p.id);
 if(fresh.status==='provider_outage'||fresh.status==='degraded'){
  if(!open)batch.push(stmt(db,'INSERT INTO incidents VALUES(?,?,?,?,?,?,?,?)','provider-'+p.id+'-'+now,p.id,p.name,'provider',now,null,fresh.status,'Official feed: '+fresh.description));
  else if(open.status!==fresh.status)batch.push(stmt(db,'UPDATE incidents SET status=?,summary=? WHERE id=?',fresh.status,'Official feed: '+fresh.description,open.id));
 }else if(fresh.status==='up'&&open)batch.push(stmt(db,'UPDATE incidents SET resolved=? WHERE id=?',now,open.id));
 return batchWrites(await db.batch(batch));
}
export async function snapshot(db,now){
 const monitors=await rows(db,'SELECT * FROM monitors WHERE paused=0 ORDER BY id LIMIT 20');
 // Indexed 24–25 UTC buckets per active monitor; never scans raw check history.
 const stats=await rows(db,'SELECT monitor_id,SUM(total) total,SUM(valid) valid,SUM(reachable) reachable,SUM(missed) missed,SUM(latency_sum) latency_sum,SUM(latency_n) latency_n FROM hourly_stats WHERE bucket>=? AND monitor_id IN (SELECT id FROM monitors WHERE paused=0) GROUP BY monitor_id',Math.floor((now-23*HOUR)/HOUR)*HOUR);
 const map=new Map(stats.map(s=>[s.monitor_id,s]));
 const feeds=await rows(db,'SELECT id,payload,updated FROM providers');
 const fm=new Map(feeds.map(s=>[s.id,s.payload?JSON.parse(s.payload):null]));
 const [incidents,logs,activeCount,heartbeat]=await Promise.all([
  rows(db,'SELECT * FROM incidents ORDER BY started DESC LIMIT 4'),rows(db,'SELECT * FROM logs ORDER BY ts DESC,id DESC LIMIT 5'),
  first(db,'SELECT COUNT(*) n FROM incidents WHERE resolved IS NULL'),first(db,'SELECT * FROM engine WHERE id=1')]);
 return {now,readOnly:true,interval:300,heartbeat,activeCount:activeCount.n,monitors:monitors.map(m=>{
  const s=map.get(m.id);return {id:m.id,name:m.name,url:m.url,created:m.created,status:m.status,paused:m.paused,kind:'http',next_due:m.next_due,last:m.last?JSON.parse(m.last):null,total:s?.total||0,valid:s?.valid||0,missed:s?.missed||0,coverage:s?.total?100*s.total/(s.total+s.missed):null,uptime:available(s?.valid,s?.reachable),avgMs:s?.latency_n?Math.round(s.latency_sum/s.latency_n):null,history:[]};
 }),services:providers.map(p=>{const f=fm.get(p.id)||initialProvider(p);return {...f,incidentCount:f.incidents.length,components:[],incidents:[]};}),incidents,logs};
}
async function cleanup(db,now){
 // Small indexed chunks per tick. Never holds up the scheduler with a bulk purge.
 return batchWrites(await db.batch([
  stmt(db,'DELETE FROM checks WHERE (monitor_id,ts) IN (SELECT monitor_id,ts FROM checks WHERE ts<? ORDER BY ts LIMIT 8)',now-30*DAY),
  stmt(db,'DELETE FROM hourly_stats WHERE (monitor_id,bucket) IN (SELECT monitor_id,bucket FROM hourly_stats WHERE bucket<? ORDER BY bucket LIMIT 2)',now-90*DAY),
  stmt(db,'DELETE FROM daily_stats WHERE (monitor_id,bucket) IN (SELECT monitor_id,bucket FROM daily_stats WHERE bucket<? ORDER BY bucket LIMIT 1)',now-365*DAY),
  stmt(db,'DELETE FROM logs WHERE id IN (SELECT id FROM logs WHERE ts<? ORDER BY ts LIMIT 3)',now-7*DAY),
  stmt(db,'DELETE FROM incidents WHERE id IN (SELECT id FROM incidents WHERE resolved IS NOT NULL AND resolved<? ORDER BY started LIMIT 1)',now-365*DAY)
 ]));
}
export async function tick(env,{now=Date.now(),fetcher=fetch,list=targets}={}){
 const db=env.DB,slot=Math.floor(now/MIN),day=Math.floor(now/DAY);
 const approved=validateTargets(list);
 // Reserve a minute slot atomically, reject duplicated or older invocations.
 const claimed=await run(db,"UPDATE engine SET last_slot=?,last_started=?,budget_used=CASE WHEN budget_day=? THEN budget_used ELSE 0 END,budget_day=?,state='running' WHERE id=1 AND last_slot<? AND (state!='running' OR last_started<?)",slot,now,day,day,slot,now-2*MIN);
 if(!claimed.meta.changes)return {skipped:'duplicate'};
 try{
  const config=await syncTargets(db,approved,now),configWrites=config.writes;
  const state=await first(db,'SELECT budget_used FROM engine WHERE id=1');
  const allow=new Map(approved.map(t=>[t.id,t.url]));
  const due=(await rows(db,'SELECT * FROM monitors WHERE paused=0 AND next_due<=? ORDER BY next_due,id LIMIT 5',now)).filter(m=>allow.get(m.id)===m.url);
  const pf=await rows(db,'SELECT * FROM providers WHERE next_due<=? ORDER BY next_due,id LIMIT 2',now);
  // Conservative estimated write units, not provider billing telemetry. Reserve
  // before network work; stop custom checks first when budget is constrained.
  const room=LIMITS.budget-state.budget_used-configWrites;
  // D1 Free allows 50 queries per invocation, including individual batch statements.
  // 16 fixed statements, config writes, up to 7 per custom check, 4 per feed,
  // 5 for retention. Keep two statements spare for normal path.
  let queryRoom=48-16-config.queries;
  const cleanReserve=slot%2===0&&room>=46&&queryRoom>=5?40:0;
  if(cleanReserve)queryRoom-=5;
  const workRoom=room-cleanReserve;
  const feeds=pf.slice(0,Math.max(0,Math.min(Math.floor(queryRoom/4),Math.floor((workRoom-6)/5))));
  queryRoom-=feeds.length*4;
  const batch=due.slice(0,Math.max(0,Math.min(Math.floor(queryRoom/7),Math.floor((workRoom-6-feeds.length*5)/12))));
  const reserve=configWrites+6+feeds.length*5+batch.length*12+cleanReserve;
  if(room<6){await run(db,"UPDATE engine SET state='budget_paused',detail='Daily estimated write budget reached' WHERE id=1");const s=await snapshot(db,now);await run(db,'INSERT INTO snapshots(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',JSON.stringify(s));return {skipped:'budget'};}
  await run(db,'UPDATE engine SET budget_used=budget_used+? WHERE id=1',reserve);
  // At most 3 concurrent fetches. Targets cannot be injected by visitors/DB URL changes.
  let actual=configWrites+6;
  for(let i=0;i<batch.length;i+=3)actual+=(await Promise.all(batch.slice(i,i+3).map(m=>{
   if(allow.get(m.id)!==m.url)throw Error('Unapproved target configuration');
   return checkOne(db,m,now,fetcher);
  }))).reduce((a,b)=>a+b,0);
  actual+=(await Promise.all(feeds.map(p=>feedOne(db,p,now,fetcher)))).reduce((a,b)=>a+b,0);
  // Cleanup estimated at up to 37 writes, at most every other minute.
  if(cleanReserve)actual+=await cleanup(db,now);
  // Reconcile reserved estimate with D1 reported write metadata, leaving overhead.
  await run(db,'UPDATE engine SET budget_used=MAX(0,budget_used+?) WHERE id=1',actual-reserve);
  const paused=workRoom<6||room<reserve+12&&(batch.length<due.length||feeds.length<pf.length);
  await run(db,"UPDATE engine SET last_completed=?,state=?,detail=? WHERE id=1",now,paused?'budget_paused':'healthy',paused?'Budget deferred some due checks':'Scheduler completed');
  const s=await snapshot(db,now);
  await run(db,'INSERT INTO snapshots(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',JSON.stringify(s));
  return {checked:batch.length,feeds:feeds.length};
 }catch(e){
  try{await run(db,"UPDATE engine SET state='error',detail=? WHERE id=1",String(e.message).slice(0,200));await log(db,now,'ERROR','Pulse scheduler','Cycle failed; no website outage inferred').run();const s=await snapshot(db,now);await run(db,'INSERT INTO snapshots(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',JSON.stringify(s));}catch{}
  throw e;
 }
}
export default {async scheduled(event,env){await tick(env,{now:event.scheduledTime});}};
