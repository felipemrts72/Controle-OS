import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {pool} from '../backend/src/database/pool.js';
const filename='20261217_seller_payments_pix_counter.sql';let client;
try{
 const manifest=JSON.parse(await fs.readFile(process.argv[2],'utf8'));if(!manifest.verified_toc||Date.now()-Date.parse(manifest.created_at)>86400000)throw Error('Backup recente e verificado obrigatório.');const hash=createHash('sha256');for await(const chunk of createReadStream(manifest.file))hash.update(chunk);if(hash.digest('hex')!==manifest.sha256)throw Error('Hash do backup divergente.');
 const sql=await fs.readFile(new URL('../database/migrations/'+filename,import.meta.url),'utf8'),lf=sql.replace(/\r\n/g,'\n'),checksum=createHash('sha256').update(sql).digest('hex'),checksums=[checksum,...[lf,lf.replace(/\n/g,'\r\n')].map(s=>createHash('sha256').update(s).digest('hex'))];
 client=await pool.connect();await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='5s'");await client.query("SELECT pg_advisory_xact_lock(hashtext('olimen_gestao_migrations'))");
 const before=(await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1 FOR UPDATE',[filename])).rows[0];if(before){if(!checksums.includes(before.checksum))throw Error('Checksum da migração nova diverge.');console.log('Migração já aplicada.')}else{await client.query(sql.replace(/^\s*BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[filename,checksum]);console.log('Aplicada somente: '+filename)}await client.query('COMMIT');
}catch(error){if(client)await client.query('ROLLBACK');throw error}finally{client?.release();await pool.end()}
