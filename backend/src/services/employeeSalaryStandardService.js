import { query, transaction } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { logAudit } from './auditService.js';

const numeric = value => /^\d{1,10}(?:\.\d{1,2})?$/.test(String(value??'')) && Number(value)>0;
const norm = value => String(value||'').trim();
export async function matchingStandard(client, jobTitle, sectorId) {
  if(!norm(jobTitle)||!sectorId)return null;
  return (await client.query('SELECT * FROM employee_salary_standards WHERE lower(trim(job_title))=lower(trim($1)) AND sector_id=$2 AND active',[jobTitle,sectorId])).rows[0]||null;
}
export async function listSalaryStandards() {
  return (await query(`SELECT p.*,s.name sector_name,(SELECT count(*)::int FROM employees e WHERE e.deleted_at IS NULL AND lower(trim(e.job_title))=lower(trim(p.job_title)) AND e.sector_id=p.sector_id) employee_count
    FROM employee_salary_standards p JOIN sectors s ON s.id=p.sector_id ORDER BY p.active DESC,p.job_title,s.name`)).rows;
}
export async function salaryStandardOptions() {
  const [sectors,jobs]=await Promise.all([
    query('SELECT id,name FROM sectors WHERE is_active ORDER BY name'),
    query('SELECT DISTINCT job_title FROM employees WHERE deleted_at IS NULL AND job_title IS NOT NULL ORDER BY job_title')
  ]);
  return {sectors:sectors.rows,jobs:jobs.rows.map(row=>row.job_title)};
}
export async function getSalaryStandard(id) {
  const standard=(await query('SELECT * FROM employee_salary_standards WHERE id=$1',[id])).rows[0];
  if(!standard)throw httpError(404,'Padrão não encontrado.');
  const employees=(await query(`SELECT id,full_name,current_salary,salary_exception_reason FROM employees WHERE deleted_at IS NULL AND lower(trim(job_title))=lower(trim($1)) AND sector_id=$2 ORDER BY full_name`,[standard.job_title,standard.sector_id])).rows;
  const history=(await query(`SELECT h.*,u.name actor_name FROM employee_salary_standard_history h JOIN users u ON u.id=h.actor WHERE standard_id=$1 ORDER BY created_at DESC`,[id])).rows;
  return {...standard,employees,history};
}
export async function previewSalaryStandard(id,salary) {
  if(!numeric(salary))throw httpError(400,'Salário padrão inválido.');
  const standard=await getSalaryStandard(id);
  const rows=standard.employees.map(employee=>({id:employee.id,full_name:employee.full_name,current_salary:employee.current_salary,new_salary:String(salary),difference:Math.max(0,Number(salary)-Number(employee.current_salary||0)),eligible:!employee.salary_exception_reason&&Number(employee.current_salary||0)<Number(salary)}));
  return {rows,eligible_count:rows.filter(row=>row.eligible).length,monthly_impact:rows.filter(row=>row.eligible).reduce((sum,row)=>sum+row.difference,0)};
}
export async function saveSalaryStandard(id,body,user) {
  const title=norm(body.job_title),sector=body.sector_id,salary=body.salary;
  if(!title||title.length>180||!sector||!numeric(salary))throw httpError(400,'Informe cargo, setor e salário padrão válido.');
  return transaction(async client=>{
    const activeSector=await client.query('SELECT id FROM sectors WHERE id=$1 AND is_active',[sector]);
    if(!activeSector.rowCount)throw httpError(400,'Setor inválido ou inativo.');
    const old=id?(await client.query('SELECT * FROM employee_salary_standards WHERE id=$1 FOR UPDATE',[id])).rows[0]:null;
    if(id&&!old)throw httpError(404,'Padrão não encontrado.');
    if(old&&old.version!==body.version)throw httpError(409,'O padrão mudou. Recarregue a página.');
    const mode=body.apply_to_existing===true;
    if(mode&&body.confirm_apply!==true)throw httpError(400,'Confira e confirme o impacto nos funcionários atuais.');
    if(mode&&old&&(old.job_title.toLowerCase()!==title.toLowerCase()||old.sector_id!==sector))throw httpError(400,'Salve a nova combinação antes de aplicar aos funcionários atuais.');
    let saved;
    try {
      saved=(await client.query(old?`UPDATE employee_salary_standards SET job_title=$1,sector_id=$2,salary=$3,active=true,version=version+1,updated_at=now(),updated_by=$4 WHERE id=$5 RETURNING *`:
        `INSERT INTO employee_salary_standards(job_title,sector_id,salary,created_by) VALUES($1,$2,$3,$4) RETURNING *`,old?[title,sector,salary,user.id,id]:[title,sector,salary,user.id])).rows[0];
    }catch(error){if(error.code==='23505')throw httpError(409,'Já existe padrão ativo para esse cargo e setor.');throw error}
    await client.query('INSERT INTO employee_salary_standard_history(standard_id,previous_salary,new_salary,action,reason,actor) VALUES($1,$2,$3,$4,$5,$6)',[saved.id,old?.salary||null,salary,old?'edited':'created',norm(body.reason)||null,user.id]);
    if(mode){
      const affected=(await client.query(`SELECT id,current_salary FROM employees WHERE deleted_at IS NULL AND sector_id=$1 AND lower(trim(job_title))=lower(trim($2)) AND salary_exception_reason IS NULL AND (current_salary IS NULL OR current_salary<$3) FOR UPDATE`,[sector,title,salary])).rows;
      for(const employee of affected){
        await client.query('UPDATE employees SET current_salary=$2,updated_at=now(),updated_by=$3 WHERE id=$1',[employee.id,salary,user.id]);
        await client.query('INSERT INTO employee_salary_history(employee_id,salary,effective_from,previous_salary,reason,created_by) VALUES($1,$2,COALESCE($3::date,CURRENT_DATE),$4,$5,$6)',[employee.id,salary,body.effective_from||null,employee.current_salary,'Aplicação de padrão salarial',user.id]);
        await logAudit(client,{entityType:'employee',entityId:employee.id,action:'salary_standard_applied',userId:user.id,previousValue:{salary:employee.current_salary},newValue:{salary}});
      }
    }
    return saved;
  });
}
export async function deactivateSalaryStandard(id,version,user) {
  return transaction(async client=>{
    const old=(await client.query('SELECT * FROM employee_salary_standards WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!old)throw httpError(404,'Padrão não encontrado.');
    if(old.version!==version)throw httpError(409,'O padrão mudou. Recarregue a página.');
    const saved=(await client.query('UPDATE employee_salary_standards SET active=false,version=version+1,updated_at=now(),updated_by=$2 WHERE id=$1 RETURNING *',[id,user.id])).rows[0];
    await client.query('INSERT INTO employee_salary_standard_history(standard_id,previous_salary,new_salary,action,actor) VALUES($1,$2,$3,$4,$5)',[id,old.salary,old.salary,'deactivated',user.id]);
    return saved;
  });
}
