import {normalizeMeasurementUnitCode} from './measurementUnitService.js';
import {logAudit} from './auditService.js';
export async function regularizeCommercialUnits(client,actorId,{apply=false}={}){
 await normalizeMeasurementUnitCode('UN',client);
 const rows=(await client.query(`SELECT cp.id,cp.measurement_unit_code,mu.code previous_effective_unit FROM commercial_products cp LEFT JOIN products p ON p.id=cp.operational_product_id LEFT JOIN measurement_units mu ON mu.code=p.measurement_unit_code AND mu.is_active WHERE cp.measurement_unit_code IS NULL OR btrim(cp.measurement_unit_code)='' ORDER BY cp.id ${apply?'FOR UPDATE OF cp':''}`)).rows;
 const summary={missing_effective_regularized:0,existing_effective_preserved:0,materialized_commercial_units:rows.length};
 for(const row of rows){
  const code=row.previous_effective_unit||'UN';if(row.previous_effective_unit)summary.existing_effective_preserved++;else summary.missing_effective_regularized++;
  if(!apply)continue;
  await client.query('UPDATE commercial_products SET measurement_unit_code=$2,updated_by=$3,updated_at=NOW() WHERE id=$1',[row.id,code,actorId]);
  await logAudit(client,{entityType:'commercial_product',entityId:row.id,action:'commercial_units_regularized',previousValue:{measurement_unit_code:row.measurement_unit_code,effective_unit:row.previous_effective_unit},newValue:{measurement_unit_code:code,reason:row.previous_effective_unit?'Preservação da unidade comercial antes derivada do operacional':'Padrão UN autorizado para unidade comercial ausente'},userId:actorId});
 }
 return summary;
}
