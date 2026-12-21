import test from 'node:test';
import assert from 'node:assert/strict';
import {feedAssertions,assertionEvent} from '../cloud/assertions.mjs';
import {providerProbe,providers} from '../cloud/core.mjs';
const good={status:{indicator:'none',description:'All Systems Operational'}};
const evaluate=(opts={})=>feedAssertions({code:200,ms:1500,json:good,bodyState:'parsed',checkedAt:123,...opts});
const results=r=>r.tests.map(t=>t.result);
test('assertions distinguish exact HTTP status, timing boundary and required JSON fields',()=>{
 assert.deepEqual(results(evaluate()),['PASS','PASS','PASS']);
 assert.deepEqual(results(evaluate({code:201,ms:1501,json:{status:{indicator:'none'}}})),['FAIL','FAIL','FAIL']);
 assert.deepEqual(results(evaluate({code:null,ms:null,bodyState:'not_read'})),['FAIL','SKIPPED','SKIPPED']);
 assert.deepEqual(results(evaluate({json:{status:{indicator:'fake',description:'ok'}}})),['PASS','PASS','FAIL']);
});
test('provider assertions reuse existing response including a valid reported outage',async()=>{
 let calls=0;const actual={status:{indicator:'major',description:'Outage'},secret:'DO NOT STORE RAW'};
 const p=await providerProbe(providers[0],async()=>{calls++;return Response.json(actual)},123);
 assert.equal(calls,1);assert.equal(p.status,'provider_outage');assert.deepEqual(results(p.assertions),['PASS','PASS','PASS']);
 assert.equal(p.assertions.checkedAt,123);assert.ok(!JSON.stringify(p.assertions).includes('DO NOT STORE RAW'));
});
test('malformed JSON and invalid contract fail independently of HTTP success',async()=>{
 for(const body of ['{',JSON.stringify({status:{indicator:'invalid',description:'bad'}})]){
  const p=await providerProbe(providers[0],async()=>new Response(body),123);
  assert.equal(p.status,'unknown');assert.equal(p.assertions.tests[0].result,'PASS');assert.equal(p.assertions.tests[2].result,'FAIL');
 }
 const partial=await providerProbe(providers[0],async()=>Response.json({status:{indicator:'none'}}),123);
 assert.equal(partial.status,'up');assert.equal(partial.assertions.tests[2].result,'FAIL');
});
test('non-success, missing response and over-limit body produce honest skips',async()=>{
 const responses=[async()=>new Response('bad',{status:503}),async()=>{throw Error('network')},async()=>new Response('x'.repeat(512001))];
 for(const fetcher of responses){
  const p=await providerProbe(providers[0],fetcher,123);
  assert.equal(p.status,'unknown');assert.equal(p.assertions.tests[2].result,'SKIPPED');
 }
});
test('assertion event reports changed failures once, and does not call skipped tests recovered',()=>{
 const fail=evaluate({json:{}}),pass=evaluate(),skip=evaluate({bodyState:'too_large'});
 assert.match(assertionEvent(undefined,fail),/failed/);
 assert.equal(assertionEvent(fail,fail),null);
 assert.match(assertionEvent(fail,pass),/cleared/);
 assert.match(assertionEvent(fail,skip),/skipped/);
});
