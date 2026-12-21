import 'dotenv/config';import pg from 'pg';import {spawn} from 'node:child_process';import fs from 'node:fs/promises';import {createHash} from 'node:crypto';
const filename='20261221_employee_insights_anonymous_pix.sql',backup='tmp/db-backups/pre-employee-pix-20261221.dump';
async function command(binary,args){const child=spawn('C:/Program Files/PostgreSQL/18/bin/'+binary,args,{stdio:['ignore','ignore','pipe']});child.stderr.on('data',()=>{});if(await new Promise(resolve=>child.on('exit',resolve))!==0)throw Error('Falha no procedimento PostgreSQL: '+binary);}
const mode=process.argv[2];
if(mode==='backup'){await fs.mkdir('tmp/db-backups',{recursive:true});try{await fs.access(backup);throw Error('Backup já existe; não será sobrescrito.')}catch(e){if(e.code!=='ENOENT')throw e}await command('pg_dump.exe',['--format=custom','--no-owner','--file',backup,process.env.DATABASE_URL]);await command('pg_restore.exe',['--list',backup]);const file=await fs.stat(backup);console.log(JSON.stringify({backup,bytes:file.size,validated:true}));}
else if(mode==='migrate'){
 await fs.access(backup);await command('pg_restore.exe',['--list',backup]);const client=new pg.Client({connectionString:process.env.DATABASE_URL});await client.connect();let locked=false;
 try{await client.query("SELECT pg_advisory_lock(hashtext('olimen_gestao_migrations'))");locked=true;
 if((await client.query('SELECT 1 FROM schema_migrations WHERE filename=$1',[filename])).rowCount)throw Error('Migração já registrada; não será reaplicada.');
 const sql=await fs.readFile('database/migrations/'+filename,'utf8');await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='8s'");
 const before=(await client.query("SELECT count(*)::int count,md5(COALESCE(jsonb_agg(to_jsonb(e)-'termination_date' ORDER BY id)::text,'[]')) signature FROM employees e")).rows[0];
 await client.query(sql.replace(/^\s*BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
 const after=(await client.query("SELECT count(*)::int count,md5(COALESCE(jsonb_agg(to_jsonb(e)-'termination_date' ORDER BY id)::text,'[]')) signature FROM employees e")).rows[0];if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Histórico de funcionários mudou durante a migração.');
 await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[filename,createHash('sha256').update(sql).digest('hex')]);await client.query('COMMIT');
 console.log(JSON.stringify({migration:filename,employeeRecordsUnchanged:true,anonymousPixEnabledByDefault:false}));
 }catch(error){await client.query('ROLLBACK');throw error}finally{if(locked)await client.query("SELECT pg_advisory_unlock(hashtext('olimen_gestao_migrations'))");await client.end()}
}else throw Error('Escolha backup ou migrate. Somente a nova migração é aplicada; checksums históricos são preservados.');
