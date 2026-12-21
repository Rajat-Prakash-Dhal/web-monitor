import {DAY,HOUR,MIN,providers,initialProvider,markFresh,available} from './core.mjs';
import {quickCheck} from './quick.mjs';
import {first,rows} from './db.mjs';
const empty=()=>({now:0,readOnly:true,interval:300,heartbeat:null,activeCount:0,monitors:[],services:providers.map(initialProvider),incidents:[],logs:[]});
const idOk=id=>/^[a-z][a-z0-9-]{0,39}$/.test(id);
const cursor=(u,key)=>{const raw=u.searchParams.get(key);if(raw===null)return Number.MAX_SAFE_INTEGER;const v=Number(raw);if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid cursor');return v;};
const pack=(r,size=50,key='ts')=>({items:r.slice(0,size),next:r.length>size?r[size-1][key]:null});
export async function handle(req,env,now=Date.now(),fetcher=fetch){
 const u=new URL(req.url),origin=req.headers.get('Origin');
 const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
 const allowed=String(env.FRONTEND_ORIGIN||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(origin&&allowed.includes(origin))headers['Access-Control-Allow-Origin']=origin;
 const send=(data,status=200,cache=0)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Cache-Control':cache?`public, max-age=${cache}`:'no-store'}});
 if(origin&&!allowed.includes(origin))return send({error:'Origin not allowed'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':u.pathname==='/api/quick-check'?'POST, OPTIONS':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
 if(req.method==='POST'&&u.pathname==='/api/quick-check'){
  try{return await quickCheck(req,env,now,send,fetcher);}catch(e){console.warn('[Quick check unavailable]',e.message);return send({error:'Quick check unavailable (database or quota).'},503);}
 }
 if(req.method!=='GET')return send({error:'Scheduled monitoring API is read-only'},405);
 const db=env.DB;
 try{
  if(u.pathname==='/api/health')return send({ok:true,readOnly:true});
  if(u.pathname==='/api/dashboard'){
   // Cache in browser/edge only briefly; one indexed D1 read on a miss.
   const row=await first(db,'SELECT payload FROM snapshots WHERE id=1');
   return send(markFresh(row?JSON.parse(row.payload):empty(),now),200,30);
  }
  const p=u.pathname.match(/^\/api\/providers\/([a-z-]+)$/);
  if(p){
   const provider=providers.find(x=>x.id===p[1]);if(!provider)return send({error:'Provider not found'},404);
   const row=await first(db,'SELECT payload,updated FROM providers WHERE id=?',p[1]);
   const data=row?.payload?JSON.parse(row.payload):initialProvider(provider);
   if(!row?.updated||now-row.updated>12*MIN)data.status='unknown';
   return send(data,200,60);
  }
  const m=u.pathname.match(/^\/api\/profile\/([a-z0-9-]+)$/);
  if(m&&idOk(m[1])){
   const id=m[1],monitor=await first(db,'SELECT id,name,paused FROM monitors WHERE id=?',id);
   if(!monitor||monitor.paused)return send({error:'Monitor not found'},404);
   const period=u.searchParams.get('period')||'raw';
   const before=Math.min(cursor(u,'before'),cursor(u,'to'),now+1);
   const requestedFrom=u.searchParams.has('from')?cursor(u,'from'):0;
   if(period==='raw'){
    const all=await rows(db,'SELECT * FROM checks WHERE monitor_id=? AND ts>=? AND ts<? ORDER BY ts DESC LIMIT 51',id,Math.max(now-30*DAY,requestedFrom),before);
    const {items,next}=pack(all);return send({history:items.map(x=>({...x,id:x.ts})).reverse(),next,period},200,60);
   }
   if(!['hourly','daily'].includes(period))return send({error:'Unknown period'},400);
   const table=period==='hourly'?'hourly_stats':'daily_stats';
   const from=Math.max(requestedFrom,now-(period==='hourly'?90:365)*DAY);
   const all=await rows(db,`SELECT * FROM ${table} WHERE monitor_id=? AND bucket>=? AND bucket<? ORDER BY bucket DESC LIMIT 51`,id,from,before);
   const {items,next}=pack(all,50,'bucket');
   return send({period,next,history:items.map(x=>({id:x.bucket,monitor_id:id,ts:x.bucket,status:x.valid===0?'unknown':x.reachable===x.valid?'up':x.reachable===0?'endpoint_failure':'degraded',ms:x.latency_n?Math.round(x.latency_sum/x.latency_n):null,code:null,detail:`${x.reachable}/${x.valid} valid observations reachable · ${x.total} attempts`,...x,uptime:available(x.valid,x.reachable)})).reverse()},200,60);
  }
  if(u.pathname==='/api/logs'){
   const before=cursor(u,'before');
   const r=await rows(db,'SELECT * FROM logs WHERE id<? ORDER BY id DESC LIMIT 51',before);
   return send(pack(r,50,'id'),200,30);
  }
  if(u.pathname==='/api/incidents'){
   // Stable composite cursor: timestamp plus ID; no offset/full-scan.
   const before=cursor(u,'before'),last=u.searchParams.get('id')||'\uffff';
   if(last.length>160)return send({error:'Invalid cursor'},400);
   const r=await rows(db,'SELECT * FROM incidents WHERE (started,id)<(?,?) ORDER BY started DESC,id DESC LIMIT 51',before,last);
   const items=r.slice(0,50),tail=items.at(-1);
   return send({items,next:r.length>50?{before:tail.started,id:tail.id}:null},200,30);
  }
  return send({error:'Endpoint not found'},404);
 }catch(e){return send({error:e.message==='Invalid cursor'?'Invalid cursor':'Monitoring data unavailable'},e.message==='Invalid cursor'?400:503);}
}
// Cache public GET responses per edge for 30 seconds. Origin is validated before cache,
// and CORS is varied by the exact origin; cache keys contain no arbitrary parameters
// for the overview. Other report queries stay bounded and use browser caching.
async function edge(req,env,ctx){
 const u=new URL(req.url),origin=req.headers.get('Origin')||'';
 if(req.method==='GET'&&u.pathname==='/api/dashboard'&&typeof caches!=='undefined'&&ctx){
  const allowed=String(env.FRONTEND_ORIGIN||'').split(',').map(s=>s.trim());
  if(origin&&!allowed.includes(origin))return handle(req,env);
  const key=new Request(u.origin+'/api/dashboard?origin='+encodeURIComponent(origin||'none'));
  const cached=await caches.default.match(key);if(cached)return cached;
  const response=await handle(req,env);
  if(response.ok)ctx.waitUntil(caches.default.put(key,response.clone()).catch(()=>{}));
  return response;
 }
 return handle(req,env);
}
export default {fetch:edge};
