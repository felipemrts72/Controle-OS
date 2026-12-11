import { query } from '../database/pool.js';
import { requestCharge, processCharge } from './financeCharges.js';

export async function automaticSaleCharges(saleId,user) {
  const slots=(await query(`SELECT i.installment,i.number,i.due,i.amount,i.method,
    COALESCE((SELECT piece.value->>'bank_account_id' FROM commercial_sales s
      CROSS JOIN LATERAL jsonb_array_elements(s.payment_methods_snapshot) payment
      CROSS JOIN LATERAL jsonb_array_elements(payment->'installments') AS piece(value)
      WHERE s.id=i.sale_id AND piece.value->>'id'=i.installment LIMIT 1),'') bank_account_id
    FROM sale_installments i WHERE i.sale_id=$1 ORDER BY i.number,i.installment`,[saleId])).rows;
  const results=[];
  for(const slot of slots) {
    const method=slot.method==='bank_slip'?'BOLETO':slot.method==='pix'&&slot.bank_account_id?'PIX':null;
    if(!method)continue;
    try {
      const options=(await query(`SELECT i.id integration_id,a.id account_id,a.name account,
        CASE WHEN $1='BOLETO' THEN a.default_boleto ELSE a.default_pix END account_default,
        CASE WHEN $1='BOLETO' THEN p.default_boleto_account_id ELSE p.default_pix_account_id END preference_default
        FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id
        LEFT JOIN finance_asaas_preferences p ON p.integration_id=i.id
        WHERE i.provider='asaas' AND i.environment='production' AND i.enabled AND i.production_authorized
          AND i.tested_at IS NOT NULL AND a.active AND CASE WHEN $1='BOLETO' THEN i.boleto_enabled ELSE i.pix_enabled END
        ORDER BY a.name`,[method])).rows;
      const preferred=options.map(x=>x.preference_default).find(Boolean);
      const choice=options.find(x=>x.account_id===slot.bank_account_id)||options.find(x=>x.account_id===preferred)||options.find(x=>x.account_default)||options[0];
      if(!choice)throw Error('Nenhuma integração Asaas ativa e autorizada para '+(method==='BOLETO'?'boleto':'Pix dinâmico')+'.');
      const requested=await requestCharge(saleId,{installment:slot.installment,integration_id:choice.integration_id,method,confirmed:true},user);
      await processCharge(requested.id);
      const charge=(await query('SELECT id,status,external_status,payment_data,failure FROM finance_charges WHERE id=$1',[requested.id])).rows[0];
      results.push({installment:slot.installment,method,...charge});
    } catch(error) { results.push({installment:slot.installment,method,status:'failed',failure:error.message||'Emissão não confirmada.'}); }
  }
  return results;
}
