export const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
export const rows=async(db,sql,...args)=>(await stmt(db,sql,...args).all()).results;
export const first=(db,sql,...args)=>stmt(db,sql,...args).first();
export const run=(db,sql,...args)=>stmt(db,sql,...args).run();
export const log=(db,now,level,source,message)=>stmt(db,'INSERT INTO logs(ts,level,source,message) VALUES(?,?,?,?)',now,level,source,message.slice(0,500));
export function aggregate(db,table,id,bucket,r){
 return stmt(db,`INSERT INTO ${table}(monitor_id,bucket,total,valid,reachable,missed,latency_sum,latency_n,min_ms,max_ms) VALUES(?,?,?,?,?,?,?,?,?,?) 
 ON CONFLICT(monitor_id,bucket) DO UPDATE SET total=total+1,valid=valid+excluded.valid,reachable=reachable+excluded.reachable,missed=missed+excluded.missed,latency_sum=latency_sum+excluded.latency_sum,latency_n=latency_n+excluded.latency_n,min_ms=CASE WHEN excluded.min_ms IS NULL THEN min_ms WHEN min_ms IS NULL THEN excluded.min_ms ELSE MIN(min_ms,excluded.min_ms) END,max_ms=CASE WHEN excluded.max_ms IS NULL THEN max_ms WHEN max_ms IS NULL THEN excluded.max_ms ELSE MAX(max_ms,excluded.max_ms) END`,id,bucket,1,r.valid,r.reachable,r.missed||0,r.ms??0,r.ms===null?0:1,r.ms,r.ms);
}
