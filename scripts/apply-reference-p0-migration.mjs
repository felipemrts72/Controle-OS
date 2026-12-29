import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { pool } from '../backend/src/database/pool.js';

// Deliberately restricted to this release; never repair historical checksums.
const filename='20261229_commercial_reference_confirmation.sql';let client;
try {
  const manifest=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
  const age=Date.now()-Date.parse(manifest.created_at);
  if(!manifest.verified_toc||!Number.isFinite(age)||age<0||age>86400000)throw Error('Backup recente e verificado obrigatório.');
  const hash=createHash('sha256');for await(const chunk of createReadStream(manifest.file))hash.update(chunk);
  if(hash.digest('hex')!==manifest.sha256)throw Error('Hash do backup não confere.');
  const sql=await fs.readFile(new URL('../database/migrations/'+filename,import.meta.url),'utf8');
  const checksum=createHash('sha256').update(sql).digest('hex'),lf=sql.replace(/\r\n/g,'\n');
  const accepted=[checksum,...[lf,lf.replace(/\n/g,'\r\n')].map(value=>createHash('sha256').update(value).digest('hex'))];
  client=await pool.connect();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const fingerprints=async()=>{const result={};for(const table of ['products','commercial_products','product_reference_identities','product_reference_links','product_catalogs','measurement_units','product_components','product_tree_nodes'])result[table]=(await client.query(`SELECT count(*)::int rows,md5(COALESCE(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text),'')) checksum FROM ${table} t`)).rows[0];return result;};
  const before=await fingerprints();
  await client.query("SELECT pg_advisory_xact_lock(hashtext('olimen_gestao_migrations'))");
  const applied=(await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1 FOR UPDATE',[filename])).rows[0];
  if(applied){if(!accepted.includes(applied.checksum))throw Error('Checksum divergente na migration de referências.');}
  else {
    await client.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
    await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[filename,checksum]);
  }
  const after=await fingerprints();assert.deepEqual(after,before,'A migration deve preservar todos os registros anteriores');
  const confirmed=(await client.query('SELECT (SELECT count(*)::int FROM commercial_reference_configurations) configurations,(SELECT count(*)::int FROM commercial_reference_links) links')).rows[0];
  await client.query('COMMIT');const report={filename,checked_at:new Date().toISOString(),backup:{bytes:manifest.bytes,sha256:manifest.sha256,verified_toc:manifest.verified_toc},before,after,original_data_unchanged:true,confirmed};await fs.writeFile('reports/reference-p0/migration.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(error){if(client)await client.query('ROLLBACK');throw error;}
finally{client?.release();await pool.end();}
