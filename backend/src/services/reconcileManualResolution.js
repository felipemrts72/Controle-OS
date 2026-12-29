import {moneyCents} from '../../../shared/finance.js';
import {financeAudit} from './financePayables.js';
import {asaasPaymentStatus} from './asaasPaymentState.js';

// Deliberately read-only at the bank. A later payment requires administrative review,
// including when a sale has already been cancelled or its installments renegotiated.
export async function reconcileManualResolution(db,c,api){
 async function divergence(reason,candidates){
  await db.query("UPDATE finance_charges SET status='review',failure=$2,next_attempt='infinity',updated_at=now() WHERE id=$1",[c.id,reason]);
  await financeAudit(db,c.sale_id,'bank_divergence_after_manual_resolution',{id:c.actor},{charge_id:c.id,status:c.status},{charge_id:c.id,source:'bank_reconciliation',reason,candidates,resolution:c.manual_resolution});
 }
 let payment;
 if(c.external_id)payment=await api.get(c.external_id);
 else {
  const found=c.anonymous_pix&&c.pix_qr_code_id?await api.staticPixPayments(c.pix_qr_code_id):await api.find(c.anonymous_pix?c.sale_id+':'+c.id:c.id);
  if(found.hasMore||!Array.isArray(found.data)||found.data.length>1){await divergence('Referência bancária ambígua após conferência manual. Solicite conciliação.',(Array.isArray(found.data)?found.data:[]).map(p=>({id:p.id,status:p.status,value:p.value})));return;}
  payment=found.data[0];
 }
 if(!payment){await db.query("UPDATE finance_charges SET next_attempt='infinity' WHERE id=$1",[c.id]);return;}
 if(!(payment.id&&moneyCents(payment.value)===moneyCents(c.amount)&&(payment.id===c.external_id||payment.externalReference===c.id||payment.externalReference===c.sale_id+':'+c.id||c.pix_qr_code_id&&payment.pixQrCodeId===c.pix_qr_code_id))){await divergence('Cobrança divergente após conferência manual. Solicite conciliação.',[{id:payment.id,status:payment.status,value:payment.value}]);return;}
 const status=asaasPaymentStatus(payment);
 await db.query(`UPDATE finance_charges SET external_id=$2,external_status=$3,status='review',
  payment_data=COALESCE(payment_data,'{}'::jsonb)||$4::jsonb,
  failure='Cobrança ou movimentação localizada após conferência manual. Conferência administrativa necessária; nenhuma baixa ou devolução automática realizada.',
  next_attempt='infinity',updated_at=now() WHERE id=$1`,[c.id,payment.id,status,JSON.stringify({value:payment.value,paymentDate:payment.paymentDate,confirmedDate:payment.confirmedDate})]);
 if(c.status!=='review'||c.external_status!==status)await financeAudit(db,c.sale_id,'bank_divergence_after_manual_resolution',{id:c.actor}, {charge_id:c.id,status:c.status,external_status:c.external_status},{charge_id:c.id,external_id:payment.id,source:'bank_reconciliation',external_status:status,resolution:c.manual_resolution});
}
