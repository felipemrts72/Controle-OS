import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pool } from '../backend/src/database/pool.js';
import { executeSafeMerge,recoverSafeMerge } from '../backend/src/services/productMergeService.js';
const client=await pool.connect();
try{
 await client.query('BEGIN');
 const schema='test_merge_'+randomUUID().replaceAll('-','');
 await client.query(`CREATE SCHEMA "${schema}"`);
 await client.query(`SET LOCAL search_path TO "${schema}"`);
 await client.query(`CREATE TABLE products(id UUID PRIMARY KEY,name TEXT,type TEXT,measurement_unit_code TEXT,is_active BOOLEAN,updated_at TIMESTAMPTZ DEFAULT NOW());
 CREATE TABLE product_merge_ledger(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),primary_product_id UUID,secondary_product_ids UUID[],before_state JSONB,after_state JSONB,performed_by UUID,recovered_by UUID,recovered_at TIMESTAMPTZ);
 CREATE TABLE audit_logs(entity_type TEXT,entity_id UUID,action TEXT,previous_value JSONB,new_value JSONB,user_id UUID);
 CREATE TABLE history(product_id UUID REFERENCES products(id),quantity NUMERIC);`);
 const ids=[randomUUID(),randomUUID()],user={id:randomUUID()};
 for(const id of ids)await client.query("INSERT INTO products(id,name,type,measurement_unit_code,is_active) VALUES($1,'Produto isolado','manufactured','UN',TRUE)",[id]);
 const payload={ids,primary_id:ids[0],confirm:true},run=fn=>fn(client);
 const merged=await executeSafeMerge(payload,user,run);
 assert.equal((await client.query('SELECT is_active FROM products WHERE id=$1',[ids[1]])).rows[0].is_active,false);
 await recoverSafeMerge(merged.id,user,run);
 assert.equal((await client.query('SELECT is_active FROM products WHERE id=$1',[ids[1]])).rows[0].is_active,true);
 await client.query('INSERT INTO history VALUES($1,3.141592)',[ids[1]]);
 await assert.rejects(()=>executeSafeMerge(payload,user,run),/history/);
 assert.equal(String((await client.query('SELECT quantity FROM history')).rows[0].quantity),'3.141592');
 await client.query('DELETE FROM history');
 await client.query("UPDATE products SET measurement_unit_code='KG' WHERE id=$1",[ids[1]]);
 await assert.rejects(()=>executeSafeMerge(payload,user,run),/incompatíveis/);
 console.log('PASS: mesclagem, recuperação, bloqueio de histórico e unidades incompatíveis em esquema isolado; rollback integral.');
}finally{await client.query('ROLLBACK');client.release();await pool.end()}
