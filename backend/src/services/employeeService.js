import {validDate} from '../../../shared/calendar.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transaction } from '../database/pool.js';
import { logAudit } from './auditService.js';
import { hasPermission } from './permissionService.js';
import { httpError } from '../utils/httpError.js';
import { digits,validCpf,validPhone,validEmail,normalizePix,pixTypes } from '../../../shared/employeeInput.js';
import { matchingStandard } from './employeeSalaryStandardService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../../..');
const uploadRoot = path.resolve(process.env.EMPLOYEE_UPLOAD_DIR || path.join(projectRoot, 'uploads', 'employees'));
const maxUploadBytes = Number(process.env.EMPLOYEE_DOCUMENT_MAX_BYTES || 10 * 1024 * 1024);
const allowedMimeTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const employeeFields = [
  'full_name', 'birth_date', 'cpf', 'rg', 'rg_issuer', 'rg_state', 'rg_issue_date', 'phone', 'alternate_phone',
  'email', 'pix_key', 'pix_key_type', 'marital_status', 'spouse_name', 'zip_code', 'street', 'address_number', 'complement', 'neighborhood',
  'city', 'state', 'admission_date', 'job_title', 'sector_id', 'current_salary', 'meal_allowance', 'employment_status', 'termination_date', 'notes',
  'ctps_number', 'ctps_series', 'ctps_state', 'pis_pasep', 'voter_registration', 'voter_zone', 'voter_section',
  'military_certificate', 'registration_type', 'profile_completed',
];

const completeRequiredFields = [
  ['full_name', 'Nome completo'],
  ['birth_date', 'Data de nascimento'],
  ['cpf', 'CPF'],
  ['phone', 'Telefone celular'],
  ['marital_status', 'Estado civil'],
  ['zip_code', 'CEP'],
  ['street', 'Logradouro'],
  ['address_number', 'Número'],
  ['neighborhood', 'Bairro'],
  ['city', 'Cidade'],
  ['state', 'UF'],
  ['admission_date', 'Data de admissão'],
  ['job_title', 'Cargo'],
  ['current_salary', 'Salário atual'],
  ['pix_key', 'Chave Pix'],
  ['pix_key_type', 'Tipo de chave Pix'],
  ['meal_allowance', 'Vale alimentação'],
  ['employment_status', 'Situação funcional'],
  ['voter_registration', 'Título de eleitor'],
  ['voter_zone', 'Zona eleitoral'],
  ['voter_section', 'Seção eleitoral'],
];

export const DEPENDENTS_NOT_REGISTERED_WARNING = Object.freeze({
  type: 'dependents_not_registered',
  title: 'DEPENDENTES NÃO REGISTRADOS',
  message: 'Se houver filhos, encaminhar documentos.',
});

function pendingItem(type, typeLabel, label = typeLabel) {
  return { type, type_label: typeLabel, label };
}

export function normalizeCpf(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits || null;
}

export function isValidCpf(value) {
  const digits = normalizeCpf(value);
  if (!digits || digits.length !== 11 || /^(\d)\1+$/.test(digits)) return false;
  const calculateDigit = (length) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) sum += Number(digits[index]) * (length + 1 - index);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return calculateDigit(9) === Number(digits[9]) && calculateDigit(10) === Number(digits[10]);
}

function normalizeName(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function moneyOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(String(value).replace(',', '.'));
  if (Number.isNaN(number)) throw httpError(400, 'Valor monetário inválido.');
  return number;
}

function cleanText(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const text = String(value).trim();
  return text || null;
}

function isFilled(value) {
  return value !== null && value !== undefined && String(value).trim() !== '';
}

function normalizeDocumentType(value) {
  return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function validateQuickCreate(payload) {
  if (!payload.full_name) throw httpError(400, 'Informe o nome completo.');
  if (!payload.cpf) throw httpError(400, 'Informe o CPF.');
  if (!payload.pix_key || !payload.pix_key_type) throw httpError(400, 'Informe a chave Pix e seu tipo.');
}

function getCompleteProfileMissingItems(employee, documentTypes = []) {
  const missing = [];
  for (const [field, label] of completeRequiredFields) {
    if (!isFilled(employee[field])) missing.push(pendingItem(`employee_field:${field}`, label));
  }

  const maritalStatus = normalizeDocumentType(employee.marital_status);
  if (['casado', 'uniao estavel'].includes(maritalStatus) && !isFilled(employee.spouse_name)) {
    missing.push(pendingItem('employee_field:spouse_name', 'Nome do cônjuge'));
  }

  const hasRgData = isFilled(employee.rg) && isFilled(employee.rg_issuer) && isFilled(employee.rg_state);
  const hasIdentityDocument = documentTypes.some((type) => ['rg', 'cnh'].includes(normalizeDocumentType(type)));
  if (!hasRgData && !hasIdentityDocument) {
    missing.push(pendingItem('employee_document:identity', 'Documento de identidade', 'Documento de identidade: RG completo ou anexo RG/CNH'));
  }

  const hasAddressDocument = documentTypes.some((type) => {
    const normalized = normalizeDocumentType(type);
    return normalized.includes('comprovante') && normalized.includes('endereco');
  });
  if (!hasAddressDocument) {
    missing.push(pendingItem('employee_document:address', 'Comprovante de endereço', 'Comprovante de endereço anexado'));
  }

  return missing;
}

function getCompleteProfileMissing(employee, documentTypes = []) {
  return getCompleteProfileMissingItems(employee, documentTypes).map((item) => item.label);
}

function validateCompleteCreate(payload) {
  const missing = getCompleteProfileMissing(payload, ['rg', 'comprovante de endereco'])
    .filter((item) => !item.includes('anexado'));
  if (missing.length) throw httpError(400, `Preencha os campos obrigatorios: ${missing.join(', ')}.`);
}

async function getActiveDocumentTypes(client, employeeId) {
  const result = await client.query(
    `SELECT document_type
     FROM employee_documents
     WHERE employee_id = $1 AND deleted_at IS NULL`,
    [employeeId],
  );
  return result.rows.map((row) => row.document_type);
}

function buildEmployeePayload(body, { quick = false, existing = null } = {}) {
  const payload = {};
  for (const field of employeeFields) {
    if (!(field in body)) continue;
    payload[field] = field === 'cpf'
      ? normalizeCpf(body[field])
      : ['current_salary', 'meal_allowance'].includes(field)
        ? moneyOrNull(body[field])
        : cleanText(body[field]);
  }

  if ('full_name' in payload && !payload.full_name) throw httpError(400, 'Informe o nome completo.');
  if ('cpf' in payload && payload.cpf && payload.cpf!==existing?.cpf && !validCpf(payload.cpf)) throw httpError(400, 'CPF inválido.');
  for(const key of ['phone','alternate_phone'])if(payload[key]&&digits(payload[key])!==digits(existing?.[key])){
    if(!validPhone(payload[key])||(key==='phone'&&digits(payload[key]).replace(/^55(?=\d{11}$)/,'').length!==11))throw httpError(400,'Telefone inválido.');
    payload[key]=digits(payload[key]).replace(/^55(?=\d{10,11}$)/,'');
  }
  if(payload.email&&payload.email!==existing?.email){if(!validEmail(payload.email))throw httpError(400,'E-mail inválido.');payload.email=payload.email.toLowerCase()}
  if(payload.pix_key||payload.pix_key_type){
    const type=payload.pix_key_type||existing?.pix_key_type,key=payload.pix_key||existing?.pix_key;
    if(!pixTypes.includes(type)){
      if(existing&&key===existing.pix_key&&!payload.pix_key_type){delete payload.pix_key_type;}
      else throw httpError(400,'Selecione o tipo de chave Pix.');
    }else{
    if(key&&!(existing?.pix_key===key&&existing?.pix_key_type===type))try{payload.pix_key=normalizePix(type,key)}catch(error){throw httpError(400,error.message)}
    payload.pix_key_type=type;
    }
  }
  if (payload.full_name) payload.normalized_name = normalizeName(payload.full_name);
  if (quick) {
    payload.registration_type = 'quick';
    payload.profile_completed = false;
  }
  return payload;
}

async function applySalaryStandard(client,payload,current,user,body){
  const job=Object.hasOwn(payload,'job_title')?payload.job_title:current?.job_title,sector=Object.hasOwn(payload,'sector_id')?payload.sector_id:current?.sector_id;
  const standard=await matchingStandard(client,job,sector);
  if(!standard)return;
  const admin=can(user,'employees.salary_standards.manage');
  const incoming=payload.current_salary,currentSalary=Number(current?.current_salary||0),standardSalary=Number(standard.salary);
  if(!current){
    if(incoming!=null&&Number(incoming)!==standardSalary){
      if(!admin||!String(body.salary_exception_reason||'').trim())throw httpError(403,'O salário segue o padrão do cargo e setor. Exceção exige autorização e motivo.');
      payload.salary_exception_reason=String(body.salary_exception_reason).trim();payload.salary_exception_from=body.salary_effective_from||new Date().toISOString().slice(0,10);payload.salary_exception_by=user.id;payload.salary_exception_at=new Date();
    }else payload.current_salary=standardSalary;
    return;
  }
  if(body.apply_standard_salary===true){
    if(!admin)throw httpError(403,'Aplicação do padrão salarial exige autorização administrativa.');
    if(standardSalary<currentSalary)throw httpError(409,'O padrão é inferior ao salário atual. O salário foi preservado.');
    payload.current_salary=standardSalary;payload.salary_exception_reason=null;payload.salary_exception_from=null;payload.salary_exception_by=null;payload.salary_exception_at=null;
  }else if(incoming!=null&&Number(incoming)!==currentSalary){
    if(!admin)throw httpError(403,'Alteração salarial sujeita a padrão exige autorização administrativa.');
    if(Number(incoming)<currentSalary)throw httpError(409,'Redução salarial automática não permitida.');
    if(Number(incoming)!==standardSalary){
      const reason=String(body.salary_exception_reason||'').trim();if(!reason)throw httpError(400,'Informe o motivo da exceção salarial.');
      payload.salary_exception_reason=reason;payload.salary_exception_from=body.salary_effective_from||new Date().toISOString().slice(0,10);payload.salary_exception_by=user.id;payload.salary_exception_at=new Date();
    }else {payload.salary_exception_reason=null;payload.salary_exception_from=null;payload.salary_exception_by=null;payload.salary_exception_at=null}
  }
}

function can(user, permission, manageFallback = false) {
  return hasPermission(user, permission) || (manageFallback && hasPermission(user, 'employees.manage'));
}

export function validateEmployeeTransition(payload,current=null){
 const next={...current,...payload},day=value=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
 for(const key of ['admission_date','birth_date','termination_date','rg_issue_date'])if(payload[key]&&!validDate(day(payload[key])))throw httpError(400,'Data inválida.',{field:key});
 if(next.employment_status&&!['ativo','afastado','desligado'].includes(next.employment_status))throw httpError(400,'Situação funcional inválida.');
 if(next.employment_status==='desligado'&&(current?.employment_status!=='desligado'&&!payload.termination_date||current?.termination_date&&!next.termination_date))throw httpError(400,'Informe a data de desligamento.',{field:'termination_date'});
 if(next.termination_date&&next.admission_date&&day(next.termination_date)<day(next.admission_date))throw httpError(400,'O desligamento não pode ser anterior à admissão.',{field:'termination_date'});
}
function validateEssential(payload){if(!payload.full_name||!payload.cpf)throw httpError(400,'Informe nome completo e CPF.');}
function redactEmployee(row, user) {
  if (!row) return row;
  const result = { ...row };
  if (!can(user, 'employees.salary.view')) result.current_salary = null;
  if (!can(user, 'employees.meal_allowance.view')) result.meal_allowance = null;
  return result;
}

async function fetchEmployee(client, id) {
  const result = await client.query(
    `SELECT e.*, s.name AS sector_name, s.is_active AS sector_is_active
     FROM employees e
     LEFT JOIN sectors s ON s.id = e.sector_id
     WHERE e.id = $1 AND e.deleted_at IS NULL`,
    [id],
  );
  if (!result.rows[0]) throw httpError(404, 'Funcionário não encontrado.');
  return result.rows[0];
}

async function assertValidSector(client, sectorId, currentSectorId = null) {
  if (!sectorId) return;
  if (!uuidPattern.test(sectorId)) throw httpError(400, 'Setor inválido.', { field: 'sector_id' });
  if (currentSectorId && sectorId === currentSectorId) return;
  const result = await client.query('SELECT id FROM sectors WHERE id = $1 AND is_active = TRUE', [sectorId]);
  if (!result.rows[0]) throw httpError(400, 'Setor inválido ou inativo.', { field: 'sector_id' });
}

async function insertHistoryOnCreate(client, employee, userId) {
  if (employee.current_salary !== null && employee.current_salary !== undefined) {
    await client.query(
      `INSERT INTO employee_salary_history (employee_id, salary, effective_from, previous_salary, reason, created_by)
       VALUES ($1, $2, COALESCE($3, CURRENT_DATE), NULL, $4, $5)`,
      [employee.id, employee.current_salary, employee.admission_date, 'Salário inicial', userId],
    );
  }
  if (employee.meal_allowance !== null && employee.meal_allowance !== undefined) {
    await client.query(
      `INSERT INTO employee_meal_allowance_history (employee_id, previous_amount, new_amount, effective_from, reason, created_by)
       VALUES ($1, NULL, $2, COALESCE($3, CURRENT_DATE), $4, $5)`,
      [employee.id, employee.meal_allowance, employee.admission_date, 'Vale alimentação inicial', userId],
    );
  }
}

export function employeeListFilters(query = {}) {
    const params = [];
    const filters = ['e.deleted_at IS NULL'];
    if (query.search) {
      params.push(`%${normalizeName(query.search)}%`);
      filters.push(`e.normalized_name ILIKE $${params.length}`);
    }
    if (query.cpf) {
      params.push(`%${normalizeCpf(query.cpf) || ''}%`);
      filters.push(`e.cpf LIKE $${params.length}`);
    }
    if(query.status==='inativo')filters.push("e.employment_status='desligado'");
    else if(query.status==='ativo')filters.push("e.employment_status IS DISTINCT FROM 'desligado'");
    else if(query.status){params.push(query.status);filters.push('e.employment_status=$'+params.length)}
    if(query.employment_status){params.push(query.employment_status);filters.push('e.employment_status=$'+params.length)}
    if (query.job_title) {
      params.push(query.job_title);
      filters.push(`e.job_title = $${params.length}`);
    }
    if (query.sector_id) {
      if (!uuidPattern.test(query.sector_id)) throw httpError(400, 'Setor inválido.', { field: 'sector_id' });
      params.push(query.sector_id);
      filters.push(`e.sector_id = $${params.length}`);
    }
    for (const [key, operator] of [['admission_from', '>='], ['admission_to', '<=']]) {
      const value = query[key];
      if (value === undefined || value === '') continue;
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ||
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
        throw httpError(400, 'Data de admissão inválida.', { field: key });
      }
      params.push(value);
      filters.push(`e.admission_date ${operator} $${params.length}::date`);
    }
    if (query.admission_from && query.admission_to && query.admission_from > query.admission_to) {
      throw httpError(400, 'A data inicial não pode ser posterior à data final.');
    }
    return { params, where: filters.join(' AND ') };
}

export function employeePage(query = {}) {
  const page = Number(query.page);
  const pageSize = Number(query.page_size || 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw httpError(400, 'Paginação inválida.');
  }
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function employeeOrder(query,user){
 const fields={full_name:'e.full_name',job_title:'e.job_title',sector_name:'s.name',admission_date:'e.admission_date',termination_date:'e.termination_date',employment_status:'e.employment_status',status:"(e.employment_status='desligado')"};
 if(can(user,'employees.salary.view'))fields.current_salary='e.current_salary';
 if(can(user,'employees.meal_allowance.view'))fields.meal_allowance='e.meal_allowance';
 const column=fields[query.sort||'full_name'];if(!column)throw httpError(403,'Ordenação indisponível.');
 return column+' '+(query.direction==='desc'?'DESC':'ASC')+' NULLS LAST, e.full_name ASC, e.id ASC';
}
export async function listEmployees({ user, query }) {
  return transaction(async (client) => {
    const { params, where } = employeeListFilters(query);
    const paged = query.page !== undefined;
    const { page, pageSize, offset } = paged ? employeePage(query) : { page: 1, pageSize: 20, offset: 0 };
    const count = paged ? Number((await client.query(`SELECT COUNT(*)::int AS total FROM employees e WHERE ${where}`, params)).rows[0].total) : null;
    const values = [...params];
    const limit = paged ? ` LIMIT $${values.push(pageSize)} OFFSET $${values.push(offset)}` : '';
    const result = await client.query(
      `SELECT e.id, e.full_name, e.cpf, e.job_title, e.sector_id, s.name AS sector_name,
        s.is_active AS sector_is_active,
        e.admission_date::text AS admission_date, e.termination_date::text AS termination_date, e.employment_status, e.registration_type, e.profile_completed,
        e.current_salary, e.meal_allowance, e.created_at
       FROM employees e
       LEFT JOIN sectors s ON s.id = e.sector_id
       WHERE ${where}
       ORDER BY ${employeeOrder(query,user)}${limit}`,
      values,
    );
    const rows = result.rows.map((row) => redactEmployee(row, user));
    if (!paged) return rows;
    const facets = await client.query(`SELECT ARRAY(SELECT DISTINCT job_title FROM employees WHERE deleted_at IS NULL AND job_title IS NOT NULL ORDER BY job_title) AS job_titles,
      (SELECT json_agg(json_build_object('id', id, 'name', name, 'is_active', is_active) ORDER BY name) FROM sectors) AS sectors`);
    return { rows, total: count, page, page_size: pageSize, job_titles: facets.rows[0].job_titles, sectors: facets.rows[0].sectors || [] };
  });
}

export async function listEmployeesForReport(query) {
  return transaction(async (client) => {
    const { params, where } = employeeListFilters(query);
    const result = await client.query(
      `SELECT e.full_name, e.admission_date::text AS admission_date, e.job_title, s.name AS sector_name, e.employment_status
       FROM employees e LEFT JOIN sectors s ON s.id = e.sector_id
       WHERE ${where}
       ORDER BY e.admission_date ASC NULLS LAST, e.full_name ASC, e.id ASC`, params,
    );
    return result.rows;
  });
}

export async function getEmployee(id, user) {
  return transaction(async (client) => redactEmployee(await fetchEmployee(client, id), user));
}

export async function createEmployee(body, user, { quick = false, complete = false } = {}) {
  return transaction(async (client) => {
    const payload = buildEmployeePayload(body, { quick });
    await assertValidSector(client, payload.sector_id);
    await applySalaryStandard(client,payload,null,user,body);
    validateEmployeeTransition(payload);
    if(can(user,'employees.incomplete.save'))validateEssential(payload);
    if (quick) {
      if(!can(user,'employees.incomplete.save'))validateQuickCreate(payload);
    } else {
      payload.registration_type = payload.registration_type || 'complete';
      payload.profile_completed = false;
      if (complete&&!can(user,'employees.incomplete.save')) validateCompleteCreate(payload);
    }
    payload.created_by = user.id;
    payload.updated_by = user.id;
    const columns = Object.keys(payload);
    const values = Object.values(payload);
    const placeholders = values.map((_, index) => `$${index + 1}`);
    const inserted = await client.query(
      `INSERT INTO employees (${columns.join(', ')})
       VALUES (${placeholders.join(', ')})
       RETURNING *`,
      values,
    );
    await insertHistoryOnCreate(client, inserted.rows[0], user.id);
    await logAudit(client, {
      entityType: 'employee',
      entityId: inserted.rows[0].id,
      action: quick ? 'quick_create' : 'complete_create',
      newValue: { id: inserted.rows[0].id, full_name: inserted.rows[0].full_name, registration_type: inserted.rows[0].registration_type },
      userId: user.id,
    });
    return redactEmployee(inserted.rows[0], user);
  });
}

export async function updateEmployee(id, body, user) {
  return transaction(async (client) => {
    const current = await fetchEmployee(client, id);
    const payload = buildEmployeePayload(body,{existing:current});
    validateEmployeeTransition(payload,current);
    if('cpf' in payload&&!payload.cpf&&current.cpf)throw httpError(400,'O CPF de identificação não pode ser removido.',{field:'cpf'});
    if(!can(user,'employees.incomplete.save')&&current.profile_completed)validateCompleteCreate({...current,...payload});
    await assertValidSector(client, payload.sector_id, current.sector_id);
    await applySalaryStandard(client,payload,current,user,body);
    const salaryWasSent = Object.prototype.hasOwnProperty.call(payload, 'current_salary');
    const mealWasSent = Object.prototype.hasOwnProperty.call(payload, 'meal_allowance');
    const nextSalary = payload.current_salary;
    const nextMealAllowance = payload.meal_allowance;
    delete payload.current_salary;
    delete payload.meal_allowance;
    delete payload.registration_type;
    delete payload.profile_completed;
    if(can(user,'employees.incomplete.save')&&current.profile_completed&&getCompleteProfileMissing({...current,...payload},await getActiveDocumentTypes(client,id)).length)payload.profile_completed=false;
    payload.updated_by = user.id;
    payload.updated_at = new Date();

    if (salaryWasSent && Number(nextSalary) !== Number(current.current_salary)) {
      if (!can(user, 'employees.salary.manage', true)) throw httpError(403, 'Acesso não autorizado.');
      payload.current_salary = nextSalary;
    }

    if (mealWasSent && Number(nextMealAllowance) !== Number(current.meal_allowance)) {
      if (!can(user, 'employees.meal_allowance.manage', true)) throw httpError(403, 'Acesso não autorizado.');
      payload.meal_allowance = nextMealAllowance;
    }

    const columns = Object.keys(payload);
    if (!columns.length) return redactEmployee(current, user);
    const assignments = columns.map((column, index) => `${column} = $${index + 1}`);
    const updated = await client.query(
      `UPDATE employees SET ${assignments.join(', ')} WHERE id = $${columns.length + 1} RETURNING *`,
      [...Object.values(payload), id],
    );

    if (salaryWasSent && Number(nextSalary) !== Number(current.current_salary)) {
      await client.query(
        `INSERT INTO employee_salary_history (employee_id, salary, effective_from, previous_salary, reason, created_by)
         VALUES ($1, $2, COALESCE($6::date,CURRENT_DATE), $3, $4, $5)`,
        [id, nextSalary, current.current_salary, 'Alteração cadastral', user.id,body.salary_effective_from||null],
      );
      await logAudit(client, {
        entityType: 'employee',
        entityId: id,
        action: 'salary_change',
        previousValue: { salary: current.current_salary },
        newValue: { salary: nextSalary },
        userId: user.id,
      });
    }

    if (mealWasSent && Number(nextMealAllowance) !== Number(current.meal_allowance)) {
      await client.query(
        `INSERT INTO employee_meal_allowance_history (employee_id, previous_amount, new_amount, effective_from, reason, created_by)
         VALUES ($1, $2, $3, CURRENT_DATE, $4, $5)`,
        [id, current.meal_allowance, nextMealAllowance, 'Alteração cadastral', user.id],
      );
      await logAudit(client, {
        entityType: 'employee',
        entityId: id,
        action: 'meal_allowance_change',
        previousValue: { meal_allowance: current.meal_allowance },
        newValue: { meal_allowance: nextMealAllowance },
        userId: user.id,
      });
    }

    await logAudit(client, {
      entityType: 'employee',
      entityId: id,
      action: 'partial_update',
      previousValue: { id, full_name: current.full_name,employment_status:current.employment_status,termination_date:current.termination_date },
      newValue: { id, full_name: updated.rows[0].full_name, profile_completed: updated.rows[0].profile_completed,employment_status:updated.rows[0].employment_status,termination_date:updated.rows[0].termination_date },
      userId: user.id,
    });
    return redactEmployee(updated.rows[0], user);
  });
}

export async function completeEmployeeProfile(id, body, user) {
  return transaction(async (client) => {
    const current = await fetchEmployee(client, id);
    const payload = buildEmployeePayload(body,{existing:current});
    validateEmployeeTransition(payload,current);
    if('cpf' in payload&&!payload.cpf&&current.cpf)throw httpError(400,'O CPF de identificação não pode ser removido.',{field:'cpf'});
    if(!can(user,'employees.incomplete.save')&&current.profile_completed)validateCompleteCreate({...current,...payload});
    await assertValidSector(client, payload.sector_id, current.sector_id);
    await applySalaryStandard(client,payload,current,user,body);
    const salaryWasSent = Object.prototype.hasOwnProperty.call(payload, 'current_salary');
    const mealWasSent = Object.prototype.hasOwnProperty.call(payload, 'meal_allowance');
    const nextSalary = payload.current_salary;
    const nextMealAllowance = payload.meal_allowance;
    delete payload.registration_type;
    delete payload.profile_completed;
    payload.updated_by = user.id;
    payload.updated_at = new Date();

    if (salaryWasSent && Number(nextSalary) !== Number(current.current_salary)) {
      if (!can(user, 'employees.salary.manage', true)) throw httpError(403, 'Acesso não autorizado.');
      payload.current_salary = nextSalary;
    } else {
      delete payload.current_salary;
    }

    if (mealWasSent && Number(nextMealAllowance) !== Number(current.meal_allowance)) {
      if (!can(user, 'employees.meal_allowance.manage', true)) throw httpError(403, 'Acesso não autorizado.');
      payload.meal_allowance = nextMealAllowance;
    } else {
      delete payload.meal_allowance;
    }

    let employee = current;
    const columns = Object.keys(payload);
    if (columns.length) {
      const assignments = columns.map((column, index) => `${column} = $${index + 1}`);
      const updated = await client.query(
        `UPDATE employees SET ${assignments.join(', ')} WHERE id = $${columns.length + 1} RETURNING *`,
        [...Object.values(payload), id],
      );
      employee = updated.rows[0];
    }

    if (salaryWasSent && Number(nextSalary) !== Number(current.current_salary)) {
      await client.query(
        `INSERT INTO employee_salary_history (employee_id, salary, effective_from, previous_salary, reason, created_by)
         VALUES ($1, $2, COALESCE($6::date,CURRENT_DATE), $3, $4, $5)`,
        [id, nextSalary, current.current_salary, 'Conclusão da ficha cadastral', user.id,body.salary_effective_from||null],
      );
      await logAudit(client, {
        entityType: 'employee',
        entityId: id,
        action: 'salary_change',
        previousValue: { salary: current.current_salary },
        newValue: { salary: nextSalary },
        userId: user.id,
      });
    }

    if (mealWasSent && Number(nextMealAllowance) !== Number(current.meal_allowance)) {
      await client.query(
        `INSERT INTO employee_meal_allowance_history (employee_id, previous_amount, new_amount, effective_from, reason, created_by)
         VALUES ($1, $2, $3, CURRENT_DATE, $4, $5)`,
        [id, current.meal_allowance, nextMealAllowance, 'Conclusão da ficha cadastral', user.id],
      );
      await logAudit(client, {
        entityType: 'employee',
        entityId: id,
        action: 'meal_allowance_change',
        previousValue: { meal_allowance: current.meal_allowance },
        newValue: { meal_allowance: nextMealAllowance },
        userId: user.id,
      });
    }

    const documentTypes = await getActiveDocumentTypes(client, id);
    const missing = getCompleteProfileMissing(employee, documentTypes);
    if (missing.length) throw httpError(400, `Faltam ${missing.length} itens para concluir a ficha: ${missing.join(', ')}.`);

    const completed = await client.query(
      `UPDATE employees
       SET profile_completed = TRUE, updated_by = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [user.id, id],
    );

    await logAudit(client, {
      entityType: 'employee',
      entityId: id,
      action: 'complete_profile',
      previousValue: { profile_completed: current.profile_completed },
      newValue: { profile_completed: true },
      userId: user.id,
    });
    return redactEmployee(completed.rows[0], user);
  });
}

export async function updateEmployeeStatus(id, status, user, terminationDate) {
  if (!['ativo', 'afastado', 'desligado'].includes(status)) throw httpError(400, 'Situação funcional inválida.');
  return transaction(async (client) => {
    const current = await fetchEmployee(client, id);
    validateEmployeeTransition({employment_status:status,...(terminationDate!==undefined?{termination_date:terminationDate}:{})},current);
    const updated = await client.query(
      `UPDATE employees SET termination_date=COALESCE($4::date,termination_date), employment_status = $1, updated_by = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [status, user.id, id, terminationDate||null],
    );
    await logAudit(client, {
      entityType: 'employee',
      entityId: id,
      action: 'status_update',
      previousValue: { employment_status: current.employment_status,termination_date:current.termination_date },
      newValue: { employment_status: status,termination_date:updated.rows[0].termination_date },
      userId: user.id,
    });
    return redactEmployee(updated.rows[0], user);
  });
}

export async function updateSalary(id, body, user) {
  const salary = moneyOrNull(body.salary);
  if (salary === null) throw httpError(400, 'Informe o salário.');
  return transaction(async (client) => {
    const current = await fetchEmployee(client, id);
    const standard=await matchingStandard(client,current.job_title,current.sector_id);
    if(standard){
      if(!can(user,'employees.salary_standards.manage'))throw httpError(403,'Alteração sujeita a padrão exige autorização administrativa.');
      if(Number(salary)<Number(current.current_salary||0))throw httpError(409,'Redução salarial automática não permitida.');
      if(Number(salary)!==Number(standard.salary)&&!String(body.reason||'').trim())throw httpError(400,'Informe o motivo da exceção salarial.');
    }
    if (Number(salary) === Number(current.current_salary)) return redactEmployee(current, user);
    const updated = await client.query(
      `UPDATE employees SET current_salary = $1, updated_by = $2, updated_at = NOW(),salary_exception_reason=$4,salary_exception_from=$5,salary_exception_by=$6,salary_exception_at=CASE WHEN $4::text IS NULL THEN NULL ELSE now() END WHERE id = $3 RETURNING *`,
      [salary, user.id, id,standard&&Number(salary)!==Number(standard.salary)?String(body.reason).trim():null,standard&&Number(salary)!==Number(standard.salary)?body.effective_from||new Date().toISOString().slice(0,10):null,standard&&Number(salary)!==Number(standard.salary)?user.id:null],
    );
    await client.query(
      `INSERT INTO employee_salary_history (employee_id, salary, effective_from, previous_salary, reason, created_by)
       VALUES ($1, $2, COALESCE($3, CURRENT_DATE), $4, $5, $6)`,
      [id, salary, body.effective_from || null, current.current_salary, body.reason || null, user.id],
    );
    await logAudit(client, {
      entityType: 'employee',
      entityId: id,
      action: 'salary_change',
      previousValue: { salary: current.current_salary },
      newValue: { salary },
      userId: user.id,
    });
    return redactEmployee(updated.rows[0], user);
  });
}

export async function updateMealAllowance(id, body, user) {
  const amount = moneyOrNull(body.amount);
  if (amount === null) throw httpError(400, 'Informe o valor do vale alimentação.');
  return transaction(async (client) => {
    const current = await fetchEmployee(client, id);
    if (Number(amount) === Number(current.meal_allowance)) return redactEmployee(current, user);
    const updated = await client.query(
      `UPDATE employees SET meal_allowance = $1, updated_by = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [amount, user.id, id],
    );
    await client.query(
      `INSERT INTO employee_meal_allowance_history (employee_id, previous_amount, new_amount, effective_from, reason, created_by)
       VALUES ($1, $2, $3, COALESCE($4, CURRENT_DATE), $5, $6)`,
      [id, current.meal_allowance, amount, body.effective_from || null, body.reason || null, user.id],
    );
    await logAudit(client, {
      entityType: 'employee',
      entityId: id,
      action: 'meal_allowance_change',
      previousValue: { meal_allowance: current.meal_allowance },
      newValue: { meal_allowance: amount },
      userId: user.id,
    });
    return redactEmployee(updated.rows[0], user);
  });
}

export async function listSalaryHistory(id) {
  return transaction(async (client) => {
    await fetchEmployee(client, id);
    const result = await client.query('SELECT * FROM employee_salary_history WHERE employee_id = $1 ORDER BY effective_from DESC, created_at DESC', [id]);
    return result.rows;
  });
}

export async function listMealAllowanceHistory(id) {
  return transaction(async (client) => {
    await fetchEmployee(client, id);
    const result = await client.query('SELECT * FROM employee_meal_allowance_history WHERE employee_id = $1 ORDER BY effective_from DESC, created_at DESC', [id]);
    return result.rows;
  });
}

export async function listDependents(id) {
  return transaction(async (client) => {
    await fetchEmployee(client, id);
    const result = await client.query('SELECT * FROM employee_dependents WHERE employee_id = $1 AND is_active = TRUE ORDER BY full_name', [id]);
    return result.rows;
  });
}

export async function saveDependent(employeeId, dependentId, body, user) {
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    const identificationType = String(body.identification_type || 'cpf').trim().toLowerCase();
    if (!['cpf', 'matricula'].includes(identificationType)) {
      throw httpError(400, 'Tipo de identificação inválido.', { field: 'identification_type' });
    }
    const rawIdentificationNumber = body.identification_number ?? body.cpf;
    const payload = {
      full_name: cleanText(body.full_name),
      birth_date: cleanText(body.birth_date),
      relationship: cleanText(body.relationship),
      identification_type: identificationType,
      identification_number: identificationType === 'cpf'
        ? normalizeCpf(rawIdentificationNumber)
        : cleanText(rawIdentificationNumber),
      notes: cleanText(body.notes),
    };
    if (!payload.full_name) throw httpError(400, 'Informe o nome do dependente.');
    if (payload.identification_type === 'cpf' && payload.identification_number && !isValidCpf(payload.identification_number)) {
      throw httpError(400, 'CPF do dependente inválido.', { field: 'identification_number' });
    }
    const result = dependentId
      ? await client.query(
        `UPDATE employee_dependents
         SET full_name = $1, birth_date = $2, relationship = $3, identification_type = $4,
             identification_number = $5, notes = $6, updated_at = NOW()
         WHERE id = $7 AND employee_id = $8 AND is_active = TRUE
         RETURNING *`,
        [payload.full_name, payload.birth_date, payload.relationship, payload.identification_type,
          payload.identification_number, payload.notes, dependentId, employeeId],
      )
      : await client.query(
        `INSERT INTO employee_dependents
          (employee_id, full_name, birth_date, relationship, identification_type, identification_number, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [employeeId, payload.full_name, payload.birth_date, payload.relationship,
          payload.identification_type, payload.identification_number, payload.notes],
      );
    if (!result.rows[0]) throw httpError(404, 'Dependente não encontrado.');
    await logAudit(client, {
      entityType: 'employee',
      entityId: employeeId,
      action: dependentId ? 'dependent_update' : 'dependent_create',
      newValue: {
        dependent_id: result.rows[0].id,
        full_name: result.rows[0].full_name,
        identification_type: result.rows[0].identification_type,
      },
      userId: user.id,
    });
    return result.rows[0];
  });
}

export async function removeDependent(employeeId, dependentId, user) {
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    const result = await client.query(
      `UPDATE employee_dependents SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1 AND employee_id = $2 RETURNING *`,
      [dependentId, employeeId],
    );
    if (!result.rows[0]) throw httpError(404, 'Dependente não encontrado.');
    await logAudit(client, {
      entityType: 'employee',
      entityId: employeeId,
      action: 'dependent_remove',
      newValue: { dependent_id: dependentId },
      userId: user.id,
    });
  });
}

function assertFile(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError(400, 'Arquivo obrigatório.');
  if (buffer.length > maxUploadBytes) throw httpError(400, 'Arquivo acima do limite permitido.');
  if (!allowedMimeTypes.has(mimeType)) throw httpError(400, 'Tipo de arquivo não permitido.');
  if (mimeType === 'application/pdf' && buffer.subarray(0, 4).toString() !== '%PDF') throw httpError(400, 'PDF inválido.');
  if (mimeType === 'image/png' && buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw httpError(400, 'PNG inválido.');
  if (mimeType === 'image/jpeg' && !(buffer[0] === 0xff && buffer[1] === 0xd8)) throw httpError(400, 'JPEG inválido.');
}

export async function listDocuments(employeeId) {
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    const result = await client.query(
      `SELECT id, employee_id, dependent_id, document_type, original_name, mime_type, size_bytes, uploaded_by, created_at
       FROM employee_documents
       WHERE employee_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC`,
      [employeeId],
    );
    return result.rows;
  });
}

export async function uploadDocument(employeeId, metadata, buffer, user) {
  const mimeType = metadata.mimeType;
  assertFile(buffer, mimeType);
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    if (metadata.dependentId) {
      const dependent = await client.query('SELECT id FROM employee_dependents WHERE id = $1 AND employee_id = $2 AND is_active = TRUE', [metadata.dependentId, employeeId]);
      if (!dependent.rows[0]) throw httpError(400, 'Dependente inválido para este funcionário.');
    }
    const docId = metadata.id || null;
    const idResult = docId ? { rows: [{ id: docId }] } : await client.query('SELECT gen_random_uuid() AS id');
    const documentId = idResult.rows[0].id;
    const extension = mimeType === 'application/pdf' ? '.pdf' : mimeType === 'image/png' ? '.png' : '.jpg';
    const storedName = `${documentId}-${Date.now()}${extension}`;
    const employeeDir = path.join(uploadRoot, employeeId);
    await fs.mkdir(employeeDir, { recursive: true });
    const fullPath = path.join(employeeDir, storedName);
    await fs.writeFile(fullPath, buffer, { mode: 0o600 });
    const relativePath = path.relative(projectRoot, fullPath).replace(/\\/g, '/');
    const inserted = await client.query(
      `INSERT INTO employee_documents (id, employee_id, dependent_id, document_type, original_name, stored_name, file_path, mime_type, size_bytes, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, employee_id, dependent_id, document_type, original_name, mime_type, size_bytes, uploaded_by, created_at`,
      [documentId, employeeId, metadata.dependentId || null, metadata.documentType, metadata.originalName, storedName, relativePath, mimeType, buffer.length, user.id],
    );
    await logAudit(client, {
      entityType: 'employee',
      entityId: employeeId,
      action: 'document_upload',
      newValue: { document_id: documentId, document_type: metadata.documentType, original_name: metadata.originalName },
      userId: user.id,
    });
    return inserted.rows[0];
  });
}

export async function getDocument(employeeId, documentId) {
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    const result = await client.query(
      `SELECT id, employee_id, document_type, original_name, file_path, mime_type
       FROM employee_documents
       WHERE id = $1 AND employee_id = $2 AND deleted_at IS NULL`,
      [documentId, employeeId],
    );
    if (!result.rows[0]) throw httpError(404, 'Documento não encontrado.');
    const fullPath = path.resolve(projectRoot, result.rows[0].file_path);
    if (!fullPath.startsWith(uploadRoot)) throw httpError(400, 'Documento inválido.');
    return { ...result.rows[0], fullPath };
  });
}

export async function removeDocument(employeeId, documentId, user) {
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    const result = await client.query(
      `UPDATE employee_documents SET deleted_at = NOW(), deleted_by = $1
       WHERE id = $2 AND employee_id = $3 AND deleted_at IS NULL
       RETURNING id, document_type, original_name`,
      [user.id, documentId, employeeId],
    );
    if (!result.rows[0]) throw httpError(404, 'Documento não encontrado.');
    await logAudit(client, {
      entityType: 'employee',
      entityId: employeeId,
      action: 'document_remove',
      newValue: { document_id: documentId, document_type: result.rows[0].document_type },
      userId: user.id,
    });
  });
}

export function dependentFirstName(fullName) {
  return String(fullName || '').trim().split(/\s+/).find(Boolean) || 'Dependente';
}

export function getDependentPendingItems(dependent, hasDocument) {
  const firstName = dependentFirstName(dependent.full_name);
  const missing = [];
  if (!isFilled(dependent.full_name)) {
    missing.push(pendingItem('dependent:full_name', 'Nome do dependente', 'Dependente - Nome pendente'));
  }
  if (!isFilled(dependent.relationship)) {
    missing.push(pendingItem('dependent:relationship', 'Parentesco de dependente', `${firstName} - Parentesco pendente`));
  }
  if (!isFilled(dependent.birth_date)) {
    missing.push(pendingItem('dependent:birth_date', 'Data de nascimento de dependente', `${firstName} - Data de nascimento pendente`));
  }
  if (!isFilled(dependent.identification_number)) {
    const identificationLabel = dependent.identification_type === 'matricula' ? 'Matrícula' : 'CPF';
    missing.push(pendingItem('dependent:identification', 'Identificação de dependente', `${firstName} - ${identificationLabel} pendente`));
  } else if (dependent.identification_type === 'cpf' && !isValidCpf(dependent.identification_number)) {
    missing.push(pendingItem('dependent:invalid_cpf', 'CPF inválido de dependente', `${firstName} - CPF inválido`));
  }
  if (!hasDocument) {
    missing.push(pendingItem('dependent:document', 'Documento de dependente', `${firstName} - Documento pendente`));
  }
  return missing;
}

export function buildEmployeePendingReportRow(employee, documentTypes, dependents, documentedDependents) {
  const pendencies = getCompleteProfileMissingItems(employee, documentTypes);
  for (const dependent of dependents) {
    pendencies.push(...getDependentPendingItems(dependent, documentedDependents.has(dependent.id)));
  }
  return {
    id: employee.id,
    full_name: employee.full_name,
    job_title: employee.job_title,
    sector_name: employee.sector_name,
    pendencies,
    pending_count: pendencies.length,
    warnings: dependents.length === 0 ? [{ ...DEPENDENTS_NOT_REGISTERED_WARNING }] : [],
  };
}

export async function getEmployeeIncompleteRegistrationReport(employeeId) {
  return transaction(async (client) => {
    const employee = await fetchEmployee(client, employeeId);
    const documentsResult = await client.query(
      `SELECT dependent_id, document_type
       FROM employee_documents
       WHERE employee_id = $1 AND deleted_at IS NULL`,
      [employeeId],
    );
    const dependentsResult = await client.query(
      `SELECT *
       FROM employee_dependents
       WHERE employee_id = $1 AND is_active = TRUE
       ORDER BY full_name`,
      [employeeId],
    );
    const documentTypes = documentsResult.rows
      .filter((document) => !document.dependent_id)
      .map((document) => document.document_type);
    const documentedDependents = new Set(
      documentsResult.rows.filter((document) => document.dependent_id).map((document) => document.dependent_id),
    );
    return buildEmployeePendingReportRow(employee, documentTypes, dependentsResult.rows, documentedDependents);
  });
}

export async function getIncompleteRegistrationReport() {
  return transaction(async (client) => {
    const employeesResult = await client.query(
      `SELECT e.*, s.name AS sector_name
       FROM employees e
       LEFT JOIN sectors s ON s.id = e.sector_id
       WHERE e.deleted_at IS NULL
       ORDER BY e.full_name`,
    );
    const documentsResult = await client.query(
      `SELECT employee_id, dependent_id, document_type
       FROM employee_documents
       WHERE deleted_at IS NULL`,
    );
    const dependentsResult = await client.query(
      `SELECT *
       FROM employee_dependents
       WHERE is_active = TRUE
       ORDER BY full_name`,
    );

    const documentsByEmployee = new Map();
    const documentedDependents = new Set();
    for (const document of documentsResult.rows) {
      if (document.dependent_id) documentedDependents.add(document.dependent_id);
      if (!document.dependent_id) {
        const current = documentsByEmployee.get(document.employee_id) || [];
        current.push(document.document_type);
        documentsByEmployee.set(document.employee_id, current);
      }
    }

    const dependentsByEmployee = new Map();
    for (const dependent of dependentsResult.rows) {
      const current = dependentsByEmployee.get(dependent.employee_id) || [];
      current.push(dependent);
      dependentsByEmployee.set(dependent.employee_id, current);
    }

    return employeesResult.rows.map((employee) => buildEmployeePendingReportRow(
      employee,
      documentsByEmployee.get(employee.id) || [],
      dependentsByEmployee.get(employee.id) || [],
      documentedDependents,
    )).filter((employee) => employee.pendencies.length > 0);
  });
}

export async function getPrintData(employeeId, user) {
  return transaction(async (client) => {
    const employee = await fetchEmployee(client, employeeId);
    if (!employee.profile_completed) {
      throw httpError(400, 'Complete a ficha cadastral antes de gerar a versão oficial.');
    }
    const dependents = await client.query('SELECT * FROM employee_dependents WHERE employee_id = $1 AND is_active = TRUE ORDER BY full_name', [employeeId]);
    await logAudit(client, {
      entityType: 'employee',
      entityId: employeeId,
      action: 'profile_print',
      newValue: { printed: true },
      userId: user.id,
    });
    return { employee: redactEmployee(employee, user), dependents: dependents.rows };
  });
}

export async function listEmployeeAudit(employeeId) {
  return transaction(async (client) => {
    await fetchEmployee(client, employeeId);
    const result = await client.query(
      `SELECT a.*, u.name AS user_name
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.entity_type = 'employee' AND a.entity_id = $1
       ORDER BY a.created_at DESC
       LIMIT 100`,
      [employeeId],
    );
    return result.rows;
  });
}
