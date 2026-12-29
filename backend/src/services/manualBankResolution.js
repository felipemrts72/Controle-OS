import {transaction} from '../database/pool.js';
import {check,uuid} from './saleHub.js';
import {hasPermission} from './permissionService.js';
import {financeAudit} from './financePayables.js';
import {decryptFinancialSecret} from './financeSecrets.js';
import {canResolveBankManually,manualResolutionDecisions} from '../../../shared/bankManualResolution.js';

export async function resolveBankManually(id,body={},user){
 check(hasPermission(user,'finance.charges.resolve_manual'),'Sem permissão para resolver conferências bancárias manualmente.',403);
 check(uuid(id),'Cobrança inválida.');
 check(Object.hasOwn(manualResolutionDecisions,body.decision),'Selecione a decisão administrativa.');
 check(body.notes===undefined||typeof body.notes==='string','Observações inválidas.');
 const notes=(body.notes||'').trim();check(notes.length<=2000,'Use até 2000 caracteres nas observações.');
 check(body.decision==='keep_pending'||body.confirmed===true,'Confirme a responsabilidade pela conferência manual.');
 return transaction(async db=>{
  const identity=(await db.query('SELECT sale_id,integration_id FROM finance_charges WHERE id=$1',[id])).rows[0];
  check(identity,'Cobrança não encontrada.',404);
  // Same lock as the worker: no in-flight bank response can overwrite this decision.
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['finance:'+identity.integration_id]);
  await db.query('SELECT id FROM commercial_sales WHERE id=$1 FOR UPDATE',[identity.sale_id]);
  const before=(await db.query('SELECT * FROM finance_charges WHERE id=$1 FOR UPDATE',[id])).rows[0];
  check(canResolveBankManually(before),'A cobrança não admite resolução manual. Cobranças ativas devem seguir o cancelamento bancário e pagamentos exigem conferência financeira.',409);
  const receipt=await db.query(`SELECT 1 FROM sale_receipts r LEFT JOIN sale_allocations a ON a.receipt_id=r.id
   WHERE r.sale_id=$1 AND r.reversed_at IS NULL AND (r.id=$2 OR a.installment=$3) LIMIT 1`,[before.sale_id,id,before.installment]);
  check(!receipt.rowCount,'Existe recebimento para esta cobrança ou parcela. Confira o financeiro.',409);
  const events=(await db.query('SELECT payload FROM finance_bank_events WHERE integration_id=$1',[before.integration_id])).rows;
  for(const event of events){
   const payment=decryptFinancialSecret(event.payload)?.payment;
   if(!payment)continue;
   const related=before.external_id&&payment.id===before.external_id||payment.externalReference===id||payment.externalReference===before.sale_id+':'+id;
   if(!related)continue;
   check(!['CONFIRMED','RECEIVED','RECEIVED_IN_CASH','REFUNDED','PARTIALLY_REFUNDED','REFUND_IN_PROGRESS','CHARGEBACK_REQUESTED','CHARGEBACK_DISPUTE','AWAITING_CHARGEBACK_REVERSAL'].includes(payment.status),'Existe evento bancário de movimentação financeira. Solicite conciliação.',409);
   check(payment.deleted===true||!['PENDING','OVERDUE','AWAITING_PAYMENT','AWAITING_RISK_ANALYSIS','AUTHORIZED'].includes(payment.status),'Existe evento de cobrança ativa. Utilize o cancelamento bancário.',409);
  }
  const resolution={decision:body.decision,notes:notes||null,actor:user.id,at:new Date().toISOString(),previous_status:before.status,source:'administrative_declaration'};
  let after=before;
  if(body.decision!=='keep_pending')after=(await db.query(`UPDATE finance_charges SET status='cancelled',manual_resolution=$2,next_attempt='infinity',updated_at=now() WHERE id=$1 RETURNING *`,[id,resolution])).rows[0];
  await financeAudit(db,before.sale_id,'bank_manual_resolution',user,before,{charge_id:id,sale_id:before.sale_id,status:after.status,resolution},notes||null);
  return {charge:after,kept_pending:body.decision==='keep_pending'};
 });
}
