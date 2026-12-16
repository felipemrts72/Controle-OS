import { transaction,query } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { logAudit } from './auditService.js';

const identifier=s=>'"'+s.replaceAll('"','""')+'"';
export async function listSafeMerges(){return (await query(`SELECT l.id,l.primary_product_id,p.name primary_name,l.secondary_product_ids,l.created_at,l.recovered_at,u.name performed_by_name FROM product_merge_ledger l LEFT JOIN products p ON p.id=l.primary_product_id LEFT JOIN users u ON u.id=l.performed_by ORDER BY l.created_at DESC LIMIT 250`)).rows;}
export async function productReferenceMap(client,ids){
 const descriptors=(await client.query(`SELECT DISTINCT ns.nspname schema_name,cl.relname table_name,at.attname column_name
 FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=cl.relnamespace
 JOIN pg_attribute at ON at.attrelid=c.conrelid AND at.attnum=ANY(c.conkey)
 WHERE c.contype='f' AND c.confrelid='products'::regclass`)).rows;
 const refs=[];
 for(const d of descriptors){const rows=(await client.query(`SELECT ${identifier(d.column_name)} product_id,count(*)::int count FROM ${identifier(d.schema_name)}.${identifier(d.table_name)} WHERE ${identifier(d.column_name)}=ANY($1::uuid[]) GROUP BY 1`,[ids])).rows;refs.push({...d,rows});}
 const columns=(await client.query(`SELECT table_schema schema_name,table_name,column_name,data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name NOT IN ('audit_logs','product_merge_ledger','product_duplicate_reviews','commercial_product_link_reviews') AND ((data_type='uuid' AND column_name IN ('product_id','material_product_id','operational_product_id','component_product_id')) OR data_type IN ('json','jsonb'))`)).rows;
 for(const d of columns){
  if(refs.some(r=>r.schema_name===d.schema_name&&r.table_name===d.table_name&&r.column_name===d.column_name))continue;
  const col=identifier(d.column_name),table=identifier(d.schema_name)+'.'+identifier(d.table_name);
  const rows=(await client.query(d.data_type==='uuid'?`SELECT ${col} product_id,count(*)::int count FROM ${table} WHERE ${col}=ANY($1::uuid[]) GROUP BY 1`:`SELECT candidates.product_id,count(*)::int count FROM ${table} source CROSS JOIN unnest($1::uuid[]) candidates(product_id) WHERE strpos(source.${col}::text,candidates.product_id::text)>0 GROUP BY 1`,[ids])).rows;
  refs.push({...d,rows,reference_kind:d.data_type==='uuid'?'unconstrained':'snapshot'});
 }
 return refs;
}
export function mergeBlockers(products,refs,primaryId){
 const blockers=[];
 if(products.some(p=>!p.measurement_unit_code)||new Set(products.map(p=>p.measurement_unit_code)).size!==1)blockers.push('Unidades ausentes ou incompatíveis.');
 if(new Set(products.map(p=>p.type)).size!==1)blockers.push('Tipos de produto incompatíveis.');
 if(!products.find(p=>p.id===primaryId)?.is_active)blockers.push('O produto principal precisa estar ativo.');
 for(const ref of refs){const count=ref.rows.filter(r=>r.product_id!==primaryId).reduce((n,r)=>n+r.count,0);if(count)blockers.push(`${ref.table_name}.${ref.column_name}: ${count} referência(s) nos secundários. Este tipo de redirecionamento exige revisão específica e está bloqueado.`);}
 return blockers;
}
async function inspect(client,payload){
 if(!Array.isArray(payload.ids)||payload.ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)))throw httpError(400,'Selecione produtos válidos.');
 const ids=[...new Set(payload.ids||[])];
 if(ids.length<2||ids.length>10||!ids.includes(payload.primary_id))throw httpError(400,'Selecione o principal e de 1 a 9 secundários.');
 const products=(await client.query('SELECT *,updated_at::text record_version FROM products WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids])).rows;
 if(products.length!==ids.length)throw httpError(404,'Produto não encontrado.');
 const references=await productReferenceMap(client,ids);
 const blockers=mergeBlockers(products,references,payload.primary_id);
 const existing=(await client.query('SELECT id FROM product_merge_ledger WHERE recovered_at IS NULL AND secondary_product_ids && $1::uuid[]',[ids])).rowCount;
 if(existing)blockers.push('O grupo contém um produto secundário de mesclagem ainda não recuperada.');
 return {primary_id:payload.primary_id,products,references,blockers,can_execute:!blockers.length,redirected_references:[],preserved:'Todos os históricos, documentos, árvores e quantidades permanecem intactos. A execução suporta apenas secundários sem referências; registra o principal e desativa os secundários.'};
}
export const safeMergePreview=payload=>transaction(async client=>{const plan=await inspect(client,payload);return {...plan,products:plan.products.map(({operational_cost,...product})=>product)};});
export async function executeSafeMerge(payload,user,runTransaction=transaction){
 if(payload.confirm!==true)throw httpError(400,'Confirme explicitamente a mesclagem após revisar a prévia.');
 return runTransaction(async client=>{
  await client.query("SELECT pg_advisory_xact_lock(hashtext('product_organization'))");
  // Locks prevent a new foreign-key reference from appearing after the reference map.
  const plan=await inspect(client,payload);
  if(payload.expected_versions&&plan.products.some(p=>payload.expected_versions[p.id]!==p.record_version))throw httpError(409,'O grupo mudou depois da prévia; revise a mesclagem novamente.');
  if(!plan.can_execute)throw httpError(409,plan.blockers.join(' '));
  const secondary=plan.products.filter(p=>p.id!==plan.primary_id);
  const changed=(await client.query('UPDATE products SET is_active=FALSE,updated_at=NOW() WHERE id=ANY($1::uuid[]) RETURNING *,updated_at::text record_version',[secondary.map(p=>p.id)])).rows;
  const ledger=(await client.query(`INSERT INTO product_merge_ledger(primary_product_id,secondary_product_ids,before_state,after_state,performed_by) VALUES($1,$2,$3,$4,$5) RETURNING id`,[plan.primary_id,secondary.map(p=>p.id),JSON.stringify(secondary),JSON.stringify(changed),user.id])).rows[0];
  await logAudit(client,{entityType:'product',entityId:plan.primary_id,action:'controlled_merge',previousValue:{products:secondary},newValue:{merge_id:ledger.id,products:changed},userId:user.id});
  return ledger;
 });
}
export async function recoverSafeMerge(id,user,runTransaction=transaction){
 return runTransaction(async client=>{
  await client.query("SELECT pg_advisory_xact_lock(hashtext('product_organization'))");
  const ledger=(await client.query('SELECT * FROM product_merge_ledger WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!ledger||ledger.recovered_at)throw httpError(409,'Mesclagem inexistente ou já recuperada.');
  const current=(await client.query('SELECT *,updated_at::text record_version FROM products WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ledger.secondary_product_ids])).rows;
  if(current.length!==ledger.secondary_product_ids.length)throw httpError(409,'Produto secundário ausente; recuperação bloqueada.');
  for(const row of current){const saved=ledger.after_state.find(p=>p.id===row.id);if(!saved?.record_version||saved.record_version!==row.record_version)throw httpError(409,'Produto alterado após a mesclagem; recuperação automática bloqueada.');}
  for(const row of ledger.before_state)await client.query('UPDATE products SET is_active=$1,updated_at=NOW() WHERE id=$2',[row.is_active,row.id]);
  await client.query('UPDATE product_merge_ledger SET recovered_by=$1,recovered_at=NOW() WHERE id=$2',[user.id,id]);
  await logAudit(client,{entityType:'product',entityId:ledger.primary_product_id,action:'merge_recovered',newValue:{merge_id:id},userId:user.id});return {recovered:true};
 });
}
