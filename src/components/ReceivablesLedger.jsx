import {chargeStatusLabel} from '../../shared/bankManualResolution.js';
import { canAccessPermission } from '../utils/permissions.js';
import { getStoredUser } from '../services/api.js';
import { Link } from 'react-router-dom';
import { asaasStatusLabel } from '../../shared/asaasStatus.js';
const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=value=>value?String(value).slice(0,10).split('-').reverse().join('/'):'Não informado';
const methods={cash:'Dinheiro',pix:'Pix',bank_slip:'Boleto',bank_transfer:'Transferência',credit_card:'Cartão de crédito',debit_card:'Cartão de débito',other:'Outra',check:'Cheque'};
export function ReceivablesLedger({rows,allowed,busy,action,setCharge}){
 return <div className="finance-ledger"><table><thead><tr>{['Cliente / venda','Parcela / modalidade','Instituição','Data prevista','Original','Recebido','Saldo','Situação / cobrança','Ações'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{rows.map(row=>{
 const active=row.charge_id&&row.charge_status!=='cancelled';
 return <tr key={row.sale_id+row.installment}><td data-label="Cliente / venda"><div><strong>{row.customer_name_snapshot}</strong><small>Venda nº {row.sale_number}</small></div></td><td data-label="Parcela / modalidade"><div>{row.number||1}/{row.installment_count}<small>{methods[row.method]||'Não informado'}</small></div></td><td data-label="Instituição"><div>{row.institution||'Não informado'}</div></td><td data-label="Data prevista"><div>{date(row.due)}</div></td><td data-label="Original"><div>{money(row.amount)}</div></td><td data-label="Recebido"><div>{money(row.received)}</div></td><td data-label="Saldo"><div>{money(row.balance)}</div></td><td data-label="Situação / cobrança"><div>{row.status}<small>{row.charge_id?chargeStatusLabel({manual_resolution:row.charge_manual_resolution,status:row.charge_status})||asaasStatusLabel(row.charge_status==='cancelled'?'cancelled':row.charge_external_status||row.charge_status):'Sem cobrança bancária'}</small></div></td><td data-label="Ações"><div><div className="finance-tools">
 <Link className="button" to={'/comercial/vendas/'+row.sale_id+'?aba=finance'}>{Number(row.balance)===0?'Consultar recebimento':'Abrir venda'}</Link>
 {!active&&row.sale_status==='confirmed'&&Number(row.balance)>0&&canAccessPermission(getStoredUser(),'commercial.sales.receive')&&<Link className="button" to={'/comercial/vendas/'+row.sale_id+'?aba=finance'}>Registrar recebimento</Link>}
 {active&&<><Link className="button" to={'/financeiro/cobrancas?venda='+row.sale_id}>Visualizar cobrança</Link><button className="button" disabled={busy} onClick={()=>action(()=>apiRefresh(row.charge_id))}>Consultar situação</button>{!['received','confirmed','review'].includes(row.charge_status)&&allowed('charges.cancel')&&<button className="button" disabled={busy} onClick={()=>{const reason=window.prompt('Motivo do cancelamento da cobrança:');if(reason?.trim()&&window.confirm('Cancelar cobrança na instituição, preservando a venda?'))action(()=>api.post('/finance/charges/'+row.charge_id+'/cancel',{confirmed:true,reason}))}}>Cancelar cobrança</button>}</>}
 {!active&&row.sale_status==='confirmed'&&Number(row.balance)>0&&(row.method==='bank_slip'||row.method==='pix'&&row.bank_account_id)&&allowed('charges.issue')&&<button className="button" disabled={busy} onClick={()=>setCharge(row)}>Emitir cobrança</button>}
 </div></div></td></tr>})}</tbody></table>{!rows.length&&<p className="finance-empty">Nenhuma parcela encontrada para os filtros informados.</p>}</div>;
}
import { api } from '../services/api.js';
const apiRefresh=id=>api.post('/finance/charges/'+id+'/refresh');
