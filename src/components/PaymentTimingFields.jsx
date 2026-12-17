import {useEffect,useState} from 'react';
import {api,getStoredUser} from '../services/api.js';
import {canAccessPermission} from '../utils/permissions.js';
import {MoneyInput} from './MoneyInput.jsx';
import {commercialToday,paymentFields} from '../../shared/commercialPayments.js';
const dateAt=(value,index)=>{const [year,month,day]=value.split('-').map(Number);const last=new Date(Date.UTC(year,month+index,0)).getUTCDate();return new Date(Date.UTC(year,month-1+index,Math.min(day,last))).toISOString().slice(0,10)};
export function PaymentTimingFields({payment,onChange,total=0,bankSource='/commercial/quotes/bank-options'}){
 const fields=paymentFields(payment.method_type),[banks,setBanks]=useState([]),[bankError,setBankError]=useState('');
 const user=getStoredUser(),canChoose=canAccessPermission(user,'finance.accounts.manage')||canAccessPermission(user,'finance.integrations.manage');
 const integrated=fields.dynamicPix||fields.dueDate;
 useEffect(()=>{if(!integrated)return;let alive=true;api.get(bankSource).then(r=>{if(alive){setBanks(r.data);setBankError('')}}).catch(()=>{if(alive)setBankError('Não foi possível consultar a instituição padrão. Tente novamente.');});return()=>{alive=false}},[integrated,bankSource]);
 useEffect(()=>{if(fields.dueDate&&!payment.first_due_date)onChange({first_due_date:commercialToday()});else if(fields.paymentDate&&!payment.payment_date)onChange({payment_date:commercialToday()});},[payment.method_type,payment.payment_date,payment.first_due_date]);
 const count=Math.max(1,Math.min(120,Number(payment.installment_count)||1));
 const cents=Math.round((payment.calculation_type==='percentage'?Number(total)*Number(payment.percentage||0)/100:Number(payment.amount||0))*100);
 const pieces=Array.from({length:count},(_,i)=>({amount:((Math.floor(cents/count)+(i<cents%count?1:0))/100).toFixed(2),due_date:dateAt(payment.first_due_date||commercialToday(),i),...payment.installments?.[i]}));
 function piece(index,patch){onChange({installments:pieces.map((p,i)=>i===index?{...p,...patch}:p)})}
 const eligible=banks.filter(b=>fields.dueDate?b.boleto_enabled:b.pix_enabled);
 const preferred=[...new Set(banks.map(b=>fields.dueDate?b.default_boleto_account_id:b.default_pix_account_id).filter(Boolean))];
 const defaults=preferred.length?eligible.filter(b=>b.account_id===preferred[0]):eligible.filter(b=>fields.dueDate?b.default_boleto:b.default_pix);
 const standard=preferred.length<=1&&defaults.length===1?defaults[0]:null;
 const label=b=>b.name+' · '+b.institution+' · Produção';
 return <>
 {fields.paymentDate&&<label className="field"><span>Data do pagamento</span><input className="field__input" type="date" value={payment.payment_date||commercialToday()} onChange={e=>onChange({payment_date:e.target.value})}/></label>}
 {fields.installments&&<label className="field"><span>Parcelas</span><input className="field__input" type="number" min="1" max="120" value={payment.installment_count||1} onChange={e=>onChange({installment_count:e.target.value,installments:[]})}/></label>}
 {fields.dueDate&&<label className="field"><span>Primeiro vencimento</span><input className="field__input" type="date" value={payment.first_due_date||commercialToday()} onChange={e=>onChange({first_due_date:e.target.value,installments:[]})}/></label>}
 {fields.dynamicPix&&<p>Pagamento imediato por Pix · validade de cinco minutos após a finalização.</p>}
 {integrated&&<div>{bankError?<p role="alert">{bankError}</p>:<p role="status">{standard?'Instituição padrão: '+label(standard):'Configure uma instituição de produção padrão, ativa e habilitada para esta modalidade.'}</p>}{canChoose&&<label className="field"><span>Instituição financeira</span><select className="field__input" value={payment.bank_account_id||''} onChange={e=>onChange({bank_account_id:e.target.value,installments:[]})}><option value="">Usar instituição padrão</option>{eligible.map(b=><option key={b.integration_id} value={b.account_id}>{label(b)}</option>)}</select></label>}</div>}
 {fields.dueDate&&<div style={{gridColumn:'1 / -1'}} aria-label="Parcelas do boleto">{pieces.map((p,i)=><div className="form-grid" key={i}><label className="field"><span>Parcela {i+1} · Vencimento</span><input className="field__input" type="date" value={String(p.due_date||'').slice(0,10)} onChange={e=>piece(i,{due_date:e.target.value})}/></label><label className="field"><span>Parcela {i+1} · Valor</span><MoneyInput value={p.amount} onChange={value=>piece(i,{amount:value})}/></label></div>)}</div>}
 </>;
}
