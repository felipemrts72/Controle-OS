import { query } from '../database/pool.js';
import { requestCharge, processCharge } from './financeCharges.js';

export function selectChargeIntegration(options,accountId){
 if(accountId){const selected=options.find(x=>x.account_id===accountId);if(!selected)throw Error('A instituição selecionada não está ativa ou autorizada para esta cobrança. Revise a parcela.');return selected;}
 const preferred=options.map(x=>x.preference_default).find(Boolean);
 return options.find(x=>x.account_id===preferred)||options.find(x=>x.account_default)||options[0];
}

export async function automaticSaleCharges(saleId,user) {
  const slots=(await query(`SELECT i.installment,i.number,i.due,i.amount,i.method,i.amount-COALESCE((SELECT sum(a.amount) FROM sale_allocations a JOIN sale_receipts r ON r.id=a.receipt_id WHERE r.sale_id=i.sale_id AND r.reversed_at IS NULL AND a.installment=i.installment),0) remaining,
    COALESCE((SELECT piece.value->>'bank_account_id' FROM commercial_sales s
      CROSS JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) payment
      CROSS JOIN LATERAL jsonb_array_elements(payment->'installments') AS piece(value)
      WHERE s.id=i.sale_id AND piece.value->>'id'=i.installment LIMIT 1),'') bank_account_id
    FROM sale_installments i WHERE i.sale_id=$1 ORDER BY i.number,i.installment`,[saleId])).rows;
  const results=[];
  for(const slot of slots) {
    const method=slot.method==='bank_slip'?'BOLETO':slot.method==='pix'&&slot.bank_account_id?'PIX':null;
    if(!method)continue;
    if(Number(slot.remaining)<=0){const existing=(await query("SELECT id,status,external_status,payment_data,failure FROM finance_charges WHERE sale_id=$1 AND installment=$2 AND status<>'cancelled' ORDER BY created_at DESC LIMIT 1",[saleId,slot.installment])).rows[0];if(existing)results.push({installment:slot.installment,number:slot.number,amount:slot.amount,due_on:slot.due,method,...existing});continue;}
    try {
      const options=(await query(`SELECT i.id integration_id,a.id account_id,a.name account,
        CASE WHEN $1='BOLETO' THEN a.default_boleto ELSE a.default_pix END account_default,
        CASE WHEN $1='BOLETO' THEN p.default_boleto_account_id ELSE p.default_pix_account_id END preference_default
        FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id
        LEFT JOIN finance_asaas_preferences p ON p.integration_id=i.id
        WHERE i.provider='asaas' AND i.environment='production' AND i.enabled AND i.production_authorized
          AND i.tested_at IS NOT NULL AND a.active AND CASE WHEN $1='BOLETO' THEN i.boleto_enabled ELSE i.pix_enabled END
        ORDER BY a.name`,[method])).rows;
      const choice=selectChargeIntegration(options,slot.bank_account_id);
      if(!choice)throw Error('Nenhuma integração Asaas ativa e autorizada para '+(method==='BOLETO'?'boleto':'Pix dinâmico')+'.');
      const requested=await requestCharge(saleId,{installment:slot.installment,integration_id:choice.integration_id,method,confirmed:true,automatic:true},user);
      await processCharge(requested.id);
      const charge=(await query('SELECT id,status,external_status,payment_data,failure FROM finance_charges WHERE id=$1',[requested.id])).rows[0];
      results.push({installment:slot.installment,number:slot.number,amount:slot.amount,due_on:slot.due,method,...charge});
    } catch(error) { results.push({installment:slot.installment,number:slot.number,amount:slot.amount,due_on:slot.due,method,status:'failed',failure:error.message||'Emissão não confirmada.'}); }
  }
  return results;
}
