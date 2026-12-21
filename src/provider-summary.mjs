// Read-only summary of the existing dashboard snapshot; no HTTP or storage work.
import {providers} from '../cloud/core.mjs';
export function providerSummary(services=[],stale=false){
 const states=new Map(services.map(s=>[s.id,s.status]));
 const counts={total:providers.length,operational:0,degraded:0,outages:0,maintenance:0,unknown:0,valid:0};
 for(const p of providers){
  const status=stale?'unknown':states.get(p.id);
  if(status==='up')counts.operational++;
  else if(status==='degraded')counts.degraded++;
  else if(status==='provider_outage')counts.outages++;
  else if(status==='maintenance')counts.maintenance++;
  else counts.unknown++;
 }
 counts.valid=counts.total-counts.unknown;
 return counts;
}
