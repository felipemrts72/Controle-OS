import { readFile } from 'node:fs/promises';
// Caller must own a rollback-only transaction. Never commits schema or fixture data.
export async function prepareUnitGovernance(client){
 await prepareSellerPayments(client);
 const precision=(await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='measurement_units' AND column_name='commercial_precision'")).rowCount;
 if(!precision){const sql=await readFile(new URL('../../database/migrations/20261214_measurement_unit_governance.sql',import.meta.url),'utf8');await client.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));}
 const commercial=(await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='commercial_products' AND column_name='measurement_unit_code'")).rowCount;
 if(!commercial){const sql=await readFile(new URL('../../database/migrations/20261215_commercial_product_unit.sql',import.meta.url),'utf8');await client.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));}
}

export async function prepareSellerPayments(client){
 const ready=(await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='finance_charges' AND column_name='pix_expires_at'")).rowCount;
 if(!ready){const sql=await readFile(new URL('../../database/migrations/20261217_seller_payments_pix_counter.sql',import.meta.url),'utf8');await client.query(sql.replace(/^\s*BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));}
}
