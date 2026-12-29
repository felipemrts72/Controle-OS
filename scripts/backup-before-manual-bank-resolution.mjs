import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const url=new URL(process.env.DATABASE_URL),directory=resolve('tmp/db-backups');
await fs.mkdir(directory,{recursive:true});
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),file=resolve(directory,'pre-manual-bank-resolution-'+stamp+'.dump');
const env={...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:decodeURIComponent(url.pathname.slice(1)),...(url.searchParams.has('sslmode')?{PGSSLMODE:url.searchParams.get('sslmode')}:{})};
function run(command,args){return new Promise((resolve,reject)=>{const child=spawn(command,args,{env,stdio:['ignore','pipe','pipe']});let output='',errors='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>errors+=chunk);child.on('error',reject);child.on('exit',code=>code===0?resolve(output):reject(new Error('Backup/verificação falhou; código '+code+'. '+errors.replaceAll(process.env.DATABASE_URL,'[redacted]').slice(0,200))))})}
await run('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['--format=custom','--no-owner','--file',file]);
const contents=await run('C:/Program Files/PostgreSQL/18/bin/pg_restore.exe',['--list',file]);
const stat=await fs.stat(file);if(!stat.size||!contents.includes('TABLE DATA'))throw new Error('Backup não contém os dados esperados.');
const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);
const manifest={file,bytes:stat.size,sha256:hash.digest('hex'),verified_toc:true,created_at:new Date().toISOString()};
await fs.writeFile(file+'.json',JSON.stringify(manifest,null,2));console.log(JSON.stringify(manifest));
