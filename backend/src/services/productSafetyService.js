import { resolveMeasurementUnit } from './measurementUnitService.js';
import { httpError } from '../utils/httpError.js';
export async function assertCommercialLinkChange(client,current,target){
 if(!target||target===current.operational_product_id)return;
 const product=(await client.query('SELECT id,is_active,measurement_unit_code FROM products WHERE id=$1 FOR SHARE',[target])).rows[0];
 if(!product?.is_active||!product.measurement_unit_code)throw httpError(409,'Selecione um produto operacional ativo com unidade regularizada.');
 const oldUnit=current.operational_product_id?(await client.query('SELECT measurement_unit_code FROM products WHERE id=$1',[current.operational_product_id])).rows[0]?.measurement_unit_code:current.measurement_unit_code;
 if(oldUnit&&oldUnit!==product.measurement_unit_code)throw httpError(409,'Unidades comerciais e operacionais incompatíveis; defina uma conversão explícita antes de vincular.');
 if(!current.id)return;
 if((await client.query(`SELECT 1 FROM commercial_sale_items i JOIN internal_orders o ON o.commercial_sale_id=i.commercial_sale_id WHERE i.commercial_product_id=$1 AND o.status NOT IN ('shipped','deleted') LIMIT 1`,[current.id])).rowCount)throw httpError(409,'Há produção ativa relacionada a este vínculo.');
 if((await client.query(`SELECT 1 FROM product_catalogs c JOIN commercial_quote_items i ON i.product_catalog_id=c.id WHERE c.commercial_product_id=$1 AND c.product_id IS NOT NULL AND c.product_id<>$2 LIMIT 1`,[current.id,target])).rowCount)throw httpError(409,'O catálogo já foi utilizado com outro produto operacional; preserve o histórico e revise a ficha técnica.');
}
export async function assertProductChangeSafety(client,previous,next){
 if(!previous)return;
 const oldUnit=String(previous.measurement_unit_code??'').trim();
 const newUnit=String(next.measurement_unit_code??'').trim();
 let physicalChange=Object.hasOwn(next,'measurement_unit_code')&&Boolean(oldUnit)&&oldUnit!==newUnit;
 if(physicalChange){
  const [before,after]=await Promise.all([resolveMeasurementUnit(oldUnit,client,{allowLegacy:true}),resolveMeasurementUnit(newUnit,client,{allowLegacy:true})]);
  physicalChange=before.code!==after.code;
 }
 const deactivating=previous.is_active&&next.is_active===false;
 if(!physicalChange&&!deactivating)return;
 const active=(await client.query(`SELECT 1 FROM internal_orders o JOIN sold_items s ON s.internal_order_id=o.id LEFT JOIN internal_tasks t ON t.sold_item_id=s.id WHERE o.status NOT IN ('shipped','deleted') AND (s.product_id=$1 OR t.component_product_id=$1) LIMIT 1`,[previous.id])).rowCount;
 if(active)throw httpError(409,'Produto utilizado em produção em andamento; alteração bloqueada.');
 if(deactivating){
  const commercial=(await client.query(`SELECT 1 FROM commercial_quote_items i JOIN commercial_quotes q ON q.id=i.commercial_quote_id LEFT JOIN commercial_products c ON c.id=i.commercial_product_id WHERE q.status IN ('draft','sent') AND (i.product_id=$1 OR c.operational_product_id=$1 OR strpos(i.manufacturing_plan::text,$1::text)>0) LIMIT 1`,[previous.id])).rowCount;
  if(commercial)throw httpError(409,'Produto vinculado a orçamento aberto; revise os vínculos antes de desativar.');
 }
 // A composition has its own units. Editing the assembly does not change its children.
 const tree=(await client.query(deactivating
  ? `SELECT 1 FROM product_components WHERE product_id=$1 OR material_product_id=$1 UNION ALL SELECT 1 FROM product_tree_nodes WHERE product_id=$1 OR tree_id=$1 LIMIT 1`
  : `SELECT 1 FROM product_components WHERE material_product_id=$1 UNION ALL SELECT 1 FROM product_tree_nodes WHERE product_id=$1 AND unit_code IS DISTINCT FROM $2 LIMIT 1`,deactivating?[previous.id]:[previous.id,newUnit])).rowCount;
 if(tree)throw httpError(409,deactivating?'Produto utilizado em árvore de fabricação; revise as dependências antes de desativar.':'A unidade informada difere da unidade utilizada nas composições deste produto; revise as dependências antes de alterar.');
}
