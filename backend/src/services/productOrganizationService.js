import { query, transaction } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { logAudit } from './auditService.js';
import { normalizeMeasurementUnitCode } from './measurementUnitService.js';
import { duplicateGroups } from '../../../shared/productDuplicates.js';
import { productReferenceMap } from './productMergeService.js';
import { assertProductChangeSafety } from './productSafetyService.js';
import { createHash } from 'node:crypto';
import baseline from './productDuplicateBaseline.json' with {type:'json'};

export async function organizationContext(){
 const commercial=(await query(`SELECT c.id,c.name,c.commercial_code,c.is_active,c.operational_product_id,p.name operational_name,p.internal_code,CASE WHEN c.operational_product_id IS NULL THEN c.measurement_unit_code ELSE p.measurement_unit_code END measurement_unit_code,c.measurement_unit_code commercial_unit_code,p.measurement_unit_code operational_unit_code,(c.measurement_unit_code IS NOT NULL AND p.measurement_unit_code IS NOT NULL AND c.measurement_unit_code<>p.measurement_unit_code) unit_conflict,p.is_active operational_active,r.decision,r.notes FROM commercial_products c LEFT JOIN products p ON p.id=c.operational_product_id LEFT JOIN commercial_product_link_reviews r ON r.commercial_product_id=c.id ORDER BY c.name`)).rows;
 const history=(await query(`SELECT a.id,a.entity_id,a.action,a.previous_value,a.new_value,a.created_at,u.name user_name FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity_type='product' AND a.action IN ('organization_update','duplicate_review','controlled_merge','merge_recovered','commercial_link_review') ORDER BY a.created_at DESC LIMIT 250`)).rows;
 const redact=value=>Array.isArray(value)?value.map(redact):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='operational_cost').map(([key,v])=>[key,redact(v)])):value;
 return {commercial,history:history.map(row=>({...row,previous_value:redact(row.previous_value),new_value:redact(row.new_value)}))};
}
export async function reviewCommercialLink(id,payload,user){
 if(!['reviewed','no_operational_required','deferred'].includes(payload.decision))throw httpError(400,'Decisão inválida.');
 return transaction(async client=>{
 const before=(await client.query('SELECT * FROM commercial_products WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!before)throw httpError(404,'Produto comercial não encontrado.');
 let target=before.operational_product_id;
 if(Object.hasOwn(payload,'operational_product_id')){
 target=payload.operational_product_id;
 if(!target)throw httpError(400,'A alteração de vínculo precisa indicar um produto operacional.');
 const product=(await client.query('SELECT id,is_active,measurement_unit_code FROM products WHERE id=$1 FOR SHARE',[target])).rows[0];
 if(!product?.is_active||!product.measurement_unit_code)throw httpError(409,'Selecione um produto operacional ativo com unidade regularizada.');
 if(!before.operational_product_id&&before.measurement_unit_code&&before.measurement_unit_code!==product.measurement_unit_code)throw httpError(409,'A unidade comercial é diferente da operacional. Defina uma regra explícita de conversão antes de vincular.');
 if(before.operational_product_id&&before.operational_product_id!==target){
 const old=(await client.query('SELECT measurement_unit_code FROM products WHERE id=$1',[before.operational_product_id])).rows[0];
 if(old?.measurement_unit_code&&old.measurement_unit_code!==product.measurement_unit_code)throw httpError(409,'Unidades operacionais incompatíveis; revisão de conversão necessária.');
 const active=(await client.query(`SELECT 1 FROM commercial_sale_items i JOIN commercial_sales s ON s.id=i.commercial_sale_id JOIN internal_orders o ON o.commercial_sale_id=s.id WHERE i.commercial_product_id=$1 AND o.status NOT IN ('shipped','deleted') LIMIT 1`,[id])).rowCount;
 if(active)throw httpError(409,'Há produção ativa relacionada; alteração de vínculo bloqueada.');
 }
 const catalogs=(await client.query('SELECT id,product_id FROM product_catalogs WHERE commercial_product_id=$1 FOR UPDATE',[id])).rows;
 if(catalogs.some(c=>c.product_id&&c.product_id!==target)){
  const used=(await client.query('SELECT 1 FROM commercial_quote_items WHERE product_catalog_id=ANY($1::uuid[]) LIMIT 1',[catalogs.map(c=>c.id)])).rowCount;
  if(used)throw httpError(409,'O catálogo técnico já foi utilizado com outro produto operacional. Preserve o histórico e revise a ficha técnica antes de mudar o vínculo.');
 }
 await client.query('UPDATE product_catalogs SET product_id=$1,updated_by=$2,updated_at=NOW() WHERE commercial_product_id=$3',[target,user.id,id]);
 await client.query('UPDATE commercial_products SET operational_product_id=$1,updated_by=$2,updated_at=NOW() WHERE id=$3',[target,user.id,id]);
 }
 if(payload.decision==='no_operational_required'&&target)throw httpError(409,'O produto já possui vínculo; mantenha-o ou revise-o individualmente.');
 const after=(await client.query(`INSERT INTO commercial_product_link_reviews(commercial_product_id,decision,notes,reviewed_by) VALUES($1,$2,$3,$4) ON CONFLICT(commercial_product_id) DO UPDATE SET decision=EXCLUDED.decision,notes=EXCLUDED.notes,reviewed_by=EXCLUDED.reviewed_by,updated_at=NOW() RETURNING *`,[id,payload.decision,String(payload.notes||'').slice(0,4000),user.id])).rows[0];
 await logAudit(client,{entityType:'product',entityId:target||id,action:'commercial_link_review',previousValue:{commercial_product_id:id,operational_product_id:before.operational_product_id},newValue:{...after,operational_product_id:target},userId:user.id});return after;
 });
}

export async function organizationDuplicates(){
 const products=await organizationProducts(),productMap=new Map(products.map(p=>[p.id,p]));
 const groups=duplicateGroups(products),groupMap=new Map(groups.map(g=>[g.key,g]));
 for(const ids of baseline.pairs){
  if(!ids.every(id=>productMap.has(id)))continue;
  const key=[...ids].sort().join(':'),existing=groupMap.get(key)||groups.find(g=>ids.every(id=>g.ids.includes(id)));
  if(existing){existing.baseline_source=baseline.source;continue;}
  const group={key,ids,category:'similar',reason:'Sugestão do diagnóstico de 11/12/2026; conferir informações atuais, especificações e aplicação.',products:ids.map(id=>productMap.get(id)),baseline_source:baseline.source};
  groups.push(group);groupMap.set(key,group);
 }
 const reviews=new Map((await query('SELECT * FROM product_duplicate_reviews')).rows.map(r=>[r.group_key,r]));
 for(const review of reviews.values())if(!groupMap.has(review.group_key)&&review.product_ids.every(id=>productMap.has(id)))groups.push({key:review.group_key,ids:review.product_ids,products:review.product_ids.map(id=>productMap.get(id)),category:'reviewed',historical_review:true,reason:'Grupo anteriormente revisado; decisão administrativa preservada.'});
 return groups.map(g=>{const fingerprint=createHash('sha256').update(JSON.stringify(g.products.map(p=>[p.id,p.updated_at]).sort())).digest('hex');const previous=reviews.get(g.key);return {...g,fingerprint,review:g.historical_review||previous?.fingerprint===fingerprint?previous:null,previous_review:previous||null};});
}
export async function reviewDuplicate(payload,user){
 const groups=await organizationDuplicates(),group=groups.find(g=>g.key===payload.key);
 if(!group||!['distinct','confirmed','deferred'].includes(payload.decision)||payload.candidate_id&&!group.ids.includes(payload.candidate_id))throw httpError(400,'Revisão inválida.');
 return transaction(async client=>{
 const before=(await client.query('SELECT * FROM product_duplicate_reviews WHERE group_key=$1 FOR UPDATE',[group.key])).rows[0];
 const after=(await client.query(`INSERT INTO product_duplicate_reviews(group_key,product_ids,decision,candidate_id,notes,reviewed_by,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(group_key) DO UPDATE SET decision=EXCLUDED.decision,candidate_id=EXCLUDED.candidate_id,notes=EXCLUDED.notes,reviewed_by=EXCLUDED.reviewed_by,fingerprint=EXCLUDED.fingerprint,updated_at=NOW() RETURNING *`,[group.key,group.ids,payload.decision,payload.candidate_id||null,String(payload.notes||'').slice(0,4000),user.id,group.fingerprint])).rows[0];
 await logAudit(client,{entityType:'product',entityId:group.ids[0],action:'duplicate_review',previousValue:before||null,newValue:after,userId:user.id});return after;
 });
}
export async function organizationProducts() {
  const products=(await query(`SELECT p.id,p.name,p.internal_code,p.measurement_unit_code,p.type,p.unit_weight_kg,p.sector_id,p.is_active,p.review_status,p.updated_at,
    EXISTS(SELECT 1 FROM product_images image WHERE image.product_id=p.id) has_photo,
    (SELECT json_agg(json_build_object('id',c.id,'name',c.name,'code',c.commercial_code)) FROM commercial_products c WHERE c.operational_product_id=p.id) commercial_links,
    (SELECT count(*)::int FROM sold_items s WHERE s.product_id=p.id) production_uses,
    (SELECT count(*)::int FROM product_components c WHERE c.product_id=p.id OR c.material_product_id=p.id) tree_uses,
    (SELECT count(*)::int FROM commercial_sale_items s WHERE s.operational_product_id=p.id) sale_uses,
    (SELECT count(*)::int FROM commercial_quote_items q WHERE q.product_id=p.id) quote_uses
    FROM products p ORDER BY p.name,p.id`)).rows;
  const refs=await productReferenceMap({query},products.map(p=>p.id));
  const counts=new Map();
  for(const ref of refs.filter(r=>!['product_duplicate_reviews','product_merge_ledger'].includes(r.table_name)))for(const row of ref.rows)counts.set(row.product_id,(counts.get(row.product_id)||0)+row.count);
  return products.map(p=>({...p,known_reference_count:counts.get(p.id)||0}));
}

export async function organizationUpdate(payload,user,preview=false) {
  if(!Array.isArray(payload.ids)||payload.ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)))throw httpError(400,'Selecione produtos válidos.');
  const ids=[...new Set(payload.ids||[])];
  if(!ids.length||ids.length>250)throw httpError(400,'Selecione de 1 a 250 produtos.');
  const allowed=['name','internal_code','measurement_unit_code','type','unit_weight_kg','sector_id','is_active','review_status'];
  const patch=Object.fromEntries(Object.entries(payload.changes||{}).filter(([key])=>allowed.includes(key)));
  if(!Object.keys(patch).length)throw httpError(400,'Selecione os campos que serão alterados.');
  if(ids.length>1&&('internal_code' in patch||'name' in patch))throw httpError(400,'Nome e código exigem edição individual.');
  return transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock(hashtext('product_organization'))");
    const rows=(await client.query('SELECT *,updated_at::text record_version FROM products WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids])).rows;
    if(rows.length!==ids.length)throw httpError(404,'Produto não encontrado.');
    if(payload.expected_versions)for(const row of rows){if(payload.expected_versions[row.id]!==row.record_version)throw httpError(409,'Um produto foi alterado depois da prévia. Revise novamente antes de aplicar.');}
    if('measurement_unit_code' in patch)patch.measurement_unit_code=await normalizeMeasurementUnitCode(patch.measurement_unit_code,client);
    if('name' in patch){patch.name=String(patch.name).trim();if(!patch.name)throw httpError(400,'Informe o nome.');}
    if('internal_code' in patch){patch.internal_code=String(patch.internal_code||'').trim()||null;if(patch.internal_code&&(await client.query('SELECT 1 FROM products WHERE lower(internal_code)=lower($1) AND id<>$2',[patch.internal_code,ids[0]])).rowCount)throw httpError(409,'Código interno já utilizado.');}
    if('unit_weight_kg' in patch){patch.unit_weight_kg=patch.unit_weight_kg===''?null:patch.unit_weight_kg;if(patch.unit_weight_kg!==null&&!/^\d{1,9}(\.\d{1,3})?$/.test(String(patch.unit_weight_kg)))throw httpError(400,'Peso inválido.');}
    if('review_status' in patch&&!['approved','pending_review'].includes(patch.review_status))throw httpError(400,'Revisão inválida.');
    if('is_active' in patch&&typeof patch.is_active!=='boolean')throw httpError(400,'Situação inválida.');
    if('type' in patch&&!(await client.query('SELECT 1 FROM product_types WHERE code=$1 AND is_active=TRUE',[patch.type])).rowCount)throw httpError(400,'Tipo inválido.');
    if('sector_id' in patch&&!(await client.query('SELECT 1 FROM sectors WHERE id=$1 AND is_active=TRUE',[patch.sector_id])).rowCount)throw httpError(400,'Setor inválido.');
    for(const row of rows){
      const next={...row,...patch};
      await assertProductChangeSafety(client,row,next);
      if(patch.review_status==='approved'&&(!next.sector_id||next.operational_cost==null))throw httpError(409,`Complete o setor e o custo operacional de ${row.name} antes de aprovar a revisão.`);
      if(!next.measurement_unit_code)throw httpError(409,`Regularize a unidade de ${row.name}.`);
      if((patch.is_active===false||('measurement_unit_code' in patch&&patch.measurement_unit_code!==row.measurement_unit_code)||('type' in patch&&patch.type!==row.type))&&
        (await client.query(`SELECT 1 FROM sold_items s JOIN internal_orders o ON o.id=s.internal_order_id WHERE s.product_id=$1 AND o.status NOT IN ('shipped','deleted') LIMIT 1`,[row.id])).rowCount)throw httpError(409,`${row.name}: existe ordem de produção ativa; alteração bloqueada.`);
      if('measurement_unit_code' in patch&&row.measurement_unit_code&&row.measurement_unit_code!==patch.measurement_unit_code&&
        (await client.query('SELECT 1 FROM product_components WHERE product_id=$1 OR material_product_id=$1 LIMIT 1',[row.id])).rowCount)throw httpError(409,`${row.name}: alteração de unidade exige revisão da árvore.`);
      if(patch.type==='resale'&&(await client.query('SELECT 1 FROM product_manufacturing_steps WHERE product_id=$1 LIMIT 1',[row.id])).rowCount)throw httpError(409,'Produto com roteiro de fabricação não pode ser alterado para revenda.');
    }
    if(preview)return {items:rows.map(r=>({id:r.id,name:r.name,updated_at:r.updated_at,record_version:r.record_version,before:Object.fromEntries(Object.keys(patch).map(k=>[k,r[k]])),after:patch})),changes:patch};
    const keys=Object.keys(patch);
    for(const row of rows){const saved=(await client.query(`UPDATE products SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')},updated_at=NOW() WHERE id=$${keys.length+1} RETURNING *`,[...Object.values(patch),row.id])).rows[0];await logAudit(client,{entityType:'product',entityId:row.id,action:'organization_update',previousValue:row,newValue:saved,userId:user.id});}
    return {updated:rows.length};
  });
}
