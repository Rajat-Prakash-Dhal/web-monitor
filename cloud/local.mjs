// Local emulator entry only. Production API and scheduler use separate entrypoints.
import api from './api.mjs';
import monitor from './monitor.mjs';
export default {
 async fetch(request,env,ctx){
  if(new URL(request.url).pathname==='/__pulse_local_tick'){
   if(request.method!=='POST')return new Response('Method not allowed',{status:405});
   try{await monitor.scheduled({scheduledTime:Date.now()},env,ctx);return new Response('Local tick completed');}
   catch(e){return new Response('Local tick failed: '+e.message,{status:503});}
  }
  return api.fetch(request,env,ctx);
 },
 scheduled:monitor.scheduled
};
