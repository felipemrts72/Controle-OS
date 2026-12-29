import { query } from '../database/pool.js';
import { validDate } from '../../../shared/calendar.js';
import { check } from './saleHub.js';

export const receivablesSource = `SELECT s.id sale_id,s.sale_number,s.customer_name_snapshot,
 s.customer_snapshot->>'tax_id' tax_id,s.status sale_status,i.installment,i.number,
 (SELECT count(*) FROM sale_installments n WHERE n.sale_id=s.id) installment_count,
 i.description,i.amount,i.due::text due,i.method,
 (SELECT piece->>'bank_account_id' FROM jsonb_array_elements(s.payment_methods_snapshot) m CROSS JOIN LATERAL jsonb_array_elements(m->'installments') piece WHERE piece->>'id'=i.installment LIMIT 1) bank_account_id,COALESCE(a.received,0) received,
 greatest(i.amount-COALESCE(a.received,0),0) balance,c.id charge_id,c.status charge_status,
 c.manual_resolution charge_manual_resolution,c.external_status charge_external_status,c.payment_data charge_payment_data,c.account_id,
 bank.name institution,
 CASE WHEN s.status<>'confirmed' THEN 'Cancelada' WHEN i.amount<=COALESCE(a.received,0) THEN 'Recebida'
 WHEN i.due<(now() AT TIME ZONE 'America/Cuiaba')::date THEN 'Vencida'
 WHEN COALESCE(a.received,0)>0 THEN 'Parcialmente recebida' ELSE 'Pendente' END status
 FROM commercial_sales s JOIN sale_installments i ON i.sale_id=s.id
 LEFT JOIN LATERAL(SELECT sum(x.amount) received FROM sale_allocations x JOIN sale_receipts r ON r.id=x.receipt_id
 WHERE r.sale_id=s.id AND x.installment=i.installment AND r.reversed_at IS NULL)a ON true
 LEFT JOIN LATERAL(SELECT * FROM finance_charges WHERE sale_id=s.id AND installment=i.installment
 ORDER BY (status<>'cancelled') DESC,created_at DESC LIMIT 1)c ON true
 LEFT JOIN finance_accounts bank ON bank.id=c.account_id`;

export function receivableFilters(params) {
 const values=[],where=[],add=(value)=>{values.push(value);return '$'+values.length};
 if(params.search){const p=add('%'+String(params.search).trim().slice(0,180)+'%');where.push(`(customer_name_snapshot ILIKE ${p} OR tax_id ILIKE ${p} OR sale_number::text ILIKE ${p})`)}
 if(params.method)where.push('ledger.method='+add(params.method));
 if(params.institution)where.push('institution ILIKE '+add('%'+params.institution+'%'));
 for(const [key,operator] of [['from','>='],['to','<=']])if(params[key]){check(validDate(params[key]),'Período inválido.');where.push('due::date'+operator+add(params[key])+'::date')}
 return {values,where,add};
}
export async function listReceivables(params) {
 const f=receivableFilters(params);
 if(params.status==='all'){}else if(params.status)f.where.push('status='+f.add(params.status));
 else f.where.push("sale_status='confirmed' AND balance>0");
 const offset=f.add((Math.max(1,Math.min(100000,parseInt(params.page)||1))-1)*30);
 return (await query(`SELECT * FROM (${receivablesSource}) ledger WHERE ${f.where.join(' AND ')||'true'} ORDER BY due NULLS LAST,sale_id,number,installment LIMIT 30 OFFSET ${offset}`,f.values)).rows;
}
export async function receivablesStats(params) {
 const f=receivableFilters(params);
 const rows=(await query(`WITH ledger AS (${receivablesSource}) SELECT
 COALESCE(sum(balance) FILTER(WHERE sale_status='confirmed'),0) "Total a receber",
 COALESCE(sum(balance) FILTER(WHERE sale_status='confirmed' AND due::date<(now() AT TIME ZONE 'America/Cuiaba')::date),0) "Valores vencidos",
 COALESCE(sum(balance) FILTER(WHERE sale_status='confirmed' AND due::date=(now() AT TIME ZONE 'America/Cuiaba')::date),0) "Vencendo hoje",
 COALESCE(sum(balance) FILTER(WHERE sale_status='confirmed' AND due::date>(now() AT TIME ZONE 'America/Cuiaba')::date AND due::date<=(now() AT TIME ZONE 'America/Cuiaba')::date+7),0) "Próximos sete dias"
 FROM ledger WHERE ${f.where.join(' AND ')||'true'}`,f.values)).rows[0];
 const receipts=receivableFilters({...params,from:null,to:null});
 for(const [key,op] of [['from','>='],['to','<=']])if(params[key])receipts.where.push('r.received_on'+op+receipts.add(params[key])+'::date');
 rows['Recebidos no período']=(await query(`WITH ledger AS (${receivablesSource}) SELECT COALESCE(sum(a.amount),0) amount
 FROM ledger JOIN sale_allocations a ON a.installment=ledger.installment
 JOIN sale_receipts r ON r.id=a.receipt_id AND r.sale_id=ledger.sale_id AND r.reversed_at IS NULL
 WHERE ${receipts.where.join(' AND ')||'true'}`,receipts.values)).rows[0].amount;
 return rows;
}
