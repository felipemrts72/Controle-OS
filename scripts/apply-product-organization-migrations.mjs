import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { pool } from '../backend/src/database/pool.js';

// Explicit release allowlist. Never repair or replay historical migrations.
const filenames = [
  '20261214_measurement_unit_governance.sql',
  '20261214_product_organization.sql',
  '20261215_commercial_link_reviews.sql',
  '20261215_commercial_product_unit.sql',
  '20261215_product_merge_ledger.sql',
  '20261215_product_organization_permissions.sql',
  '20261215_product_organization_reviews.sql',
  '20261215_sale_installment_method.sql',
];
let client;
try {
  const backup = JSON.parse(await fs.readFile(process.argv[2], 'utf8'));
  if (!backup.verified_toc || Date.now() - Date.parse(backup.created_at) > 86400000) throw Error('Backup verificado e recente obrigatório.');
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(backup.file)) digest.update(chunk);
  if (digest.digest('hex') !== backup.sha256) throw Error('Hash do backup não confere.');
  client = await pool.connect();
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('olimen_gestao_migrations'))");
  for (const filename of filenames) {
    const sql = await fs.readFile(new URL('../database/migrations/' + filename, import.meta.url), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const lf = sql.replace(/\r\n/g, '\n');
    const compatible = [checksum, ...[lf, lf.replace(/\n/g, '\r\n')].map(s => createHash('sha256').update(s).digest('hex'))];
    const applied = (await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1 FOR UPDATE', [filename])).rows[0];
    if (applied) {
      if (!compatible.includes(applied.checksum)) throw Error('Checksum novo divergente: ' + filename);
      console.log('Já aplicada: ' + filename);
      continue;
    }
    // SQL files have their own outer transaction; preserve one atomic release transaction.
    const body = sql.replace(/^\s*BEGIN\s*;/im, '').replace(/COMMIT\s*;\s*$/i, '');
    await client.query(body);
    await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)', [filename, checksum]);
    console.log('Preparada: ' + filename);
  }
  await client.query('COMMIT');
  console.log('Oito migrações da entrega confirmadas; histórico anterior preservado.');
} catch (error) {
  if (client) await client.query('ROLLBACK');
  throw error;
} finally {
  client?.release();
  await pool.end();
}
