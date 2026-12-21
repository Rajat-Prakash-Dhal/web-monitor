import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {readFile,mkdir,readdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {localQuick} from './local-quick.mjs';
const bundle=await build({entryPoints:['cloud/local.mjs'],bundle:true,format:'esm',platform:'browser',write:false,target:'es2022'});
await mkdir('.pulse-local',{recursive:true});
const emulator=new Miniflare(convertV4MiniflareOptions({
 host:'127.0.0.1',port:4174,modules:true,script:bundle.outputFiles[0].text,
 compatibilityDate:'2026-01-01',
 d1Databases:{DB:'00000000-0000-0000-0000-000000000000'},resourcePersistencePath:resolve('.pulse-local'),
 serviceBindings:{QUICK_FETCH:req=>localQuick(req)},
 bindings:{QUICK_CHECK_MODE:'local',FRONTEND_ORIGIN:'http://localhost:5173,http://127.0.0.1:5173'}
}));
let frontend,timer,stopped=false,busy=false;
async function shutdown(){if(stopped)return;stopped=true;clearInterval(timer);frontend?.kill();await emulator.dispose();}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
try{
 const db=await emulator.getD1Database('DB');
 for(const file of (await readdir('cloud/migrations')).filter(f=>f.endsWith('.sql')).sort()){
  const schema=await readFile('cloud/migrations/'+file,'utf8');
  await db.batch(schema.split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
 }
 console.log('Pulse D1 emulator ready at',String(await emulator.ready));
 frontend=spawn(process.execPath,['node_modules/vite/bin/vite.js'],{stdio:'inherit'});
 frontend.on('exit',code=>{process.exitCode=code||0;shutdown();});
 async function fire(){if(stopped||busy)return;busy=true;try{const r=await emulator.dispatchFetch('http://127.0.0.1:4174/__pulse_local_tick',{method:'POST'});console.log('[Local scheduler]',await r.text());}catch(e){console.warn('[Local scheduler]',e.message);}finally{busy=false;}}
 timer=setInterval(fire,60000);void fire();
}catch(e){await shutdown();throw e;}
