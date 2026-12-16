import {useEffect,useState} from 'react';
import {api} from '../services/api.js';
import {PAYMENT_TYPES} from '../pages/CommercialQuotesPage/quoteUi.js';

export function InstallmentBankOptions({payment,onChange}){
 const [accounts,setAccounts]=useState([]);
 useEffect(()=>{const c=new AbortController();api.get('/commercial/quotes/bank-options',{signal:c.signal}).then(r=>setAccounts(r.data)).catch(()=>{});return()=>c.abort()},[]);
 const count=Math.max(1,Math.min(120,Number(payment.installment_count)||1));
 function change(index,key,value){const entries=Array.from({length:count},(_,i)=>({...payment.installments?.[i]}));entries[index][key]=value;onChange(entries)}
 return <details><summary>Forma e instituição por parcela</summary><p>Ao finalizar a venda, boletos e Pix integrado selecionados serão emitidos conforme as permissões. Salvar ou emitir o orçamento não cria cobranças.</p>{Array.from({length:count},(_,i)=><div className="commercial-quote-form__payment-grid" key={i}><label className="field"><span>Parcela {i+1} · Forma</span><select className="field__input" value={payment.installments?.[i]?.payment_type||payment.method_type} onChange={e=>change(i,'payment_type',e.target.value)}>{PAYMENT_TYPES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label className="field"><span>Instituição</span><select className="field__input" value={payment.installments?.[i]?.bank_account_id||''} onChange={e=>change(i,'bank_account_id',e.target.value)}><option value="">{(payment.installments?.[i]?.payment_type||payment.method_type)==='bank_slip'?'Usar instituição padrão na finalização':'Sem instituição integrada'}</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.institution}</option>)}</select></label></div>)}</details>
}
