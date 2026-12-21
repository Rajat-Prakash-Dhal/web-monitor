import {feedAssertions,FEED_BODY_LIMIT} from './assertions.mjs';
export const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
export const LIMITS={monitors:20,customBatch:5,providerBatch:2,budget:80000,rawDays:30,hourlyDays:90,dailyDays:365,logDays:7,incidentDays:365};
export const providers=[
  {id:'github',name:'GitHub',host:'https://www.githubstatus.com',category:'Developer tools',mark:'GH'},
  {id:'cloudflare',name:'Cloudflare',host:'https://www.cloudflarestatus.com',category:'Network & CDN',mark:'CF'},
  {id:'openai',name:'OpenAI',host:'https://status.openai.com',category:'AI services',mark:'OA'},
  {id:'discord',name:'Discord',host:'https://discordstatus.com',category:'Communication',mark:'DC'},
  {id:'vercel',name:'Vercel',host:'https://www.vercel-status.com',category:'Hosting',mark:'VC'},
  {id:'supabase',name:'Supabase',host:'https://status.supabase.com',category:'Database',mark:'SB'},
];
export const initialProvider=p=>({...p,status:'unknown',description:'Waiting for provider feed',incidents:[],components:[],lastSuccess:null});
export function validateTargets(list){
 if(!Array.isArray(list)||list.length>LIMITS.monitors)throw Error('Maximum 20 configured monitors');
 const ids=new Set(),urls=new Set();
 return list.map(t=>{
  if(!t||typeof t!=='object'||typeof t.id!=='string'||!/^[a-z][a-z0-9-]{0,39}$/.test(t.id))throw Error('Invalid monitor ID: '+JSON.stringify(t?.id));
  if(ids.has(t.id))throw Error('Duplicate monitor ID: '+t.id);
  if(typeof t.name!=='string'||!t.name.trim()||t.name.length>60)throw Error('Invalid monitor name: '+t.id);
  const u=new URL(t.url);
  // Trusted configuration only, not arbitrary user URLs; Workers fetch cannot pin DNS.
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.search||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||/\.(local|internal|localhost|test|invalid|onion)$/i.test(u.hostname)||urls.has(u.href))throw Error('Configured target must be unique public HTTPS hostname without credentials/query/port');
  ids.add(t.id);urls.add(u.href);return {id:t.id,name:t.name,url:u.href};
 });
}
export function classify(code,ms){
 if(code>=200&&code<300)return {status:ms>1500?'degraded':'up',type:'success',valid:1,reachable:1};
 if(code>=300&&code<400)return {status:'redirect',type:'success',valid:1,reachable:1};
 if([401,403,429].includes(code))return {status:'restricted',type:'restricted',valid:0,reachable:0};
 if(code>=500&&code<=599)return {status:'suspected',type:'http5xx',valid:1,reachable:0};
 if(code>=400&&code<500)return {status:'unknown',type:'client_error',valid:0,reachable:0};
 return {status:'suspected',type:'network',valid:0,reachable:0};
}
export async function probe(url,fetcher=fetch){
 const start=Date.now();try{
  const r=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(5000),headers:{'User-Agent':'PulsePortfolioMonitor/2.0','Accept':'*/*'}});
  const ms=Math.max(0,Date.now()-start),code=r.status;await r.body?.cancel();
  return {...classify(code,ms),code,ms,detail:code>=300&&code<400?'Redirect received; destination not probed':`HTTP ${code}`};
 }catch(error){console.error('[HTTP probe]',url,error);return {...classify(null,null),code:null,ms:null,detail:'No response from this monitoring location'};}
}
// State transitions: only repeat comparable failures; keep an open incident
// until TWO healthy/reachable observations. Unknown/restricted never confirms downtime.
export function transition(m,r,open){
 let failures=0,successes=0,failure_type=null,status=r.status,incident='none',next=5*MIN;
 if(r.type==='http5xx'||r.type==='network'){
  failure_type=r.type;failures=m.failure_type===r.type?(m.failures||0)+1:1;
  status=failures>=3&&r.type==='http5xx'?'endpoint_failure':'suspected';
  next=failures<3?MIN:2*MIN;
  if(failures>=3&&!open)incident='open';
  if(open&&status==='endpoint_failure'&&open.status!=='endpoint_failure')incident='escalate';
 }else if(r.type==='success'){
  if(open){
   // A slow response is reachable, but not a healthy recovery confirmation.
   successes=r.status==='up'||r.status==='redirect'?(m.successes||0)+1:0;
   if(successes>=2){incident='resolve';status=r.status;next=5*MIN;}
   else {status='recovering';next=2*MIN;}
  }else next=r.status==='degraded'?2*MIN:5*MIN;
 }else{next=r.type==='restricted'?30*MIN:5*MIN;}
 return {status,failures,successes,failure_type,incident,next};
}
export const available=(valid,reachable)=>valid?100*reachable/valid:null;
const str=(v,n=300)=>typeof v==='string'?v.slice(0,n):'';
export function parseProvider(p,j,now){
 const indicator=j?.status?.indicator;
 if(!['none','minor','major','critical','maintenance'].includes(indicator))throw Error('Invalid provider status');
 const incidents=(Array.isArray(j.incidents)?j.incidents:[]).slice(0,12).filter(i=>typeof i.id==='string'&&i.id.length<100).map(i=>({id:i.id,name:str(i.name),status:str(i.status,40),impact:str(i.impact,40),updated:str(i.updated_at,40),started:str(i.started_at||i.created_at,40),url:typeof i.shortlink==='string'&&i.shortlink.startsWith('https://')?i.shortlink:undefined}));
 const components=(Array.isArray(j.components)?j.components:[]).filter(c=>typeof c.name==='string').map(c=>({name:str(c.name,120),status:str(c.status,40)})).sort((a,b)=>Number(a.status==='operational')-Number(b.status==='operational')||a.name.localeCompare(b.name)).slice(0,100);
 return {...p,status:({none:'up',minor:'degraded',major:'provider_outage',critical:'provider_outage',maintenance:'maintenance'})[indicator],description:str(j.status.description),lastSuccess:now,updated:now,incidents,components};
}
export async function providerProbe(p,fetcher=fetch,now=Date.now()){
 const start=Date.now();
 let code=null,ms=null,json=null,bodyState='not_read';
 const report=()=>feedAssertions({code,ms,json,bodyState,checkedAt:now});
 try{
  const r=await fetcher(p.host+'/api/v2/summary.json',{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});
  code=r.status;ms=Math.max(0,Date.now()-start);
  if(!r.ok){await r.body?.cancel().catch(()=>{});throw Error('HTTP '+r.status);}
  // Use the existing bounded read and JSON parse for both status and assertions.
  bodyState='unavailable';
  const reader=r.body?.getReader();if(!reader)throw Error('Empty feed');
  const parts=[];let size=0;
  try{
   while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>FEED_BODY_LIMIT){bodyState='too_large';await reader.cancel();throw Error('Feed too large');}parts.push(value);}
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let off=0;for(const chunk of parts){bytes.set(chunk,off);off+=chunk.length;}
  bodyState='invalid';
  json=JSON.parse(new TextDecoder().decode(bytes));
  bodyState='parsed';
  return {...parseProvider(p,json,now),assertions:report()};
 }catch(error){
  console.error('[Provider probe]',p.name,error);
  return {...initialProvider(p),updated:now,description:'Provider feed unavailable; no outage inferred',assertions:report()};
 }
}
export function markFresh(snapshot,now=Date.now()){
 const age=now-(snapshot.heartbeat?.last_completed||0);
 const stale=!snapshot.heartbeat?.last_completed||age>3*MIN||['budget_paused','error'].includes(snapshot.heartbeat.state);
 return {...snapshot,stale,servedAt:now,monitors:snapshot.monitors.map(m=>({...m,status:!m.paused&&(stale||!m.last||now>m.next_due+2*MIN)?'unknown':m.status})),services:snapshot.services.map(p=>({...p,status:stale||!p.updated||now-p.updated>12*MIN?'unknown':p.status}))};
}
export function demo(s,previous={failures:0,successes:0,failure_type:null},open=null){
 const cases={healthy:[200,60],slow:[200,1800],error:[500,60],database:[503,60],timeout:[null,null]};
 if(!Object.hasOwn(cases,s))throw Error('Unknown scenario');
 const [code,ms]=cases[s],r={...classify(code,ms),code,ms,detail:'Simulated '+(code===null?'timeout':'HTTP '+code)+' — no live request'};
 return {result:r,transition:transition(previous,r,open)};
}
