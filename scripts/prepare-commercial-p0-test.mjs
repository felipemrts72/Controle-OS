import 'dotenv/config';
import pg from 'pg';import fs from 'node:fs/promises';import {spawnSync} from 'node:child_process';
const source=new URL(process.env.DATABASE_URL),name='olimen_p0_test_'+Date.now(),admin=new pg.Client({connectionString:source.toString()});if(!['localhost','127.0.0.1'].includes(source.hostname))throw new Error('Isolated tests require a local database');await admin.connect();
await admin.query('CREATE DATABASE "'+name+'"');await admin.end();
const env={...process.env,PGHOST:source.hostname,PGPORT:source.port||'5432',PGUSER:decodeURIComponent(source.username),PGPASSWORD:decodeURIComponent(source.password),PGDATABASE:decodeURIComponent(source.pathname.slice(1))};
await fs.mkdir('tmp/p0-isolated',{recursive:true});const backup='tmp/p0-isolated/source.dump';
for(const [cmd,args] of [['pg_dump',['-Fc','--no-owner','-f',backup]],['pg_restore',['--no-owner','--no-privileges','-d',name,backup]]]){const r=spawnSync('C:/Program Files/PostgreSQL/18/bin/'+cmd+'.exe',args,{env,encoding:'utf8',windowsHide:true});if(r.status)throw new Error(cmd+' failed: '+r.stderr.slice(0,150));}
source.pathname='/'+name;await fs.writeFile('tmp/p0-isolated/test.env','DATABASE_URL='+source.toString()+'\n');console.log('Isolated database prepared: '+name);
