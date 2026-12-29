import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const {default:pm2}=await import('file:///C:/Users/Win%2010/AppData/Roaming/npm/node_modules/pm2/index.js');
const call=(method,...args)=>new Promise((resolve,reject)=>pm2[method](...args,(error,data)=>error?reject(error):resolve(data)));
const root=process.cwd();const names=['controle-os-backend','controle-os-frontend'];const previous=[];
await call('connect');
try{
 for(const name of names){const [proc]=await call('describe',name);if(!proc||proc.pm2_env.status!=='online')throw new Error(name+' não está online');previous.push({name,script:proc.pm2_env.pm_exec_path,cwd:proc.pm2_env.pm_cwd,env:proc.pm2_env.env});}
 if(path.resolve(previous[0].cwd)!==path.resolve(root))await fs.copyFile(path.join(previous[0].cwd,'.env'),path.join(root,'.env'));
 const uploads=path.join(root,'uploads');try{await fs.lstat(uploads)}catch{await fs.symlink(await fs.realpath(path.join(previous[0].cwd,'uploads')),uploads,'junction')}
 await call('stop',previous[0].name);
 console.log(execFileSync(process.execPath,['scripts/apply-reference-p0-migration.mjs',process.argv[2]],{cwd:root,encoding:'utf8',windowsHide:true}));
 for(const [index,old] of previous.entries()){
  await call('delete',old.name);
  await call('start',{name:old.name,script:path.join(root,index===0?'backend/src/server.js':'server.js'),cwd:root,env:old.env,windowsHide:true});
  for(let attempt=0;attempt<30;attempt++){try{const response=await fetch(index===0?'http://127.0.0.1:3333/api/health':'http://127.0.0.1:4173/');if(response.ok)break}catch{}if(attempt===29)throw new Error('Saúde não confirmada: '+old.name);await new Promise(resolve=>setTimeout(resolve,500));}
 }
 await call('dump');const processes=[];
 for(const name of names){const [proc]=await call('describe',name);processes.push({name,status:proc.pm2_env.status,cwd:proc.pm2_env.pm_cwd,script:proc.pm2_env.pm_exec_path});assertOnline(proc)}
 const report={checked_at:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),pm2_saved:true,processes};await fs.writeFile('reports/reference-p0/deployment.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(error){for(const old of previous){try{await call('delete',old.name)}catch{}await call('start',old)}await call('dump');throw error}finally{pm2.disconnect()}
function assertOnline(proc){if(proc.pm2_env.status!=='online')throw new Error('Processo não está online')}
