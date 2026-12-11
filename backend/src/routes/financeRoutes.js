import {financeBankRoutes} from './financeBankRoutes.js';
import express from 'express';
import { hasPermission } from '../services/permissionService.js';
import { createHash } from 'node:crypto';
import { authenticate, requirePermission } from '../middlewares/authMiddleware.js';
import { query, transaction } from '../database/pool.js';
import { check, uuid } from '../services/saleHub.js';
import { parseInvoiceXml } from '../services/financeXmlService.js';
import { financeAudit, savePayable, recordPayment, syncPayableCalendar, materializeRecurrences } from '../services/financePayables.js';
import { moneyCents } from '../../../shared/finance.js';
import { verifyVacationFile } from '../services/vacationDocumentService.js';

export const financeRoutes=express.Router();
financeRoutes.use(authenticate,requirePermission('finance.view'));
financeRoutes.use(financeBankRoutes);
const run=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req)).then(result=>res.json(result)).catch(next);
const permit=key=>requirePermission('finance.'+key);
financeRoutes.get('/preferences',run(async req=>(await query('SELECT *,reminder_time::text FROM finance_preferences WHERE owner_id=$1',[req.user.id])).rows[0]||{reminders:[7200,2880,0],reminder_time:'09:00',calendar_enabled:true}));
financeRoutes.put('/preferences',run(async req=>{
 const b=req.body;check(Array.isArray(b.reminders)&&b.reminders.length<=10&&b.reminders.every(x=>Number.isInteger(x)&&x>=0&&x<=525600),'Lembretes inválidos.');
 check(/^([01]\d|2[0-3]):[0-5]\d$/.test(b.reminder_time),'Horário inválido.');
 await query('INSERT INTO finance_preferences(owner_id,reminders,reminder_time,calendar_enabled) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id) DO UPDATE SET reminders=EXCLUDED.reminders,reminder_time=EXCLUDED.reminder_time,calendar_enabled=EXCLUDED.calendar_enabled',[req.user.id,JSON.stringify(b.reminders),b.reminder_time,b.calendar_enabled===true]);return {saved:true};
}));
financeRoutes.post('/categories',permit('accounts.manage'),run(req=>transaction(async db=>{
 check(typeof req.body.name==='string'&&req.body.name.trim()&&req.body.name.length<=120,'Informe o nome da categoria.');
 const row=(await db.query('INSERT INTO finance_categories(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET active=true RETURNING *',[req.body.name.trim()])).rows[0];
 await financeAudit(db,row.id,'category_saved',req.user,null,row);return row;
})));

financeRoutes.get('/accounts',permit('accounts.manage'),run(async()=> (await query('SELECT * FROM finance_accounts ORDER BY active DESC,name')).rows));
async function saveAccount(req){return transaction(async db=>{
  const b=req.body;
  for(const field of ['name','institution','beneficiary','tax_id'])check(typeof b[field]==='string'&&b[field].trim()&&b[field].length<=180,'Preencha '+field+'.');
  const tax=b.tax_id.replace(/\D/g,'');check([11,14].includes(tax.length),'CPF ou CNPJ inválido.');
  const fields=['name','institution','beneficiary','tax_id','agency','account_number','account_type','pix_key','pix_key_type','city','active','notes','default_pix','default_boleto','default_manual'];
  const defaults=['default_pix','default_boleto','default_manual'];
  await db.query("SELECT pg_advisory_xact_lock(hashtext('finance-account-defaults'))");
  for(const key of defaults)if(b[key]===true)await db.query('UPDATE finance_accounts SET '+key+'=false WHERE '+key);
  check(b.active!==false||!defaults.some(k=>b[k]),'Uma conta padrão deve estar ativa.');
  const values=fields.map(k=>k==='tax_id'?tax:k==='active'?b[k]!==false:defaults.includes(k)?b[k]===true:b[k]||null);
  let before=null,result;
  if(req.params.id){before=(await db.query('SELECT * FROM finance_accounts WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];check(before,'Conta bancária não encontrada.',404);
    result=(await db.query('UPDATE finance_accounts SET '+fields.map((k,i)=>k+'=$'+(i+1)).join(',')+' WHERE id=$16 RETURNING *',[...values,req.params.id])).rows[0];
  }else result=(await db.query('INSERT INTO finance_accounts('+fields.join(',')+') VALUES('+values.map((_,i)=>'$'+(i+1)).join(',')+') RETURNING *',values)).rows[0];
  await financeAudit(db,result.id,'bank_account_saved',req.user,before,result);return result;
})}
financeRoutes.post('/accounts',permit('accounts.manage'),run(saveAccount));
financeRoutes.put('/accounts/:id',permit('accounts.manage'),run(saveAccount));
financeRoutes.get('/receivables',permit('receivables.view'),requirePermission('commercial.sales.finance'),run(async req=>
  (await query(`SELECT s.id sale_id,s.sale_number,s.customer_name_snapshot,i.installment,
    concat_ws(' · ',NULLIF(i.description,''),CASE i.method WHEN 'bank_slip' THEN 'Boleto' WHEN 'pix' THEN 'Pix' WHEN 'cash' THEN 'Dinheiro' WHEN 'credit_card' THEN 'Cartão de crédito' WHEN 'debit_card' THEN 'Cartão de débito' ELSE NULL END) description,
    i.amount,i.due,i.method,
    c.id charge_id,c.status charge_status,c.external_status charge_external_status,c.failure charge_failure,
    c.payment_data charge_payment_data,
    coalesce(a.received,0) received,i.amount-coalesce(a.received,0) balance,
    CASE WHEN i.amount<=coalesce(a.received,0) THEN 'Recebida' WHEN i.due<(now() AT TIME ZONE 'America/Cuiaba')::date THEN 'Vencida' WHEN coalesce(a.received,0)>0 THEN 'Parcialmente recebida' ELSE 'Pendente' END status
    FROM commercial_sales s JOIN sale_installments i ON i.sale_id=s.id
    LEFT JOIN LATERAL(SELECT id,status,external_status,failure,payment_data FROM finance_charges WHERE sale_id=s.id AND installment=i.installment AND status<>'cancelled' ORDER BY created_at DESC LIMIT 1)c ON true
    LEFT JOIN LATERAL(SELECT sum(x.amount) received FROM sale_allocations x JOIN sale_receipts r ON r.id=x.receipt_id WHERE r.sale_id=s.id AND x.installment=i.installment AND r.reversed_at IS NULL) a ON true
    WHERE s.status='confirmed' ORDER BY i.due NULLS LAST,s.id,i.installment LIMIT 30 OFFSET $1`,[(Math.max(1,parseInt(req.query.page)||1)-1)*30])).rows));
financeRoutes.get('/overview',run(async req=>{
  const payable=(await query(`SELECT coalesce(sum(balance) FILTER(WHERE cancelled_at IS NULL AND amount_confirmed),0) "A pagar",
    coalesce(sum(balance) FILTER(WHERE cancelled_at IS NULL AND amount_confirmed AND due_on=CURRENT_DATE),0) "Vencendo hoje",
    coalesce(sum(balance) FILTER(WHERE cancelled_at IS NULL AND amount_confirmed AND due_on BETWEEN CURRENT_DATE AND CURRENT_DATE+7),0) "Próximos sete dias",
    coalesce(sum(balance) FILTER(WHERE cancelled_at IS NULL AND amount_confirmed AND due_on<CURRENT_DATE),0) "Em atraso" FROM finance_payable_balances`)).rows[0];
  return payable;
}));

financeRoutes.get('/options',run(async()=>({
  suppliers:(await query('SELECT id,legal_name,tax_id FROM suppliers WHERE is_active ORDER BY legal_name LIMIT 500')).rows,
  categories:(await query('SELECT * FROM finance_categories ORDER BY name')).rows,
  accounts:(await query('SELECT * FROM finance_accounts ORDER BY active DESC,name')).rows,
})));
financeRoutes.get('/payables',run(async req=>{
  await transaction(materializeRecurrences);
  const page=Math.max(1,Math.min(100000,parseInt(req.query.page)||1));
  const args=['%'+String(req.query.search||'').slice(0,120)+'%',req.query.status||'',req.query.from||null,req.query.to||null,req.query.method||'',req.query.supplier||'',req.query.category||'',(page-1)*30];
  return (await query(`SELECT p.*,coalesce(s.legal_name,p.beneficiary_name) supplier,c.name category,i.document->>'number' xml_invoice_number,i.document->>'series' invoice_series,i.access_key,d.id boleto_document_id,d.name boleto_document_name,r.id receipt_document_id,r.name receipt_document_name,count(*) OVER() total_count
    FROM finance_payable_balances p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN finance_categories c ON c.id=p.category_id LEFT JOIN finance_invoices i ON i.id=p.invoice_id
    LEFT JOIN LATERAL(SELECT id,name FROM finance_documents WHERE payable_id=p.id AND payment_id IS NULL AND mime='application/pdf' ORDER BY created_at DESC LIMIT 1)d ON true
    LEFT JOIN LATERAL(SELECT id,name FROM finance_documents WHERE payable_id=p.id AND payment_id IS NOT NULL ORDER BY created_at DESC LIMIT 1)r ON true
    WHERE (p.description ILIKE $1 OR s.legal_name ILIKE $1 OR p.beneficiary_name ILIKE $1) AND ($2='' OR p.status=$2)
    AND ($3::date IS NULL OR p.due_on>=$3) AND ($4::date IS NULL OR p.due_on<=$4)
    AND ($5='' OR p.method=$5) AND ($6='' OR p.supplier_id::text=$6 OR p.beneficiary_name=$6) AND ($7='' OR p.category_id::text=$7)
    ORDER BY p.due_on NULLS LAST,p.id LIMIT 30 OFFSET $8`,args)).rows;
}));
financeRoutes.post('/payables',permit('payables.create'),run(req=>transaction(db=>savePayable(db,null,req.body,req.user))));
financeRoutes.post('/payables/installments',permit('payables.create'),run(req=>transaction(async db=>{
 const lines=req.body.installments;
 check(Array.isArray(lines)&&lines.length>=2&&lines.length<=120,'Informe de 2 a 120 parcelas.');
 const total=moneyCents(req.body.amount);
 check(total>0&&lines.every(line=>moneyCents(line.amount)>0)&&lines.reduce((sum,line)=>sum+moneyCents(line.amount),0)===total,'A soma das parcelas deve corresponder ao valor total.');
 const group=(await db.query('SELECT gen_random_uuid() id')).rows[0].id;
 const saved=[];
 for(let i=0;i<lines.length;i++)saved.push(await savePayable(db,null,{...req.body,...lines[i],group_id:group,installment:(i+1)+'/'+lines.length},req.user));
 return {group_id:group,items:saved};
})));
financeRoutes.post('/payables/recurrences',permit('payables.create'),run(req=>transaction(async db=>{
 const b=req.body;
 check(['weekly','fortnightly','monthly','yearly','custom'].includes(b.frequency),'Recorrência inválida.');
 check(moneyCents(b.amount)>0&&typeof b.description==='string'&&b.description.trim(),'Informe descrição e valor.');
 check(/^\d{4}-\d{2}-\d{2}$/.test(b.starts||b.due_on),'Data inicial inválida.');
 check(b.frequency!=='custom'||Number.isInteger(Number(b.interval_days))&&b.interval_days>=1&&b.interval_days<=365,'Intervalo inválido.');
 const keys=['description','supplier_id','beneficiary_name','category_id','responsible','amount','amount_confirmed','method','pix_key_type','pix_key','pix_beneficiary','pix_institution','frequency','interval_days','starts','due_day','last_day','ends','occurrence_limit','business_day'];
 const values=keys.map(k=>k==='responsible'?b[k]||req.user.id:k==='amount_confirmed'?b[k]!==false:k==='last_day'?b[k]===true:k==='starts'?b.starts||b.due_on:k==='business_day'?b.business_day||'none':b[k]||null);
 const item=(await db.query('INSERT INTO finance_recurrences('+keys.join(',')+') VALUES('+keys.map((_,i)=>'$'+(i+1)).join(',')+') RETURNING *',values)).rows[0];
 await materializeRecurrences(db);return item;
})));
financeRoutes.put('/payables/:id',permit('payables.edit'),run(req=>transaction(db=>savePayable(db,req.params.id,req.body,req.user))));
financeRoutes.post('/payables/:id/recurrence-edit',permit('payables.edit'),run(req=>transaction(async db=>{
 await db.query('SELECT id FROM finance_payables WHERE id=$1 FOR UPDATE',[req.params.id]);
 const current=(await db.query('SELECT * FROM finance_payable_balances WHERE id=$1',[req.params.id])).rows[0];
 check(current?.recurrence_id,'Recorrência não encontrada.',404);
 check(['next','future'].includes(req.body.scope),'Escolha o alcance da edição.');
 check(req.body.version===current.version,'A conta mudou. Atualize a página.',409);
 const cutoff=req.body.scope==='next'?current.occurrence_on:new Date().toISOString().slice(0,10);
 await db.query('SELECT id FROM finance_payables WHERE recurrence_id=$1 AND occurrence_on>=$2 ORDER BY occurrence_on FOR UPDATE',[current.recurrence_id,cutoff]);
 const rows=(await db.query('SELECT * FROM finance_payable_balances WHERE recurrence_id=$1 AND occurrence_on>=$2 ORDER BY occurrence_on',[current.recurrence_id,cutoff])).rows;
 const day=x=>x instanceof Date?x.toISOString().slice(0,10):String(x).slice(0,10);
 const changeDays=Math.round((Date.parse(req.body.due_on+'T12:00:00Z')-Date.parse(day(current.due_on)+'T12:00:00Z'))/86400000);
 check(Number.isInteger(changeDays)&&Math.abs(changeDays)<=366,'Vencimento inválido.');
 for(const row of rows){if(Number(row.settled)>0||row.cancelled_at)continue;
  const date=new Date(Date.parse(day(row.due_on)+'T12:00:00Z')+changeDays*86400000).toISOString().slice(0,10);
  await savePayable(db,row.id,{...row,...req.body,barcode:row.id===current.id?req.body.barcode:row.barcode,pix_copy_paste:row.id===current.id?req.body.pix_copy_paste:row.pix_copy_paste,due_on:date,version:row.version},req.user);
 }
 await db.query('UPDATE finance_recurrences SET description=$2,amount=$3,method=$4,pix_key_type=$5,pix_key=$6,pix_beneficiary=$7,pix_institution=$8,amount_confirmed=$9 WHERE id=$1',[current.recurrence_id,req.body.description,req.body.amount,req.body.method||null,req.body.pix_key_type||null,req.body.pix_key||null,req.body.pix_beneficiary||null,req.body.pix_institution||null,req.body.amount_confirmed!==false]);
 return {updated:rows.length};
})));
financeRoutes.get('/payables/:id',run(async req=>{
  check(uuid(req.params.id),'Conta inválida.');
  const p=(await query(`SELECT p.*,coalesce(s.legal_name,p.beneficiary_name) supplier,i.document->>'number' xml_invoice_number,i.document->>'series' invoice_series,i.access_key FROM finance_payable_balances p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN finance_invoices i ON i.id=p.invoice_id WHERE p.id=$1`,[req.params.id])).rows[0];check(p,'Conta não encontrada.',404);
  return {...p,documents:(await query('SELECT id,name,mime,payment_id,created_at FROM finance_documents WHERE payable_id=$1 ORDER BY created_at DESC',[p.id])).rows,payments:(await query('SELECT * FROM finance_payments WHERE payable_id=$1 ORDER BY created_at DESC',[p.id])).rows,
    history:(await query('SELECT a.*,u.name actor_name FROM finance_audit a JOIN users u ON u.id=a.actor WHERE entity_id=$1 ORDER BY created_at DESC LIMIT 100',[p.id])).rows};
}));
financeRoutes.post('/payables/:id/payments',permit('payments.register'),run(req=>recordPayment(req.params.id,req.body,req.user)));
financeRoutes.post('/payables/:id/cancel',permit('payables.edit'),run(req=>transaction(async db=>{
  check(typeof req.body.reason==='string'&&req.body.reason.trim()&&req.body.reason.length<=2000,'Informe o motivo.');
  const old=(await db.query('SELECT * FROM finance_payables WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];check(old,'Conta não encontrada.',404);
  if(old.cancelled_at)return {cancelled:true};
  check(req.body.version===old.version,'A conta mudou. Atualize a página.',409);
  await db.query('UPDATE finance_payables SET cancelled_at=now(),cancelled_by=$2,cancel_reason=$3,version=version+1 WHERE id=$1',[old.id,req.user.id,req.body.reason]);
  await financeAudit(db,old.id,'payable_cancelled',req.user,old,null,req.body.reason);
  await syncPayableCalendar(db,old.id);return {cancelled:true};
})));
financeRoutes.post('/payments/:id/reverse',permit('payments.correct'),run(req=>transaction(async db=>{
  const payment=(await db.query('SELECT * FROM finance_payments WHERE id=$1',[req.params.id])).rows[0];check(payment,'Pagamento não encontrado.',404);
  await db.query('SELECT id FROM finance_payables WHERE id=$1 FOR UPDATE',[payment.payable_id]);
  check(typeof req.body.reason==='string'&&req.body.reason.trim()&&req.body.reason.length<=2000,'Informe o motivo.');
  const updated=await db.query('UPDATE finance_payments SET reversed_at=now(),reversed_by=$2,reason=$3 WHERE id=$1 AND reversed_at IS NULL RETURNING id',[payment.id,req.user.id,req.body.reason]);
  if(updated.rowCount)await financeAudit(db,payment.payable_id,'payment_reversed',req.user,payment,null,req.body.reason);
  await syncPayableCalendar(db,payment.payable_id);return {reversed:true};
})));
financeRoutes.post('/invoices/import',permit('xml.import'),express.raw({type:['application/xml','text/xml','application/octet-stream'],limit:'2mb'}),run(req=>transaction(async db=>{
  const company=(await db.query('SELECT cnpj FROM company_settings WHERE singleton_key')).rows[0];
  const document=parseInvoiceXml(req.body,company?.cnpj);
  const inserted=await db.query(`INSERT INTO finance_invoices(access_key,recipient_tax_id,document,original_xml,sha256,actor)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(recipient_tax_id,access_key) DO NOTHING RETURNING id`,
    [document.accessKey,document.recipient,document,req.body,createHash('sha256').update(req.body).digest('hex'),req.user.id]);
  const id=inserted.rows[0]?.id||(await db.query('SELECT id FROM finance_invoices WHERE recipient_tax_id=$1 AND access_key=$2',[document.recipient,document.accessKey])).rows[0].id;
  if(inserted.rowCount)await financeAudit(db,id,'xml_imported',req.user,null,{accessKey:document.accessKey});
  return {id,duplicate:!inserted.rowCount};
})));
financeRoutes.get('/invoices',permit('xml.import'),run(async()=> (await query('SELECT id,document,status,created_at FROM finance_invoices ORDER BY created_at DESC LIMIT 100')).rows));
financeRoutes.get('/invoices/:id',permit('xml.import'),run(async req=>{
  const row=(await query('SELECT id,document,status,justification FROM finance_invoices WHERE id=$1',[req.params.id])).rows[0];check(row,'Nota não encontrada.',404);return row;
}));
financeRoutes.post('/invoices/:id/confirm',permit('xml.import'),permit('payables.create'),run(req=>transaction(async db=>{
  const n=(await db.query('SELECT * FROM finance_invoices WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];check(n,'Nota não encontrada.',404);
  check(n.status==='review','Nota já confirmada.',409);
  const company=(await db.query('SELECT cnpj FROM company_settings WHERE singleton_key')).rows[0];
  check(String(company?.cnpj||'').replace(/\D/g,'')===n.recipient_tax_id,'Confira o CNPJ destinatário.');
  const reason=String(req.body.justification||'').trim();check(reason.length<=2000,'Justificativa muito longa.');
  if(req.body.without_obligation){check(reason,'Justifique a ausência de obrigação.');}
  else {
    const lines=req.body.lines;check(Array.isArray(lines)&&lines.length>0&&lines.length<=120,'Informe as parcelas.');
    const amounts=lines.map(x=>moneyCents(x.amount));check(amounts.every(x=>x>0),'Valores das parcelas inválidos.');
    check(amounts.reduce((a,b)=>a+b,0)===moneyCents(n.document.total)||reason,'Justifique a diferença entre parcelas e total da nota.');
    let supplier=(await db.query('SELECT id FROM suppliers WHERE tax_id=$1',[n.document.supplier.CNPJ])).rows[0];
    if(!supplier){check(hasPermission(req.user,'suppliers.create'),'Sem permissão para cadastrar fornecedores.',403);check(req.body.create_supplier===true,'Confirme o cadastro do fornecedor.');
      supplier=(await db.query(`INSERT INTO suppliers(person_type,legal_name,trade_name,tax_id) VALUES('legal',$1,$2,$3)
        ON CONFLICT(tax_id) DO UPDATE SET tax_id=EXCLUDED.tax_id RETURNING id`,[n.document.supplier.xNome,n.document.supplier.xFant||null,n.document.supplier.CNPJ])).rows[0];}
    for(let i=0;i<lines.length;i++)await savePayable(db,null,{...lines[i],invoice_id:n.id,supplier_id:supplier.id,invoice_number:n.document.number,installment:String(n.document.installments?.[i]?.number||i+1),description:lines[i].description||n.document.supplier.xNome+' · NF '+n.document.number+' · '+(i+1)+'/'+lines.length},req.user);
    await db.query('UPDATE finance_invoices SET supplier_id=$2 WHERE id=$1',[n.id,supplier.id]);
  }
  await db.query('UPDATE finance_invoices SET status=$2,confirmed_at=now(),justification=$3 WHERE id=$1',[n.id,req.body.without_obligation?'without_obligation':'confirmed',reason||null]);
  await financeAudit(db,n.id,'invoice_confirmed',req.user,null,{without_obligation:!!req.body.without_obligation},reason);return {confirmed:true};
})));

financeRoutes.get('/payables/:id/documents',permit('documents.view'),run(async req=>
 (await query('SELECT id,name,mime,created_at FROM finance_documents WHERE payable_id=$1 ORDER BY created_at DESC',[req.params.id])).rows));
financeRoutes.post('/payables/:id/documents',permit('payables.edit'),express.raw({type:['application/pdf','image/png','image/jpeg'],limit:'10mb'}),run(req=>transaction(async db=>{
 check((await db.query('SELECT id FROM finance_payables WHERE id=$1',[req.params.id])).rowCount,'Conta não encontrada.',404);
 const file=verifyVacationFile(req.body,req.header('content-type'),decodeURIComponent(req.header('x-file-name')||''));
 const result=(await db.query('INSERT INTO finance_documents(payable_id,name,mime,content,sha256,actor) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
 [req.params.id,file.originalName,file.mime,req.body,createHash('sha256').update(req.body).digest('hex'),req.user.id])).rows[0];
 await financeAudit(db,req.params.id,'document_attached',req.user,null,{id:result.id,name:file.originalName});return result;
})));
financeRoutes.post('/payments/:id/documents',permit('payments.register'),express.raw({type:['application/pdf','image/png','image/jpeg'],limit:'10mb'}),run(req=>transaction(async db=>{
 const payment=(await db.query('SELECT payable_id FROM finance_payments WHERE id=$1',[req.params.id])).rows[0];check(payment,'Pagamento não encontrado.',404);
 const file=verifyVacationFile(req.body,req.header('content-type'),decodeURIComponent(req.header('x-file-name')||''));
 const result=(await db.query('INSERT INTO finance_documents(payable_id,payment_id,name,mime,content,sha256,actor) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[payment.payable_id,req.params.id,file.originalName,file.mime,req.body,createHash('sha256').update(req.body).digest('hex'),req.user.id])).rows[0];
 await financeAudit(db,payment.payable_id,'payment_document_attached',req.user,null,{id:result.id,payment_id:req.params.id});return result;
})));
financeRoutes.get('/documents/:id',permit('documents.view'),async(req,res,next)=>{try{
 const d=(await query('SELECT name,mime,content FROM finance_documents WHERE id=$1',[req.params.id])).rows[0];check(d,'Documento não encontrado.',404);
 res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff').set('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(d.name)).type(d.mime).send(d.content);
}catch(e){next(e)}});
financeRoutes.get('/invoices/:id/xml',permit('documents.view'),async(req,res,next)=>{try{
 const d=(await query('SELECT access_key,original_xml FROM finance_invoices WHERE id=$1',[req.params.id])).rows[0];check(d,'Nota não encontrada.',404);
 res.set('Cache-Control','no-store').set('Content-Disposition','attachment; filename="'+d.access_key+'.xml"').type('application/xml').send(d.original_xml);
}catch(e){next(e)}});
