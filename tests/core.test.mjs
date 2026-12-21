import test from 'node:test';import assert from 'node:assert/strict';
import {classify,transition,validateTargets,available,markFresh,parseProvider,providerProbe,demo,MIN,providers} from '../cloud/core.mjs';
test('public targets are exact, unique, capped and HTTPS-only',()=>{
 assert.equal(validateTargets([{id:'ok',name:'OK',url:'https://example.com'}])[0].url,'https://example.com/');
 for(const url of ['http://example.com','https://127.0.0.1','https://localhost','https://foo.internal','https://user:pass@example.com','https://example.com:8443','https://example.com/?token=secret']) assert.throws(()=>validateTargets([{id:'ok',name:'OK',url}]),undefined,url);
 assert.throws(()=>validateTargets(Array.from({length:21},(_,i)=>({id:'x'+i,name:'X',url:'https://example.com/'+i}))));
 assert.throws(()=>validateTargets([{id:'x',name:'A',url:'https://example.com/'},{id:'x',name:'B',url:'https://example.org/'}]));
});
test('HTTP status classifications avoid false global downtime',()=>{
 assert.equal(classify(200,100).status,'up');assert.equal(classify(200,2000).status,'degraded');
 assert.equal(classify(301,100).status,'redirect');assert.equal(classify(403,100).status,'restricted');assert.equal(classify(429,100).status,'restricted');
 assert.equal(classify(404,100).valid,0);assert.equal(classify(503,100).type,'http5xx');assert.equal(classify(null,null).type,'network');
});
test('three comparable HTTP failures open one endpoint incident; two good checks resolve',()=>{
 let s={},open=null;const bad=classify(500,10);
 for(let i=1;i<=3;i++){s=transition(s,bad,open);assert.equal(s.failures,i);assert.equal(s.incident,i===3?'open':'none');}
 assert.equal(s.status,'endpoint_failure');open={status:s.status};s=transition(s,bad,open);assert.equal(s.incident,'none');
 s=transition(s,classify(200,50),open);assert.equal(s.status,'recovering');assert.equal(s.incident,'none');
 s=transition(s,classify(200,50),open);assert.equal(s.incident,'resolve');
});
test('repeated network failure only opens unconfirmed incident; mixed failures reset streak',()=>{
 let s=transition({},classify(null,null),null);s=transition(s,classify(503,10),null);assert.equal(s.failures,1);
 s=transition(s,classify(null,null),null);s=transition(s,classify(null,null),null);s=transition(s,classify(null,null),null);
 assert.equal(s.status,'suspected');assert.equal(s.incident,'open');assert.equal(s.next,2*MIN);
 assert.equal(transition(s,classify(403,20),{status:'suspected'}).incident,'none');
});
test('restricted/slow responses use adaptive intervals; degraded is not recovery',()=>{
 assert.equal(transition({},classify(429,20),null).next,30*MIN);
 assert.equal(transition({},classify(200,2000),null).next,2*MIN);
 assert.equal(transition({successes:1},classify(200,2000),{status:'endpoint_failure'}).successes,0);
});
test('unknown samples excluded from measured availability',()=>{assert.equal(available(0,0),null);assert.equal(available(4,3),75);});
test('stale or quota-paused snapshot marks status unknown but preserves historical record',()=>{
 const now=10*MIN,s={heartbeat:{last_completed:now-4*MIN,state:'healthy'},monitors:[{status:'up',last:{ts:now-4*MIN},next_due:now}],services:[{status:'up',updated:now}]};
 const out=markFresh(s,now);assert.equal(out.stale,true);assert.equal(out.monitors[0].status,'unknown');assert.equal(out.services[0].status,'unknown');assert.equal(s.monitors[0].status,'up');
 assert.equal(markFresh({...s,heartbeat:{last_completed:now,state:'budget_paused'}},now).stale,true);
});
test('provider report sorting, malformed feed protection and labels',async()=>{
 const p=providers[0],j={status:{indicator:'major',description:'Major issue'},components:[{name:'Good',status:'operational'},{name:'Bad',status:'major_outage'}],incidents:[]};
 const r=parseProvider(p,j,123);assert.equal(r.status,'provider_outage');assert.equal(r.components[0].name,'Bad');
 assert.throws(()=>parseProvider(p,{},123));assert.equal((await providerProbe(p,async()=>new Response('invalid'),123)).status,'unknown');
});
test('sandbox uses same state machine without external calls',()=>{const s=demo('error');assert.equal(s.result.code,500);assert.equal(s.transition.status,'suspected');assert.match(s.result.detail,/Simulated/);});
