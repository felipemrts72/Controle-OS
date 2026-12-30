import assert from 'node:assert/strict';
import {canonicalUnitFields} from '../shared/unitCode.js';
export const qi=s=>'"'+s.replaceAll('"','""')+'"';
export async function cjUsages(db){
 const columns=(await db.query(`SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname=current_schema()) AND table_name NOT IN ('audit_logs','measurement_unit_change_audit','schema_migrations') AND ((column_name IN ('measurement_unit_code','measurement_unit_snapshot','unit_code','unit') AND data_type IN ('text','character varying')) OR data_type='jsonb') ORDER BY table_name,column_name`)).rows,usages=[];
 for(const c of columns){const predicate=c.data_type==='jsonb'?`${qi(c.column_name)}::text ~ '"(unit|unit_code|measurement_unit_code|measurement_unit_snapshot)"[[:space:]]*:[[:space:]]*"[[:space:]]*[Cc][Oo][Nn][Jj][[:space:]]*"'`:`upper(trim(${qi(c.column_name)}))='CONJ'`;
 const rows=(await db.query(`SELECT to_jsonb(t) data FROM ${qi(c.table_name)} t WHERE ${predicate}`)).rows;if(rows.length)usages.push({...c,predicate,rows:rows.map(r=>r.data)});
 }return usages;
}
export async function cjSnapshot(db){
 const usages=await cjUsages(db),tables=[];
 for(const table of [...new Set(usages.map(u=>u.table_name))]){const keys=(await db.query(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indrelid=$1::regclass AND i.indisprimary ORDER BY a.attnum`,[table])).rows.map(r=>r.attname);assert.ok(keys.length,'Primary key required: '+table);const unique=new Map();for(const usage of usages.filter(u=>u.table_name===table))for(const row of usage.rows){const key=Object.fromEntries(keys.map(k=>[k,row[k]]));unique.set(JSON.stringify(key),{key,expected:canonicalUnitFields(row)});}tables.push({table,count:(await db.query(`SELECT count(*)::int n FROM ${qi(table)}`)).rows[0].n,rows:[...unique.values()]});}
 return {usages:usages.map(({rows,predicate,...u})=>({...u,count:rows.length})),tables};
}
export async function verifyCjSnapshot(db,snapshot){
 for(const entry of snapshot.tables){assert.equal((await db.query(`SELECT count(*)::int n FROM ${qi(entry.table)}`)).rows[0].n,entry.count);for(const row of entry.rows){const after=(await db.query(`SELECT to_jsonb(t) data FROM ${qi(entry.table)} t WHERE to_jsonb(t) @> $1::jsonb`,[row.key])).rows;assert.equal(after.length,1);assert.deepEqual(after[0].data,row.expected,'Non-unit data changed: '+entry.table);}}
 assert.deepEqual(await cjUsages(db),[]);assert.equal((await db.query("SELECT count(*)::int n FROM measurement_units WHERE upper(trim(code))='CONJ'")).rows[0].n,0);
}
