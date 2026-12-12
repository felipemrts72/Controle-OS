import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pool } from '../backend/src/database/pool.js';
const filename='20261211_pdv_logistics_product_weight.sql';
const sql=await readFile(new URL('../database/migrations/'+filename,import.meta.url),'utf8');
const checksum=createHash('sha256').update(sql).digest('hex');
const client=await pool.connect();
try{
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('olimen_gestao_migrations'))");
  const applied=(await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1 FOR UPDATE',[filename])).rows[0];
  if(applied){if(applied.checksum!==checksum)throw Error('Checksum da migração nova diverge.');console.log('Migração já aplicada.');}
  else{await client.query(sql);await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[filename,checksum]);console.log('Migração aditiva aplicada: '+filename)}
  await client.query('COMMIT');
}catch(error){await client.query('ROLLBACK');throw error}finally{client.release();await pool.end()}
