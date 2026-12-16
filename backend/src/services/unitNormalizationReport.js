import { query } from '../database/pool.js';
import { presentLegacyMeasurementUnit } from './measurementUnitService.js';
const quote=s=>'"'+s.replaceAll('"','""')+'"';
export async function unitNormalizationReport(){
 const units=(await query('SELECT code,name,symbol,aliases FROM measurement_units')).rows;
 const columns=(await query(`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('measurement_unit_code','measurement_unit_snapshot','unit_code','unit') AND data_type IN ('character varying','text') ORDER BY table_name,column_name`)).rows;
 const findings=[];
 for(const column of columns){const rows=(await query(`SELECT ${quote(column.column_name)} original,count(*)::int count FROM ${quote(column.table_name)} ${column.table_name==='commercial_products'?'WHERE operational_product_id IS NULL':''} GROUP BY 1 ORDER BY 1`)).rows;for(const row of rows){const mapped=presentLegacyMeasurementUnit(row.original,units);findings.push({...column,...row,canonical:!mapped.is_legacy&&row.original?mapped.code:null,status:!row.original?'missing':mapped.is_legacy?'pending_review':mapped.code===row.original?'canonical':'equivalent',historical:!['products','commercial_products'].includes(column.table_name)});}}
 return findings;
}
