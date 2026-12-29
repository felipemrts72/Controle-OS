import 'dotenv/config';
import fs from 'node:fs/promises';
import {pool} from '../backend/src/database/pool.js';
try{
 await pool.query('BEGIN READ ONLY');
 const products=(await pool.query(`SELECT cp.id,cp.commercial_number,cp.name,cp.operational_product_id,p.name operational_name,p.internal_code,p.is_active operational_active,cp.is_active
 FROM commercial_products cp LEFT JOIN products p ON p.id=cp.operational_product_id WHERE cp.commercial_number IN (80,58,154,104,70,79,81) OR cp.operational_product_id IN (SELECT operational_product_id FROM commercial_products WHERE commercial_number IN (80,58)) ORDER BY cp.commercial_number`)).rows;
 const refs=(await pool.query(`SELECT i.*,p.name operational_name,cp.name commercial_name FROM product_reference_identities i LEFT JOIN products p ON p.id=i.operational_product_id LEFT JOIN commercial_products cp ON cp.id=i.commercial_product_id WHERE i.is_reference`)).rows;
 const identities=products.flatMap(p=>[p.id,p.operational_product_id]).filter(Boolean);
 const links=(await pool.query(`SELECT l.*,cp.commercial_number,cp.name commercial_name,p.name operational_name FROM product_reference_links l LEFT JOIN commercial_products cp ON cp.id=l.product_identity_id LEFT JOIN products p ON p.id=l.product_identity_id WHERE l.product_identity_id=ANY($1::uuid[]) ORDER BY l.product_identity_id,l.reference_id`,[identities])).rows;
 const audit=(await pool.query(`SELECT id,created_at,entity_type,entity_id,action,previous_value,new_value FROM audit_logs WHERE (entity_type='product_reference' AND entity_id=ANY($1::uuid[])) OR (entity_type='commercial_product' AND entity_id=ANY($2::uuid[])) ORDER BY created_at`,[identities,products.map(p=>p.id)])).rows;
 const allReferenceAudits=(await pool.query(`SELECT a.id,a.created_at,a.entity_id,a.new_value,
 (SELECT jsonb_agg(jsonb_build_object('id',c.entity_id,'new',c.new_value)) FROM audit_logs c WHERE c.entity_type='commercial_product' AND c.user_id=a.user_id AND c.created_at=a.created_at) commercial_saves
 FROM audit_logs a WHERE a.entity_type='product_reference' ORDER BY a.created_at`)).rows;
 const report={checked_at:new Date().toISOString(),read_only:true,products,refs,links,historical_updates:audit.filter(row=>row.entity_type==='commercial_product'&&products.some(p=>['80','58'].includes(String(p.commercial_number))&&p.id===row.entity_id)).map(row=>({id:row.id,created_at:row.created_at,entity_id:row.entity_id,action:row.action,previous_operational_product_id:row.previous_value?.operational_product_id,operational_product_id:row.new_value?.operational_product_id})),confirmed_saves:allReferenceAudits.filter(row=>row.commercial_saves).map(row=>({id:row.id,created_at:row.created_at,identity_id:row.entity_id,...row.new_value,commercial_saves:row.commercial_saves}))};
 await fs.mkdir('reports/reference-p0',{recursive:true});await fs.writeFile('reports/reference-p0/diagnosis.json',JSON.stringify(report,null,2));console.log(JSON.stringify({read_only:true,products,reference_ids:refs.map(row=>row.id),confirmation_events:report.confirmed_saves.length}));
}finally{await pool.query('ROLLBACK');await pool.end()}
