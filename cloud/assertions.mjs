// Lightweight checks for existing official JSON feed requests.
// The report contains bounded metadata only, never response bodies.
export const RESPONSE_LIMIT_MS=1500;
export const FEED_BODY_LIMIT=512000;
const indicators=new Set(['none','minor','major','critical','maintenance']);
export function feedAssertions({code=null,ms=null,json=null,bodyState='not_read',checkedAt}){
 const validBody=indicators.has(json?.status?.indicator)&&typeof json?.status?.description==='string';
 const tests=[
  {id:'http',label:'HTTP status',expected:'200',actual:code===null?'No response':String(code),result:code===200?'PASS':'FAIL'},
  {id:'latency',label:'Response time (headers)',expected:'≤ '+RESPONSE_LIMIT_MS+' ms',actual:ms===null?'No response':ms+' ms',result:ms===null?'SKIPPED':ms<=RESPONSE_LIMIT_MS?'PASS':'FAIL'},
  {id:'body',label:'JSON response contract',expected:'status.indicator: known value; status.description: string',
   actual:bodyState==='parsed'?(validBody?'Required fields valid':'Missing or invalid required fields'):({not_read:'No eligible response',invalid:'Malformed JSON',too_large:'Body above size limit',unavailable:'Body unavailable'})[bodyState]||'Body unavailable',
   result:bodyState==='parsed'?(validBody?'PASS':'FAIL'):bodyState==='invalid'?'FAIL':'SKIPPED'}
 ];
 return {checkedAt,tests};
}
export function failedAssertions(report){
 return (report?.tests||[]).filter(t=>t.result==='FAIL').map(t=>t.label);
}
export function assertionEvent(previous,current){
 const before=failedAssertions(previous),after=failedAssertions(current);
 if(before.join('|')===after.join('|'))return null;
 if(after.length)return 'API assertions failed: '+after.join(', ');
 // Do not imply recovery if any prior failed test is now skipped.
 const cleared=before.every(label=>current?.tests.some(t=>t.label===label&&t.result==='PASS'));
 return cleared?'API assertion failures cleared':'API assertion failures changed; some checks skipped';
}
