import {commercialToday} from '../../../shared/commercialPayments.js';
import {pool} from '../database/pool.js';
import {hasPermission} from './permissionService.js';
import {httpError} from '../utils/httpError.js';
export async function commercialBankOptions(database=pool){
 return (await database.query(`SELECT i.id integration_id,a.id account_id,a.id,a.name,a.institution,i.environment,i.boleto_enabled,i.pix_enabled,a.default_boleto,a.default_pix,
 p.default_boleto_account_id,p.default_pix_account_id,p.anonymous_pix_enabled,(p.anonymous_pix_key IS NOT NULL) anonymous_pix_configured
 FROM finance_integrations i JOIN finance_accounts a ON a.id=i.account_id
 LEFT JOIN finance_asaas_preferences p ON p.integration_id=i.id
 WHERE i.provider='asaas' AND i.environment='production' AND i.enabled AND i.production_authorized AND i.tested_at IS NOT NULL AND a.active ORDER BY a.name,i.id`)).rows;
}
export function chooseCommercialBank(options,method,accountId=null,user=null){
 const boleto=method==='BOLETO'||method==='bank_slip';
 const eligible=options.filter(o=>boleto?o.boleto_enabled:o.pix_enabled);
 if(accountId){
  if(user&&!hasPermission(user,'finance.accounts.manage')&&!hasPermission(user,'finance.integrations.manage')&&chooseCommercialBank(options,method,null).account_id!==accountId)throw httpError(403,'Somente responsáveis financeiros podem trocar a instituição padrão.');
  const selected=eligible.find(o=>o.account_id===accountId);if(!selected)throw httpError(409,'A instituição selecionada não está ativa ou habilitada para esta modalidade.');return selected;
 }
 const preferred=[...new Set(options.map(o=>boleto?o.default_boleto_account_id:o.default_pix_account_id).filter(Boolean))];
 if(preferred.length>1)throw httpError(409,'Há instituições padrão conflitantes. Solicite a revisão das configurações bancárias.');
 const selected=preferred.length?eligible.filter(o=>o.account_id===preferred[0]):eligible.filter(o=>boleto?o.default_boleto:o.default_pix);
 if(selected.length!==1)throw httpError(409,'Configure uma única instituição de produção padrão, ativa e habilitada para '+(boleto?'boleto':'Pix dinâmico')+'.');
 return selected[0];
}

export async function bindQuoteChargeBanks(client,quoteId,user){
 const rows=(await client.query(`SELECT i.id,i.due_date,i.bank_account_id,COALESCE(i.payment_type,m.method_type) method,m.is_dynamic_pix FROM commercial_quote_payment_methods m JOIN commercial_quote_installments i ON i.payment_method_id=m.id WHERE m.commercial_quote_id=$1 ORDER BY m.line_order,i.installment_number`,[quoteId])).rows;
 const integrated=rows.filter(r=>r.method==='bank_slip'||r.method==='pix'&&(r.is_dynamic_pix||r.bank_account_id));
 if(!integrated.length)return;
 const options=await commercialBankOptions(client);
 for(const row of integrated){if(row.method==='bank_slip'&&!row.due_date)throw httpError(400,'Informe o primeiro vencimento dos boletos antes de finalizar.');const choice=chooseCommercialBank(options,row.method,row.bank_account_id,user);await client.query('UPDATE commercial_quote_installments SET bank_account_id=$2,due_date=CASE WHEN $3::boolean THEN $4::date ELSE due_date END WHERE id=$1',[row.id,choice.account_id,row.is_dynamic_pix,commercialToday()]);}
}
