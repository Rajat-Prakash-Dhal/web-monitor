import test from 'node:test';
import assert from 'node:assert/strict';
import {providerSummary} from '../src/provider-summary.mjs';
import {providers} from '../cloud/core.mjs';
const fixture=statuses=>providers.map((p,i)=>({...p,status:statuses[i]??'unknown'}));
test('operational 5/6 is distinct from valid feeds 6/6',()=>{
 assert.deepEqual(providerSummary(fixture(['up','degraded','up','up','up','up'])),{total:6,operational:5,degraded:1,outages:0,maintenance:0,unknown:0,valid:6});
});
test('outages and maintenance are valid reports, unknown is not an outage',()=>{
 assert.deepEqual(providerSummary(fixture(['up','degraded','provider_outage','maintenance','unknown','up'])),{total:6,operational:2,degraded:1,outages:1,maintenance:1,unknown:1,valid:5});
});
test('empty, partial, duplicate, unexpected and stale snapshots never inflate the denominator',()=>{
 assert.equal(providerSummary().unknown,6);
 assert.deepEqual(providerSummary([{id:'github',status:'up'},{id:'github',status:'up'},{id:'not-a-provider',status:'up'},{id:'cloudflare',status:'pending'}]),{total:6,operational:1,degraded:0,outages:0,maintenance:0,unknown:5,valid:1});
 assert.deepEqual(providerSummary(fixture(Array(6).fill('up')),true),{total:6,operational:0,degraded:0,outages:0,maintenance:0,unknown:6,valid:0});
});
