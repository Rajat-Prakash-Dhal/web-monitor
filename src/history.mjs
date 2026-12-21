// Browser-only, bounded observation history. No background checks or API calls.
export const HISTORY_KEY='pulse-visitor-history-v1';
export const DAY=86400000, MAX_SITES=10, MAX_SAMPLES=100, RETENTION=30*DAY;
export const PORTFOLIO_MONITOR_ID='portfolio';
const statuses=new Set(['up','degraded','redirect','restricted','unknown','suspected','endpoint_failure','down']);
const hostPattern=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
export function cleanSample(s,now=Date.now()){
 if(!s||!Number.isFinite(s.ts)||s.ts<now-RETENTION||s.ts>now+60000||!statuses.has(s.status))return null;
 if(typeof s.complete!=='boolean'||!(s.code===null||Number.isInteger(s.code)&&s.code>=200&&s.code<=599)||!Number.isFinite(s.ms)||s.ms<0||s.ms>120000)return null;
 if(s.complete!==(s.code!==null))return null;
 return {ts:s.ts,status:s.status,code:s.code,ms:Math.round(s.ms),complete:s.complete,redirects:Number.isInteger(s.redirects)?Math.max(0,Math.min(5,s.redirects)):0,requestsUsed:Number.isInteger(s.requestsUsed)?Math.max(1,Math.min(6,s.requestsUsed)):1,detail:typeof s.detail==='string'?s.detail.slice(0,300):''};
}
export function pruneHistory(value,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([host,rows])=>hostPattern.test(host)&&host.length<=253&&Array.isArray(rows)).map(([host,rows])=>[host,rows.map(s=>cleanSample(s,now)).filter(Boolean).sort((a,b)=>a.ts-b.ts).slice(-MAX_SAMPLES)]).filter(([,rows])=>rows.length).sort((a,b)=>b[1].at(-1).ts-a[1].at(-1).ts).slice(0,MAX_SITES));
}
export function readHistory(storage,now=Date.now()){
 try{return pruneHistory(JSON.parse(storage.getItem(HISTORY_KEY)||'{}'),now)}catch{return {}}
}
export function saveHistory(storage,history,now=Date.now()){
 try{storage.setItem(HISTORY_KEY,JSON.stringify(pruneHistory(history,now)));return true}catch{return false}
}
export function recordCheck(history,result,now=Date.now()){
 let host;try{host=new URL(result.url).hostname}catch{return {history,host:null}}
 const sample=cleanSample({...result,ts:result.checkedAt},now);
 if(!hostPattern.test(host)||!sample)return {history,host:null};
 const previous=pruneHistory(history,now);
 return {history:pruneHistory({...previous,[host]:[...(previous[host]||[]),sample]},now),host};
}
// Same valid/reachable HTTP categories as the backend. Unknown/restricted excluded.
export function outcome(s){
 if(!s.complete)return 'unknown';
 if(s.code>=200&&s.code<400)return 'reachable';
 if(s.code>=500&&s.code<=599)return 'failure';
 return 'unknown';
}
export function summarize(rows){
 const reachable=rows.filter(r=>outcome(r)==='reachable').length,failed=rows.filter(r=>outcome(r)==='failure').length,valid=reachable+failed;
 const times=rows.filter(r=>r.complete).map(r=>r.ms).sort((a,b)=>a-b);
 const n=times.length,round=v=>Math.round(v);
 return {total:rows.length,valid,reachable,failed,unknown:rows.length-valid,availability:valid?100*reachable/valid:null,min:n?times[0]:null,max:n?times[n-1]:null,average:n?round(times.reduce((a,b)=>a+b,0)/n):null,median:n?round((times[Math.floor((n-1)/2)]+times[Math.floor(n/2)])/2):null,p95:n?times[Math.ceil(.95*n)-1]:null};
}
export function filterRows(rows,days,now=Date.now()){
 return rows.filter(r=>r.ts>=(Math.floor(now/DAY)-days+1)*DAY&&r.ts<=now+60000).sort((a,b)=>a.ts-b.ts);
}
export function dailyRows(rows,days,now=Date.now()){
 const today=Math.floor(now/DAY)*DAY;
 return Array.from({length:days},(_,i)=>{const ts=today-(days-1-i)*DAY;return {ts,...summarize(rows.filter(r=>r.ts>=ts&&r.ts<ts+DAY))}});
}
export function codeGroups(rows){
 const groups={'2xx':0,'3xx':0,'4xx':0,'5xx':0,'No final response':0};
 for(const r of rows){const key=r.complete&&r.code?Math.floor(r.code/100)+'xx':'No final response';groups[key]=(groups[key]||0)+1}
 return Object.entries(groups);
}
export function latencyGroups(rows){
 const bins=[['< 250 ms',0],['250–499 ms',0],['500–999 ms',0],['1–1.99 s',0],['≥ 2 s',0]];
 for(const r of rows.filter(r=>r.complete)){const i=r.ms<250?0:r.ms<500?1:r.ms<1000?2:r.ms<2000?3:4;bins[i][1]++}
 return bins;
}
export function demoRows(now=Date.now()){
 const today=Math.floor(now/DAY)*DAY;
 return Array.from({length:90},(_,i)=>{
 const day=Math.floor(i/3),ts=today-(29-day)*DAY+((i%3)*6+1)*3600000;
 const code=i===37||i===38?503:i===67?null:200,ms=code===null?8000:i===54?1960:180+(i*137%630);
 return {ts,status:code===null?'unknown':code===503?'suspected':ms>1500?'degraded':'up',code,ms,complete:code!==null,redirects:0,requestsUsed:1,detail:'Simulated observation — not a real HTTP request'};
 }).filter(r=>r.ts<=now);
}
function cell(value){
 let s=String(value??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
export function toCSV(rows,source,site){
 return [['Source','Website','UTC timestamp','Status','Final HTTP code','Elapsed ms','Complete','Redirects','Requests used','Detail'],...rows.map(r=>[source,site,new Date(r.ts).toISOString(),r.status,r.code,r.ms,r.complete,r.redirects,r.requestsUsed,r.detail])].map(row=>row.map(cell).join(',')).join('\r\n');
}
