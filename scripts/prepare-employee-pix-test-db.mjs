import 'dotenv/config';
import pg from 'pg';import {spawn} from 'node:child_process';import fs from 'node:fs/promises';
const name='codex_employee_pix_20261221',source=new URL(process.env.DATABASE_URL),target=new URL(source);target.pathname='/'+name;
const admin=new pg.Client({connectionString:source.href});await admin.connect();
try{
 if((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rowCount)throw Error('Banco de teste já existe; reutilize explicitamente sem recriar.');
 await fs.mkdir('tmp/employee-pix',{recursive:true});
 const schema='tmp/employee-pix/schema.sql';
 const child=spawn('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['--schema-only','--no-owner','--no-privileges','--file',schema,source.href],{stdio:['ignore','ignore','pipe']});let stderr='';child.stderr.on('data',c=>stderr+=c);if(await new Promise(r=>child.on('exit',r))!==0)throw Error('Falha ao copiar somente o esquema para homologação.');
 await admin.query('CREATE DATABASE '+name);
 const db=new pg.Client({connectionString:target.href});await db.connect();
 try{const actual=(await db.query('SELECT current_database() name')).rows[0].name;if(actual!==name)throw Error('Banco de teste não confirmado.');
 const restore=spawn('C:/Program Files/PostgreSQL/18/bin/psql.exe',['--set','ON_ERROR_STOP=1','--dbname',target.href,'--file',schema],{stdio:['ignore','ignore','pipe']});restore.stderr.on('data',()=>{});if(await new Promise(r=>restore.on('exit',r))!==0)throw Error('Falha ao restaurar esquema isolado.');
 const role=(await db.query("INSERT INTO roles(name,slug) VALUES('Administrador fictício','admin') RETURNING id")).rows[0];
 await db.query("INSERT INTO users(name,username,password_hash,role,role_id,is_active,approval_status) VALUES('Administrador fictício','fixture_admin','not-a-valid-login','admin',$1,true,'approved')",[role.id]);
 for(const [code,precision,fractional] of [['UN',0,false],['KG',2,true],['M',3,true]])await db.query('INSERT INTO measurement_units(code,name,symbol,commercial_precision,is_fractional) VALUES($1,$1,$1,$2,$3)',[code,precision,fractional]);
 await db.query(await fs.readFile('database/migrations/20261221_employee_insights_anonymous_pix.sql','utf8'));
 await db.query("INSERT INTO sale_ledger_start(singleton,started_at) VALUES(true,'2020-01-01')");
 await fs.writeFile('tmp/employee-pix/test-target.json',JSON.stringify({database:name,url:target.href}));console.log('Banco isolado preparado: '+name+' (somente esquema e fixtures fictícias).');
 }finally{await db.end()}
}finally{await admin.end()}
