import test from 'node:test';
import assert from 'node:assert/strict';
import {recordCheck,pruneHistory,readHistory,saveHistory,summarize,dailyRows,filterRows,codeGroups,latencyGroups,demoRows,toCSV,HISTORY_KEY,DAY,RETENTION} from '../src/history.mjs';
const now=Date.UTC(2026,11,21,12);
const result=(host='example.com',ts=now,code=200)=>({url:'https://'+host+'/',checkedAt:ts,status:code===null?'unknown':code===503?'suspected':code===429?'restricted':'up',code,ms:400,complete:code!==null,redirects:1,requestsUsed:2,detail:'test'});
const sample=(code,ts=now,ms=400)=>({...result('example.com',ts,code),ts,ms});
test('separate host histories and attempts; limits 10 sites and 100 samples each',()=>{
 let history={};
 for(let i=0;i<105;i++)history=recordCheck(history,result('example.com',now-1000+i),now).history;
 assert.equal(history['example.com'].length,100);
 for(let i=0;i<11;i++)history=recordCheck(history,result('site'+i+'.com',now-11+i),now).history;
 assert.equal(Object.keys(history).length,10);assert.equal(history['site10.com'].length,1);
 assert.ok(!history['example.com']);
});
test('drop expired and malformed storage and refuse incomplete contradictory samples',()=>{
 const h=pruneHistory({'example.com':[sample(200,now-RETENTION-1),sample(200),{...sample(200),complete:false},null],oops:[sample(200)]},now);
 assert.equal(h['example.com'].length,1);assert.equal(h.oops,undefined);
 assert.deepEqual(readHistory({getItem(){throw Error('blocked')}},now),{});
 assert.equal(saveHistory({setItem(){throw Error('full')}},h,now),false);
 let data;const storage={setItem(k,v){assert.equal(k,HISTORY_KEY);data=v},getItem(){return data}};
 assert.equal(saveHistory(storage,h,now),true);assert.deepEqual(readHistory(storage,now),h);
});
test('availability excludes unknown and 4xx; latency percentiles only final responses',()=>{
 const rows=[sample(200,now,100),sample(301,now,200),sample(503,now,300),sample(429,now,400),sample(null,now,8000)];
 const s=summarize(rows);assert.equal(s.total,5);assert.equal(s.valid,3);assert.equal(s.unknown,2);assert.equal(s.availability,100*2/3);
 assert.equal(s.average,250);assert.equal(s.median,250);assert.equal(s.p95,400);assert.equal(s.min,100);assert.equal(s.max,400);
 assert.equal(summarize([sample(null)]).availability,null);
});
test('UTC periods preserve no-observation days and exclude out-of-range data',()=>{
 const rows=[sample(200,now),sample(503,now-2*DAY),sample(200,now-7*DAY)];
 const filtered=filterRows(rows,7,now);assert.equal(filtered.length,2);
 const daily=dailyRows(filtered,7,now);assert.equal(daily.length,7);
 assert.equal(daily.at(-1).availability,100);assert.equal(daily.at(-2).availability,null);assert.equal(daily.at(-3).availability,0);
});
test('histograms account for every observation and exclude incomplete latency',()=>{
 const rows=[sample(200,now,100),sample(301,now,400),sample(429,now,700),sample(503,now,2100),sample(null)];
 assert.equal(codeGroups(rows).reduce((a,[,n])=>a+n,0),5);assert.equal(latencyGroups(rows).reduce((a,[,n])=>a+n,0),4);
});
test('demo is separate, labelled, deterministic, not projected into future and CSV is escaped',()=>{
 const rows=demoRows(now);assert.deepEqual(rows,demoRows(now));assert.ok(rows.length>=87&&rows.length<=90);assert.ok(rows.every(r=>r.ts<=now&&r.detail.includes('Simulated')));
 const csv=toCSV([{...rows[0],detail:'=SUM(1,2) "x"'}],'SIMULATED','Portfolio Demo');
 assert.match(csv,/SIMULATED/);assert.match(csv,/"'=SUM\(1,2\) ""x"""/);assert.doesNotMatch(csv,/rajatprakashdhal/);
});
