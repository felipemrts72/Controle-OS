import { pool } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { normalizeCommercialQuantity } from '../../../shared/commercialQuantity.js';
import { logAudit } from './auditService.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const referenceTypes = ['variant','spare_part','accessory','component'];
export const normalizeReferenceSearch = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');

async function subject(db, kind, id) {
  if (!uuid.test(String(id))) throw httpError(400,'Produto inválido.');
  const sql = kind === 'commercial'
    ? `SELECT COALESCE(cp.operational_product_id,cp.id) id,cp.operational_product_id,
       CASE WHEN cp.operational_product_id IS NULL THEN cp.id END commercial_product_id,
       COALESCE(cp.measurement_unit_code,p.measurement_unit_code) unit
       FROM commercial_products cp LEFT JOIN products p ON p.id=cp.operational_product_id WHERE cp.id=$1`
    : `SELECT id,id operational_product_id,NULL::uuid commercial_product_id,measurement_unit_code unit FROM products WHERE id=$1`;
  const row=(await db.query(sql,[id])).rows[0];
  if (!row) throw httpError(404,'Produto não encontrado.');
  return row;
}

export async function referenceState(db,kind,id) {
  const item=await subject(db,kind,id);
  const identity=(await db.query('SELECT is_reference,revision FROM product_reference_identities WHERE id=$1',[item.id])).rows[0];
  if(kind==='commercial'){
    const config=(await db.query('SELECT is_reference,revision FROM commercial_reference_configurations WHERE commercial_product_id=$1',[id])).rows[0];
    const links=(await db.query(`SELECT l.*,COALESCE(p.name,cp.name) reference_name FROM commercial_reference_links l
      JOIN product_reference_identities i ON i.id=l.reference_id
      LEFT JOIN products p ON p.id=i.operational_product_id LEFT JOIN commercial_products cp ON cp.id=i.commercial_product_id
      WHERE l.commercial_product_id=$1 ORDER BY COALESCE(p.name,cp.name),l.reference_id`,[id])).rows;
    return {reference_revision:config?id+':'+config.revision:0,is_reference:config?.is_reference||false,
      reference_links:links.map(link=>({...link,default_quantity:String(link.default_quantity).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')}))};
  }
  const links=(await db.query(`SELECT l.*,COALESCE(p.name,cp.name) reference_name FROM product_reference_links l
    JOIN product_reference_identities i ON i.id=l.reference_id
    LEFT JOIN products p ON p.id=i.operational_product_id LEFT JOIN commercial_products cp ON cp.id=i.commercial_product_id
    WHERE l.product_identity_id=$1 ORDER BY COALESCE(p.name,cp.name),l.reference_id`,[item.id])).rows;
  return {reference_revision:identity ? item.id+':'+identity.revision : 0,is_reference:identity?.is_reference || false,reference_links:links.map(link=>({...link,default_quantity:String(link.default_quantity).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')}))};
}

// A commercial/operational link is explicit. Adopt its classification only when
// the other side has no configuration; conflicting classifications require review.
export async function reconcileReferenceIdentity(db,commercialId,previousOperationalId,nextOperationalId) {
  if (!nextOperationalId || previousOperationalId===nextOperationalId) return;
  await db.query("SELECT pg_advisory_xact_lock(hashtext('product_reference_classification'))");
  const oldId=previousOperationalId || commercialId;
  const configured=async id => (await db.query(`SELECT i.id FROM product_reference_identities i WHERE i.id=$1 AND
    (i.is_reference OR EXISTS(SELECT 1 FROM product_reference_links l WHERE l.product_identity_id=i.id OR l.reference_id=i.id)
     OR EXISTS(SELECT 1 FROM commercial_reference_configurations c WHERE c.reference_identity_id=i.id AND
       (c.is_reference OR EXISTS(SELECT 1 FROM commercial_reference_links l WHERE l.commercial_product_id=c.commercial_product_id))))`,[id])).rows.length>0;
  if (!await configured(oldId)) {await validateReferenceQuantities(db,'operational',nextOperationalId);return;}
  if (previousOperationalId || await configured(nextOperationalId)) throw httpError(409,'Os produtos possuem referências configuradas. Revise os relacionamentos antes de alterar o vínculo operacional.');
  await db.query('DELETE FROM product_reference_identities WHERE id=$1',[nextOperationalId]);
  await db.query(`UPDATE product_reference_identities SET id=$2,operational_product_id=$2,commercial_product_id=NULL WHERE id=$1`,[oldId,nextOperationalId]);
  await validateReferenceQuantities(db,'operational',nextOperationalId);
  return {oldId,newId:nextOperationalId};
}

export async function saveReferenceState(db,kind,id,payload,user) {
  if (payload.is_reference===undefined && payload.reference_links===undefined) {await validateReferenceQuantities(db,kind,id);return;}
  await db.query("SELECT pg_advisory_xact_lock(hashtext('product_reference_classification'))");
  const item=await subject(db,kind,id);
  const before=await referenceState(db,kind,id);
  if (payload.is_reference!==undefined && typeof payload.is_reference!=='boolean') throw httpError(400,'Opção de referência inválida.');
  if (String(payload.reference_revision??0)!==String(before.reference_revision)) throw httpError(409,'As referências foram alteradas. Recarregue a ficha ou carregue as referências do produto operacional antes de salvar.');
  const enabled=payload.is_reference ?? before.is_reference;
  if (!enabled && before.is_reference && (await db.query('SELECT 1 FROM product_reference_links WHERE reference_id=$1 UNION ALL SELECT 1 FROM commercial_reference_links WHERE reference_id=$1 LIMIT 1',[item.id])).rows.length) throw httpError(409,'Este produto possui vínculos associados. Remova os vínculos antes de desmarcar a referência.');
  const links=payload.reference_links ?? before.reference_links;
  if (!Array.isArray(links) || links.length>200) throw httpError(400,'Lista de referências inválida (máximo 200).');
  const unit=(await db.query('SELECT code,is_fractional,commercial_precision FROM measurement_units WHERE code=$1',[item.unit])).rows[0];
  if (links.length && !unit) throw httpError(400,'Defina uma unidade de medida válida para vincular referências.');
  const units=kind==='commercial'?[unit]:await sharedUnits(db,item);
  const seen=new Set(); const normalized=[];
  for (const raw of links) {
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw httpError(400,'Vínculo de referência inválido.');
    const link={...raw,reference_id:String(raw.reference_id||'').toLowerCase()};
    if (!uuid.test(String(link.reference_id)) || seen.has(link.reference_id) || link.reference_id===item.id) throw httpError(400,'Referência inválida, duplicada ou igual ao próprio produto.');
    seen.add(link.reference_id);
    if (!referenceTypes.includes(link.relationship_type)) throw httpError(400,'Tipo de relacionamento inválido.');
    if (!(await db.query('SELECT id FROM product_reference_identities WHERE id=$1 AND is_reference=TRUE',[link.reference_id])).rows.length) throw httpError(400,'Selecione somente produtos definidos como referência.');
    let quantity; try {quantity=normalizeCommercialQuantity(link.default_quantity ?? 1,unit);for(const shared of units)normalizeCommercialQuantity(quantity,shared);} catch(error) {throw httpError(400,error.message);}
    if (Number(quantity)>=1e14) throw httpError(400,'Quantidade padrão excede o limite.');
    const notes=String(link.notes || '').trim(); if(notes.length>2000) throw httpError(400,'Observação excede 2000 caracteres.');
    normalized.push({...link,default_quantity:quantity,notes});
  }
  let sharedEnabled=enabled;
  if(kind==='commercial'&&!enabled){
    const existing=(await db.query('SELECT is_reference FROM product_reference_identities WHERE id=$1',[item.id])).rows[0];
    sharedEnabled=(!before.is_reference&&existing?.is_reference)||(await db.query('SELECT 1 FROM commercial_reference_configurations WHERE reference_identity_id=$1 AND commercial_product_id<>$2 AND is_reference LIMIT 1',[item.id,id])).rows.length>0;
  }
  await db.query(`INSERT INTO product_reference_identities(id,operational_product_id,commercial_product_id,is_reference,revision)
    VALUES($1,$2,$3,$4,1) ON CONFLICT(id) DO UPDATE SET is_reference=EXCLUDED.is_reference,revision=product_reference_identities.revision+1`,[item.id,item.operational_product_id,item.commercial_product_id,sharedEnabled]);
  if(kind==='commercial'){
    await db.query(`INSERT INTO commercial_reference_configurations(commercial_product_id,reference_identity_id,is_reference,confirmed_by)
      VALUES($1,$2,$3,$4) ON CONFLICT(commercial_product_id) DO UPDATE SET reference_identity_id=EXCLUDED.reference_identity_id,
      is_reference=EXCLUDED.is_reference,revision=commercial_reference_configurations.revision+1,confirmed_at=now(),confirmed_by=EXCLUDED.confirmed_by,source_audit_id=NULL`,[id,item.id,enabled,user?.id||null]);
    await db.query('DELETE FROM commercial_reference_links WHERE commercial_product_id=$1',[id]);
    for(const link of normalized)await db.query(`INSERT INTO commercial_reference_links(commercial_product_id,reference_id,relationship_type,default_quantity,notes) VALUES($1,$2,$3,$4,$5)`,[id,link.reference_id,link.relationship_type,link.default_quantity,link.notes||null]);
    await logAudit(db,{entityType:'product_reference',entityId:item.id,action:'update',previousValue:before,newValue:{scope:'commercial',commercial_product_id:id,is_reference:enabled,reference_links:normalized},userId:user?.id});
    return;
  }
  await db.query('DELETE FROM product_reference_links WHERE product_identity_id=$1',[item.id]);
  for(const link of normalized) await db.query(`INSERT INTO product_reference_links(product_identity_id,reference_id,relationship_type,default_quantity,notes) VALUES($1,$2,$3,$4,$5)`,[item.id,link.reference_id,link.relationship_type,link.default_quantity,link.notes||null]);
  await logAudit(db,{entityType:'product_reference',entityId:item.id,action:'update',previousValue:before,newValue:{is_reference:enabled,reference_links:normalized},userId:user?.id});
}

async function sharedUnits(db,item) {
  return (await db.query(`SELECT code,is_fractional,commercial_precision FROM measurement_units WHERE code=$1
    OR code IN (SELECT measurement_unit_code FROM commercial_products WHERE operational_product_id=$2)
    OR code IN (SELECT measurement_unit_code FROM products WHERE id=$2)`,[item.unit,item.operational_product_id])).rows;
}

export async function validateReferenceQuantities(db,kind,id) {
  const item=await subject(db,kind,id);
  const links=(await referenceState(db,kind,id)).reference_links;
  const units=kind==='commercial'?(await db.query('SELECT code,is_fractional,commercial_precision FROM measurement_units WHERE code=$1',[item.unit])).rows:await sharedUnits(db,item);
  for(const link of links)for(const unit of units){try{normalizeCommercialQuantity(link.default_quantity,unit);}catch(error){throw httpError(409,'A unidade é incompatível com as quantidades dos vínculos de referência. '+error.message);}}
}

export async function listReferenceOptions(search='',db=pool) {
  const q=normalizeReferenceSearch(search).slice(0,160);
  return (await db.query(`SELECT i.id,COALESCE(p.name,cp.name) name,p.internal_code,cp.commercial_code,cp.commercial_number
    FROM product_reference_identities i LEFT JOIN products p ON p.id=i.operational_product_id
    LEFT JOIN LATERAL (SELECT c.* FROM commercial_products c WHERE c.id=i.commercial_product_id OR c.operational_product_id=i.operational_product_id ORDER BY c.is_active DESC,c.commercial_number LIMIT 1) cp ON TRUE
    WHERE i.is_reference AND (p.is_active=TRUE OR cp.is_active=TRUE) AND ($1='' OR regexp_replace(lower(translate(concat_ws(' ',p.name,cp.name,p.internal_code,cp.commercial_code,cp.commercial_number::text),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')),'[^a-z0-9]','','g') LIKE '%'||$1||'%')
    ORDER BY COALESCE(p.name,cp.name),i.id LIMIT 50`,[q])).rows;
}

export function catalogReferenceCondition(value, own) {
  if(own===undefined){
    if(value==='none')return `NOT EXISTS(SELECT 1 FROM commercial_reference_links cl WHERE cl.commercial_product_id=cp.id) AND NOT EXISTS(SELECT 1 FROM commercial_reference_configurations cc WHERE cc.commercial_product_id=cp.id AND cc.is_reference)`;
    if(!uuid.test(String(value)))throw httpError(400,'Filtro de referência inválido.');
    return `EXISTS(SELECT 1 FROM product_reference_identities ri WHERE ri.id='${value}'::uuid AND ri.is_reference AND
      (EXISTS(SELECT 1 FROM products reference_product WHERE reference_product.id=ri.operational_product_id AND reference_product.is_active)
       OR EXISTS(SELECT 1 FROM commercial_products reference_commercial WHERE (reference_commercial.id=ri.commercial_product_id OR reference_commercial.operational_product_id=ri.operational_product_id) AND reference_commercial.is_active)) AND
      (EXISTS(SELECT 1 FROM commercial_reference_configurations cc WHERE cc.commercial_product_id=cp.id AND cc.is_reference AND cc.reference_identity_id=ri.id)
       OR EXISTS(SELECT 1 FROM commercial_reference_links cl WHERE cl.commercial_product_id=cp.id AND cl.reference_id=ri.id)))`;
  }
  if(value==='none') return `NOT EXISTS(SELECT 1 FROM product_reference_links rl WHERE rl.product_identity_id=${own}) AND NOT EXISTS(SELECT 1 FROM product_reference_identities ri WHERE ri.id=${own} AND ri.is_reference)`;
  if(!uuid.test(String(value))) throw httpError(400,'Filtro de referência inválido.');
  // UUID validated above; leave pagination parameter positions unchanged.
  return `EXISTS(SELECT 1 FROM product_reference_identities ri WHERE ri.id='${value}'::uuid AND ri.is_reference AND (ri.id=${own} OR EXISTS(SELECT 1 FROM product_reference_links rl WHERE rl.product_identity_id=${own} AND rl.reference_id=ri.id)))`;
}
