export const UNIT_FIELDS=new Set(['measurement_unit_code','measurement_unit_snapshot','unit_code','unit']);
export function canonicalUnitCode(value){return typeof value==='string'&&value.trim().toUpperCase()==='CONJ'?'CJ':value;}
export function canonicalUnitFields(value){
 if(Array.isArray(value))return value.map(canonicalUnitFields);
 if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)return value;
 return Object.fromEntries(Object.entries(value).map(([key,entry])=>[key,UNIT_FIELDS.has(key)&&typeof entry==='string'?canonicalUnitCode(entry):canonicalUnitFields(entry)]));
}
