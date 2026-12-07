import { transaction, query } from '../database/pool.js';
import { check, uuid } from './saleHub.js';
import { validDate, localDay } from '../../../shared/calendar.js';
import { moneyCents, decimalMoney, validPaymentCode, paymentMethods, pixKeyTypes } from '../../../shared/finance.js';
import { account, eventData, insertSeries } from './calendarService.js';
import { getUserPermissions, hasPermission } from './permissionService.js';

export async function financeAudit(db, id, kind, user, before, after, reason = null) {
  await db.query('INSERT INTO finance_audit(entity_id,kind,actor,before_data,after_data,reason) VALUES($1,$2,$3,$4,$5,$6)',
    [id,kind,user.id,before,after,reason]);
}

export async function syncPayableCalendar(db, id) {
  const p = (await db.query('SELECT *,due_on::text FROM finance_payable_balances WHERE id=$1', [id])).rows[0];
  if (!p) return;
  if (p.calendar_series_id) {
    await db.query('UPDATE calendar_exceptions SET cancelled=true WHERE series_id=$1', [p.calendar_series_id]);
    await db.query('UPDATE calendar_series SET stops=starts-1 WHERE id=$1', [p.calendar_series_id]);
  }
  if (!p.calendar_enabled || !p.due_on || p.cancelled_at) return;
  await account(db, p.responsible);
  await db.query('SELECT owner_id FROM calendar_accounts WHERE owner_id=$1 FOR UPDATE', [p.responsible]);
  const category = (await db.query(`INSERT INTO calendar_categories(owner_id,name,color) VALUES($1,'Financeiro — Contas a pagar','#3b728b')
    ON CONFLICT(owner_id,name) DO UPDATE SET archived=false RETURNING id`, [p.responsible])).rows[0];
  const payload = await eventData(db,p.responsible,{
    title:p.description.slice(0,180)+' · R$ '+p.balance,
    date:p.due_on,type:'Tarefa',category:category.id,reminders:Number(p.balance)>0?p.reminders:[],
    reminderTime:String(p.reminder_time).slice(0,5),
    description:[p.beneficiary_name,p.invoice_number&&'NF '+p.invoice_number,p.installment&&'Parcela '+p.installment,p.method,p.pix_key&&'Pix: '+p.pix_key,p.pix_copy_paste&&'Pix Copia e Cola: '+p.pix_copy_paste,p.barcode&&'Linha digitável: '+p.barcode,'Abrir conta a pagar: /financeiro/pagar?conta='+p.id].filter(Boolean).join('\n'),
  });
  payload.financePayableId = p.id;
  payload.finance = {beneficiary:p.beneficiary_name,invoice:p.invoice_number,installment:p.installment,amount:p.amount,balance:p.balance,method:p.method,pixKey:p.pix_key,pixCopyPaste:p.pix_copy_paste,barcode:p.barcode};
  if (!p.calendar_series_id) {
    const series=await insertSeries(db,p.responsible,payload);
    p.calendar_series_id=series.id;
    await db.query('UPDATE finance_payables SET calendar_series_id=$2 WHERE id=$1',[id,series.id]);
  } else {
    const old=(await db.query('SELECT owner_id FROM calendar_series WHERE id=$1',[p.calendar_series_id])).rows[0];
    check(old.owner_id===p.responsible,'O responsável de uma conta com calendário deve ser mantido.');
    await db.query('UPDATE calendar_series SET starts=$2,stops=$2,payload=$3 WHERE id=$1',[p.calendar_series_id,p.due_on,payload]);
  }
  await db.query(`INSERT INTO calendar_exceptions(owner_id,series_id,original,effective_date,cancelled,completed_at)
    VALUES($1,$2,$3,$3,false,CASE WHEN $4 THEN now() END)
    ON CONFLICT(owner_id,series_id,original) DO UPDATE SET cancelled=false,effective_date=EXCLUDED.effective_date,completed_at=EXCLUDED.completed_at`,
    [p.responsible,p.calendar_series_id,p.due_on,Number(p.balance)===0]);
}

export async function savePayable(db, id, body, user) {
  if(id)await db.query('SELECT id FROM finance_payables WHERE id=$1 FOR UPDATE',[id]);
  const old=id?(await db.query('SELECT * FROM finance_payable_balances WHERE id=$1',[id])).rows[0]:null;
  if(id)check(old&&!old.cancelled_at,'Conta indisponível.',409);
  if(old)check(body.version===old.version,'A conta mudou. Atualize a página.',409);
  const amount=moneyCents(body.amount);
  check(amount>0&&(!old||amount>=moneyCents(old.settled)),'Valor inválido ou inferior ao valor já pago.');
  check(typeof body.description==='string'&&body.description.trim()&&body.description.length<=250,'Informe a descrição.');
  check(validDate(body.due_on),'Informe um vencimento válido.');
  check(!body.issued_on||validDate(body.issued_on),'Data de emissão inválida.');
  const responsible=body.responsible||user.id;
  check(uuid(responsible),'Responsável inválido.');
  const permissions=await getUserPermissions(responsible);
  check(permissions.includes('finance.view'),'O responsável precisa ter acesso ao financeiro.');
  if(old?.calendar_series_id)check(responsible===old.responsible,'Mantenha o responsável da conta vinculada ao calendário.');
  const prefs=(await db.query('SELECT *,reminder_time::text FROM finance_preferences WHERE owner_id=$1',[user.id])).rows[0];
  if(!old&&prefs)body={...prefs,...body};
  const reminders=body.reminders||[7200,2880,0];
  check(Array.isArray(reminders)&&reminders.length<=10&&reminders.every(n=>Number.isInteger(n)&&n>=0&&n<=525600),'Lembretes inválidos.');
  body={...body,reminder_time:String(body.reminder_time||'09:00').slice(0,5)};
  check(/^([01]\d|2[0-3]):[0-5]\d$/.test(body.reminder_time||'09:00'),'Horário de lembrete inválido.');
  for(const [key,max] of Object.entries({notes:2000,barcode:60,method:40,beneficiary_name:180,invoice_number:60,pix_key_type:30,pix_key:180,pix_beneficiary:180,pix_institution:180,pix_copy_paste:2000}))check(!body[key]||typeof body[key]==='string'&&body[key].length<=max,'Revise '+key+'.');
  check(!body.method||paymentMethods.includes(body.method),'Forma de pagamento inválida.');
  check(!body.pix_key_type||pixKeyTypes.includes(body.pix_key_type),'Tipo de chave Pix inválido.');
  check(!body.barcode||validPaymentCode(body.barcode),'Linha digitável inválida.');
  const values=[body.description.trim(),decimalMoney(amount),body.due_on,body.issued_on||null,body.supplier_id||null,body.category_id||null,responsible,body.method||null,body.barcode||null,body.notes||null,body.calendar_enabled!==false,JSON.stringify(reminders),body.reminder_time||'09:00',body.beneficiary_name||null,body.invoice_number||null,body.pix_key_type||null,body.pix_key||null,body.pix_beneficiary||null,body.pix_institution||null,body.pix_copy_paste||null,body.amount_confirmed!==false];
  let saved;
  if(old){
    saved=(await db.query(`UPDATE finance_payables SET description=$1,amount=$2,due_on=$3,issued_on=$4,supplier_id=$5,category_id=$6,responsible=$7,method=$8,barcode=$9,notes=$10,calendar_enabled=$11,reminders=$12,reminder_time=$13,beneficiary_name=$14,invoice_number=$15,pix_key_type=$16,pix_key=$17,pix_beneficiary=$18,pix_institution=$19,pix_copy_paste=$20,amount_confirmed=$21,version=version+1 WHERE id=$22 RETURNING *`,[...values,id])).rows[0];
  }else{
    saved=(await db.query(`INSERT INTO finance_payables(description,amount,due_on,issued_on,supplier_id,category_id,responsible,method,barcode,notes,calendar_enabled,reminders,reminder_time,beneficiary_name,invoice_number,pix_key_type,pix_key,pix_beneficiary,pix_institution,pix_copy_paste,amount_confirmed,actor,invoice_id,installment,group_id,recurrence_id,occurrence_on)
      VALUES(${Array.from({length:27},(_,i)=>'$'+(i+1)).join(',')}) RETURNING *`,[...values,user.id,body.invoice_id||null,body.installment||null,body.group_id||null,body.recurrence_id||null,body.occurrence_on||null])).rows[0];
  }
  await financeAudit(db,saved.id,old?'payable_edited':'payable_created',user,old,saved);
  await syncPayableCalendar(db,saved.id);
  return saved;
}

export function recordPayment(id,b,user){return transaction(async db=>{
  check(uuid(b.key),'Identificador inválido.');
  await db.query('SELECT id FROM finance_payables WHERE id=$1 FOR UPDATE',[id]);
  const p=(await db.query('SELECT * FROM finance_payable_balances WHERE id=$1',[id])).rows[0];
  check(p&&!p.cancelled_at,'Conta indisponível.',409);
  check(p.amount_confirmed,'Confirme o valor previsto antes de registrar o pagamento.');
  const values=['principal','interest','fine','discount'].map(k=>moneyCents(b[k]??0));
  check(values.every(n=>n!==null)&&values[0]>0,'Confira os valores do pagamento.');
  const [principal,interest,fine,discount]=values,paid=principal+interest+fine-discount;
  check(paid>=0,'Desconto superior ao pagamento.');
  check(validDate(b.paid_on)&&b.paid_on<=localDay('America/Cuiaba'),'Data do pagamento inválida.');
  check(typeof b.method==='string'&&b.method.length>0&&b.method.length<=40,'Informe a forma de pagamento.');
  const previous=(await db.query('SELECT * FROM finance_payments WHERE id=$1',[b.key])).rows[0];
  if(previous){check(previous.payable_id===id&&['principal','interest','fine','discount'].every((k,i)=>moneyCents(previous[k])===values[i])&&previous.method===b.method&&(previous.account_id||null)===(b.account_id||null)&&(previous.notes||null)===(b.notes||null)&&String(previous.paid_on instanceof Date?previous.paid_on.toISOString():previous.paid_on).slice(0,10)===b.paid_on&&previous.actor===user.id,'Identificador já utilizado.',409);return previous}
  check(principal<=moneyCents(p.balance),'Pagamento superior ao saldo.',409);
  if(b.account_id)check((await db.query('SELECT 1 FROM finance_accounts WHERE id=$1 AND active',[b.account_id])).rowCount,'Conta bancária indisponível.');
  const result=(await db.query(`INSERT INTO finance_payments(id,payable_id,principal,paid,interest,fine,discount,paid_on,method,account_id,notes,actor)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,[b.key,id,decimalMoney(principal),decimalMoney(paid),decimalMoney(interest),decimalMoney(fine),decimalMoney(discount),b.paid_on,b.method,b.account_id||null,b.notes||null,user.id])).rows[0];
  await financeAudit(db,id,'payment_registered',user,null,result);
  await syncPayableCalendar(db,id);return result;
})}

function occurrenceDate(series, index) {
  const start = new Date(series.starts.slice(0,10)+'T12:00:00Z');
  const date = new Date(start);
  if(series.frequency==='weekly')date.setUTCDate(start.getUTCDate()+index*7);
  if(series.frequency==='fortnightly')date.setUTCDate(start.getUTCDate()+index*14);
  if(series.frequency==='custom')date.setUTCDate(start.getUTCDate()+index*series.interval_days);
  if(series.frequency==='monthly'||series.frequency==='yearly'){
    date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+index*(series.frequency==='yearly'?12:1));
    const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(series.last_day?last:Math.min(series.due_day||start.getUTCDate(),last));
  }
  const original=date.toISOString().slice(0,10);
  if(series.business_day!=='none')while([0,6].includes(date.getUTCDay()))date.setUTCDate(date.getUTCDate()+(series.business_day==='previous'?-1:1));
  return {original,due:date.toISOString().slice(0,10)};
}

export async function materializeRecurrences(db) {
  const series=(await db.query('SELECT *,starts::text,ends::text FROM finance_recurrences WHERE active')).rows;
  const horizon=new Date();horizon.setUTCMonth(horizon.getUTCMonth()+12);
  const limit=horizon.toISOString().slice(0,10);
  for(const item of series){
    for(let i=0;i<Math.min(item.occurrence_limit||120,120);i++){
      const {original,due}=occurrenceDate(item,i);
      if(original>limit||item.ends&&original>item.ends.slice(0,10))break;
      const exists=await db.query('SELECT id FROM finance_payables WHERE recurrence_id=$1 AND occurrence_on=$2',[item.id,original]);
      if(exists.rowCount)continue;
      await savePayable(db,null,{...item,amount:item.amount,issued_on:null,due_on:due,recurrence_id:item.id,occurrence_on:original,calendar_enabled:true}, {id:item.responsible});
    }
  }
}
