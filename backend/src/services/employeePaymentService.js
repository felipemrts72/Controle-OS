import { query, transaction } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';
import { logAudit } from './auditService.js';
import { hasPermission } from './permissionService.js';

const summary = `id, version, created_at, created_by, updated_at, updated_by, finalized_at, finalized_by,
  reference, jsonb_array_length(items) AS employee_count, total_cents`;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function paymentItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 1000) {
    throw httpError(400, 'Informe de 1 a 1.000 funcionários.');
  }
  const ids = new Set();
  return items.map((item) => {
    if (typeof item?.employee_id !== 'string' || !uuid.test(item.employee_id)
      || !Number.isSafeInteger(item.amount_cents) || item.amount_cents <= 0 || item.amount_cents > 999999999999) {
      throw httpError(400, 'Informe um funcionário e um valor positivo com até duas casas decimais.');
    }
    const employee_id = item.employee_id.toLowerCase();
    if (ids.has(employee_id)) throw httpError(400, 'Funcionário duplicado na relação.');
    ids.add(employee_id);
    return { employee_id, amount_cents: item.amount_cents };
  });
}

function decorate(payment, confirmations = []) {
  const paid = new Map(confirmations.filter(row=>row.paid_at).map(row=>[row.employee_id,row]));
  const items=payment.items?.map(row=>({...row,paid_at:paid.get(row.employee_id)?.paid_at||null,paid_by:paid.get(row.employee_id)?.paid_by||null}));
  const paid_count=items?.filter(row=>row.paid_at).length||0;
  const paid_cents=items?.reduce((sum,row)=>sum+(row.paid_at?row.amount_cents:0),0)||0;
  const legacy=!!payment.finalized_at&&!confirmations.length;
  const status=payment.finalized_at?'Finalizado':!paid_count?'Aguardando pagamento':paid_count===items.length?'Pago — aguardando finalização':'Parcialmente pago';
  return {...payment,items,paid_count,paid_cents,pending_count:items.length-paid_count,pending_cents:payment.total_cents-paid_cents,status,legacy_confirmation_unknown:legacy};
}
async function confirmations(client,id) {
  return (await client.query('SELECT employee_id,paid_at,paid_by FROM employee_payment_confirmations WHERE payment_id=$1',[id])).rows;
}
export async function listPayments() {
  const rows=(await query(`SELECT ${summary},items FROM employee_payments ORDER BY id DESC`)).rows;
  if(!rows.length)return [];
  const paid=(await query('SELECT payment_id,employee_id,paid_at,paid_by FROM employee_payment_confirmations WHERE payment_id=ANY($1::int[])',[rows.map(row=>row.id)])).rows;
  return rows.map(row=>decorate(row,paid.filter(item=>item.payment_id===row.id)));
}

export async function paymentEmployees() {
  return (await query(`SELECT e.id,e.full_name,e.job_title,s.name sector_name,e.pix_key,e.pix_key_type FROM employees e LEFT JOIN sectors s ON s.id=e.sector_id
    WHERE e.deleted_at IS NULL AND e.employment_status = 'ativo' ORDER BY e.full_name,e.id`)).rows;
}

async function loadPayment(client, id, lock = false) {
  if (!/^\d{1,10}$/.test(id) || Number(id) > 2147483647) throw httpError(404, 'Relação não encontrada.');
  const payment = (await client.query(`SELECT ${summary}, items,audit_id FROM employee_payments
    WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id])).rows[0];
  if (!payment) throw httpError(404, 'Relação não encontrada.');
  return payment;
}

async function snapshot(client, items, { lock = false, allowInactive = false } = {}) {
  const { rows } = await client.query(`SELECT e.id,e.full_name,e.job_title,s.name sector_name,e.pix_key,e.pix_key_type
    FROM employees e LEFT JOIN sectors s ON s.id=e.sector_id WHERE e.id = ANY($1::uuid[]) AND e.deleted_at IS NULL AND e.employment_status = 'ativo'
    ORDER BY e.id ${lock ? 'FOR SHARE OF e' : ''}`, [items.map(({ employee_id }) => employee_id)]);
  const employees = new Map(rows.map((row) => [row.id, row]));
  return items.map(({ employee_id, amount_cents, full_name, job_title, sector_name, pix_key, pix_key_type }) => {
    const employee = employees.get(employee_id);
    if (!employee && !allowInactive) throw httpError(409, 'Remova os funcionários que não estão mais ativos.');
    return {
      employee_id, amount_cents,job_title:employee?employee.job_title:job_title??null,sector_name:employee?employee.sector_name:sector_name??null,pix_key_type:employee?employee.pix_key_type:pix_key_type??null,
      full_name: employee?.full_name ?? full_name,
      pix_key: employee?employee.pix_key:pix_key??null,
    };
  });
}

export async function getPayment(id) {
  return transaction(async (client) => {
    const payment = await loadPayment(client, id);
    return decorate(payment,await confirmations(client,id));
  });
}

function checkVersion(payment, version) {
  if (payment.version !== version) throw httpError(409, 'A relação mudou. Reabra o rascunho e confira os dados.');
}

async function audit(client, payment, action, userId) {
  await logAudit(client, {
    entityType: 'employee_payment', entityId: payment.audit_id, action, userId,
    newValue: { version: payment.version, employee_count: payment.employee_count, total_cents: payment.total_cents },
  });
}

export async function savePayment(id, body, userId) {
  const input = paymentItems(body?.items);
  const reference=String(body?.reference||'').trim();
  if(reference.length>160)throw httpError(400,'Referência muito longa.');
  const total = input.reduce((sum, row) => sum + row.amount_cents, 0);
  return transaction(async (client) => {
    if (id) {
      const current = await loadPayment(client, id, true);
      if (current.finalized_at) throw httpError(409, 'A relação já foi finalizada.');
      checkVersion(current, body.version);
      const paid=await confirmations(client,id);
      for(const confirmation of paid.filter(row=>row.paid_at)){
        const old=current.items.find(row=>row.employee_id===confirmation.employee_id);
        const next=input.find(row=>row.employee_id===confirmation.employee_id);
        if(!next||next.amount_cents!==old?.amount_cents)throw httpError(409,'Um funcionário pago não pode ser removido nem ter o valor alterado. Corrija a marcação com auditoria primeiro.');
      }
    }
    const values = [JSON.stringify(await snapshot(client, input, { lock: true })), total,reference||null];
    const { rows: [payment] } = id
      ? await client.query(`UPDATE employee_payments SET items = $1, total_cents = $2, reference=$3,version = version + 1,
          updated_at = NOW(), updated_by = $5
          WHERE id = $4 RETURNING ${summary}, items, audit_id`, [...values,id,userId])
      : await client.query(`INSERT INTO employee_payments (items,total_cents,reference,created_by)
          VALUES ($1,$2,$3,$4) RETURNING ${summary}, items, audit_id`, [...values,userId]);
    await audit(client, payment, id ? 'update_draft' : 'create_draft', userId);
    delete payment.audit_id;
    return decorate(payment,id?await confirmations(client,id):[]);
  });
}

export async function finalizePayment(id, version, userId) {
  return transaction(async (client) => {
    const current = await loadPayment(client, id, true);
    if (current.finalized_at && current.version === version + 1) return decorate(current,await confirmations(client,id));
    if (current.finalized_at) throw httpError(409, 'A relação já foi finalizada.');
    checkVersion(current, version);
    const paid=await confirmations(client,id);
    const pending=current.items.filter(row=>!paid.some(item=>item.employee_id===row.employee_id&&item.paid_at));
    if(pending.length)throw httpError(409,`Ainda há ${pending.length} funcionário(s) pendente(s).`);
    const items = await snapshot(client, current.items, { lock: true });
    if (items.some((row) => !row.pix_key?.trim())) throw httpError(409, 'Cadastre as chaves Pix pendentes antes de finalizar.');
    if (items.some((row, index) => row.pix_key !== current.items[index].pix_key || row.full_name !== current.items[index].full_name)) {
      throw httpError(409, 'O cadastro de um funcionário mudou. Salve o rascunho e confira a relação novamente.');
    }
    const { rows: [payment] } = await client.query(`UPDATE employee_payments
      SET finalized_at = NOW(), finalized_by = $2, version = version + 1
      WHERE id = $1 RETURNING ${summary}, items, audit_id`, [id, userId]);
    await audit(client, payment, 'finalize', userId);
    delete payment.audit_id;
    return decorate(payment,paid);
  });
}

export async function setEmployeePaid(id,employeeId,body,user) {
  if(!uuid.test(employeeId))throw httpError(400,'Funcionário inválido.');
  return transaction(async client=>{
    const payment=await loadPayment(client,id,true);
    checkVersion(payment,body.version);
    if(!payment.items.some(row=>row.employee_id===employeeId))throw httpError(404,'Funcionário fora da relação.');
    const current=(await client.query('SELECT * FROM employee_payment_confirmations WHERE payment_id=$1 AND employee_id=$2 FOR UPDATE',[id,employeeId])).rows[0];
    if(body.paid===true){
      if(payment.finalized_at)throw httpError(409,'Relação finalizada.');
      if(current?.paid_at)throw httpError(409,'Pagamento já marcado.');
      await client.query(`INSERT INTO employee_payment_confirmations(payment_id,employee_id,paid_at,paid_by) VALUES($1,$2,now(),$3)
       ON CONFLICT(payment_id,employee_id) DO UPDATE SET paid_at=EXCLUDED.paid_at,paid_by=EXCLUDED.paid_by,updated_at=now()`,[id,employeeId,user.id]);
      await logAudit(client,{entityType:'employee_payment',entityId:payment.audit_id,action:'employee_paid',userId:user.id,newValue:{employee_id:employeeId}});
    }else if(body.paid===false){
      if(!current?.paid_at)throw httpError(409,'Pagamento não está marcado.');
      if(payment.finalized_at&&!hasPermission(user,'employees.payments.correct_finalized'))throw httpError(403,'Correção administrativa necessária.');
      const reason=String(body.reason||'').trim();if(!reason)throw httpError(400,'Informe o motivo da correção.');
      await client.query('INSERT INTO employee_payment_corrections(payment_id,employee_id,previous_paid_at,previous_paid_by,corrected_by,reason) VALUES($1,$2,$3,$4,$5,$6)',[id,employeeId,current.paid_at,current.paid_by,user.id,reason]);
      await client.query('UPDATE employee_payment_confirmations SET paid_at=NULL,paid_by=NULL,updated_at=now() WHERE payment_id=$1 AND employee_id=$2',[id,employeeId]);
      await logAudit(client,{entityType:'employee_payment',entityId:payment.audit_id,action:'employee_payment_corrected',userId:user.id,newValue:{employee_id:employeeId,reason}});
    }else throw httpError(400,'Situação inválida.');
    await client.query('UPDATE employee_payments SET version=version+1,updated_at=now(),updated_by=$2 WHERE id=$1',[id,user.id]);
    return decorate(await loadPayment(client,id),await confirmations(client,id));
  });
}
