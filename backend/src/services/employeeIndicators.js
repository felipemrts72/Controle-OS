import {query} from '../database/pool.js';
import {hasPermission} from './permissionService.js';
import {employeeListFilters} from './employeeService.js';
import {httpError} from '../utils/httpError.js';
export function summarizeEmployees(rows,{salary,meal}){
 const metric=key=>{const known=rows.filter(x=>x[key]!=null),total=known.reduce((sum,x)=>sum+Math.round(Number(x[key])*100),0);return {total:known.length?total/100:null,average:known.length?total/known.length/100:null,known:known.length,missing:rows.length-known.length}};
 const salaries=salary?metric('current_salary'):null,food=meal?metric('meal_allowance'):null;
 const groups=new Map();for(const row of rows){const key=row.sector_id||'none';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}
 return {count:rows.length,salary:salaries,meal:food,total:salary&&meal&&salaries.total!=null&&food.total!=null?salaries.total+food.total:null,incomplete:salary&&salaries.missing>0||meal&&food.missing>0,sectors:[...groups].map(([id,list])=>{const sum=(key)=>{const known=list.filter(x=>x[key]!=null);return known.length?known.reduce((n,x)=>n+Math.round(Number(x[key])*100),0)/100:null};const s=salary?sum('current_salary'):null,m=meal?sum('meal_allowance'):null;const total=s!=null&&m!=null?s+m:null;return {id,name:list[0].sector_name||'Sem setor definido',count:list.length,salary:s,meal:m,total,average:salary&&meal&&list.some(x=>x.current_salary!=null&&x.meal_allowance!=null)?list.filter(x=>x.current_salary!=null&&x.meal_allowance!=null).reduce((n,x)=>n+Math.round(Number(x.current_salary)*100)+Math.round(Number(x.meal_allowance)*100),0)/list.filter(x=>x.current_salary!=null&&x.meal_allowance!=null).length/100:null,missingSalary:salary?list.filter(x=>x.current_salary==null).length:null,missingMeal:meal?list.filter(x=>x.meal_allowance==null).length:null}})};
}
export async function employeeIndicators(user,filters={},db={query}){
 if(!hasPermission(user,'employees.view')||!hasPermission(user,'employees.indicators.view'))throw httpError(403,'Sem autorização para os indicadores.');
 const salary=hasPermission(user,'employees.salary.view'),meal=hasPermission(user,'employees.meal_allowance.view');
 const scope={...filters,status:filters.status??'ativo',employment_status:filters.employment_status??'ativo'}, {params,where}=employeeListFilters(scope);
 const rows=(await db.query(`SELECT e.id,e.full_name,e.job_title,e.sector_id,s.name sector_name,${salary?'e.current_salary':'NULL::numeric current_salary'},${meal?'e.meal_allowance':'NULL::numeric meal_allowance'} FROM employees e LEFT JOIN sectors s ON s.id=e.sector_id WHERE ${where} ORDER BY e.full_name,e.id`,params)).rows;
 const counts=(await db.query("SELECT count(*) FILTER(WHERE employment_status='ativo')::int active,count(*) FILTER(WHERE employment_status='desligado')::int terminated FROM employees WHERE deleted_at IS NULL")).rows[0];
 return {permissions:{salary,meal},scope,counts,rows,...summarizeEmployees(rows,{salary,meal})};
}
