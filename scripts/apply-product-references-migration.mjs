import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { pool } from '../backend/src/database/pool.js';

// Deliberately restricted to this release; never repair historical checksums.
const filename='20261229_product_references.sql';let client;
try {
  const manifest=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
  const age=Date.now()-Date.parse(manifest.created_at);
  if(!manifest.verified_toc||!Number.isFinite(age)||age<0||age>86400000)throw Error('Backup recente e verificado obrigatório.');
  const hash=createHash('sha256');for await(const chunk of createReadStream(manifest.file))hash.update(chunk);
  if(hash.digest('hex')!==manifest.sha256)throw Error('Hash do backup não confere.');
  const sql=await fs.readFile(new URL('../database/migrations/'+filename,import.meta.url),'utf8');
  const checksum=createHash('sha256').update(sql).digest('hex'),lf=sql.replace(/\r\n/g,'\n');
  const accepted=[checksum,...[lf,lf.replace(/\n/g,'\r\n')].map(value=>createHash('sha256').update(value).digest('hex'))];
  client=await pool.connect();await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('olimen_gestao_migrations'))");
  const applied=(await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1 FOR UPDATE',[filename])).rows[0];
  if(applied){if(!accepted.includes(applied.checksum))throw Error('Checksum divergente na migration de referências.');}
  else {
    await client.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
    await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[filename,checksum]);
  }
  await client.query('COMMIT');console.log('Migration de referências confirmada; nenhum produto marcado ou associado automaticamente.');
}catch(error){if(client)await client.query('ROLLBACK');throw error;}
finally{client?.release();await pool.end();}
