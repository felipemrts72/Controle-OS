import {query} from '../database/pool.js';
import {requestCharge,processCharge} from './financeCharges.js';
import {commercialBankOptions,chooseCommercialBank} from './commercialBankService.js';
export function selectChargeIntegration(options,accountId){
 return chooseCommercialBank(options.map(o=>({...o,boleto_enabled:true,default_boleto:o.account_default,default_boleto_account_id:o.preference_default})), 'BOLETO',accountId);
}
export async function automaticSaleCharges(saleId,user){
 const slots=(await query(`SELECT i.installment,i.number,i.due,i.amount,i.method,i.amount-COALESCE((SELECT sum(a.amount) FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=i.sale_id AND r.reversed_at IS NULL AND a.installment=i.installment),0) remaining,
 COALESCE((SELECT piece.value->>'bank_account_id' FROM commercial_sales s CROSS JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) payment CROSS JOIN LATERAL jsonb_array_elements(payment->'installments') AS piece(value) WHERE s.id=i.sale_id AND piece.value->>'id'=i.installment LIMIT 1),'') bank_account_id,
 EXISTS(SELECT 1 FROM commercial_sales s CROSS JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) payment CROSS JOIN LATERAL jsonb_array_elements(payment->'installments') AS piece(value) WHERE s.id=i.sale_id AND piece.value->>'id'=i.installment AND payment->>'is_dynamic_pix'='true') dynamic_pix
 FROM sale_installments i WHERE i.sale_id=$1 ORDER BY i.number,i.installment`,[saleId])).rows;
 const results=[];
 for(const slot of slots){
  const method=slot.method==='bank_slip'?'BOLETO':slot.method==='pix'&&(slot.dynamic_pix||slot.bank_account_id)?'PIX':null;if(!method)continue;
  try{
   if(Number(slot.remaining)<=0){const existing=(await query("SELECT id,status,manual_resolution,external_status,payment_data,failure,pix_expires_at,pix_expired_at FROM finance_charges WHERE sale_id=$1 AND installment=$2 AND status<>'cancelled' ORDER BY created_at DESC LIMIT 1",[saleId,slot.installment])).rows[0];if(existing)results.push({...slot,method,...existing});continue;}
   const choice=chooseCommercialBank(await commercialBankOptions(),method,slot.bank_account_id||null,user);
   const requested=await requestCharge(saleId,{installment:slot.installment,integration_id:choice.integration_id,method,confirmed:true,automatic:true,pix_window:method==='PIX'},user);
   await processCharge(requested.id);
   const charge=(await query('SELECT id,status,external_status,payment_data,failure,pix_expires_at,pix_expired_at FROM finance_charges WHERE id=$1',[requested.id])).rows[0];
   results.push({installment:slot.installment,number:slot.number,amount:slot.amount,due_on:slot.due,method,...charge});
  }catch(error){results.push({installment:slot.installment,number:slot.number,amount:slot.amount,due_on:slot.due,method,status:'failed',failure:error.message||'Emissão não confirmada.'});}
 }
 return results;
}
