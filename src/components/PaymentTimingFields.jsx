import {creditCardSummary} from '../../shared/creditCard.js';
import {useEffect,useState} from 'react';
import {api,getStoredUser} from '../services/api.js';
import {canAccessPermission} from '../utils/permissions.js';
import {MoneyInput} from './MoneyInput.jsx';
import { paymentSchedule } from '../../shared/paymentSchedule.js';
import {commercialToday,paymentFields} from '../../shared/commercialPayments.js';
export function PaymentTimingFields({payment,onChange,total=0,bankSource='/commercial/quotes/bank-options',conditionIndex=0,errorField=''}){
 const fields=paymentFields(payment.method_type),[banks,setBanks]=useState([]),[bankError,setBankError]=useState('');
 const user=getStoredUser(),canChoose=canAccessPermission(user,'finance.accounts.manage')||canAccessPermission(user,'finance.integrations.manage');
 const integrated=fields.dynamicPix||payment.method_type==='bank_slip';
 useEffect(()=>{if(!integrated)return;let alive=true;api.get(bankSource).then(r=>{if(alive){setBanks(r.data);setBankError('')}}).catch(()=>{if(alive)setBankError('Não foi possível consultar a instituição padrão. Tente novamente.');});return()=>{alive=false}},[integrated,bankSource]);
 useEffect(()=>{if(fields.dueDate&&!payment.first_due_date)onChange({first_due_date:String(payment.installments?.[0]?.due_date||payment.payment_date||commercialToday()).slice(0,10)});else if(fields.paymentDate&&!payment.payment_date)onChange({payment_date:payment.method_type==='credit_card'?String(payment.first_due_date||payment.installments?.[0]?.due_date||commercialToday()).slice(0,10):commercialToday()});},[payment.method_type,payment.payment_date,payment.first_due_date]);
 const count=Math.max(1,Math.min(120,Number(payment.installment_count||payment.installments?.length)||1));
 const cents=Math.round((payment.calculation_type==='percentage'?Number(total)*Number(payment.percentage||0)/100:Number(payment.amount||0))*100);
 let schedule,validationError;try{schedule=paymentSchedule(payment,cents,conditionIndex)}catch(error){validationError=error}
 const pieces=schedule?.installments||payment.installments||[];
 const invalid=field=>({'data-payment-field':field,'aria-invalid':errorField==='payment_methods.'+conditionIndex+'.'+field||validationError?.field==='payment_methods.'+conditionIndex+'.'+field||((errorField==='payment_methods.'+conditionIndex+'.installments'||validationError?.field==='payment_methods.'+conditionIndex+'.installments')&&field.startsWith('installments.'))||undefined});
 function piece(index,patch){onChange({installments:pieces.map((p,i)=>i===index?{...p,...patch}:p)})}
 const eligible=banks.filter(b=>payment.method_type==='bank_slip'?b.boleto_enabled:b.pix_enabled);
 const preferred=[...new Set(banks.map(b=>payment.method_type==='bank_slip'?b.default_boleto_account_id:b.default_pix_account_id).filter(Boolean))];
 const defaults=preferred.length?eligible.filter(b=>b.account_id===preferred[0]):eligible.filter(b=>payment.method_type==='bank_slip'?b.default_boleto:b.default_pix);
 const standard=preferred.length<=1&&defaults.length===1?defaults[0]:null;
 const label=b=>b.name+' · '+b.institution+' · Produção';
 return <>
 {fields.paymentDate&&<label className="field"><span>Data do pagamento</span><input className="field__input" {...invalid('payment_date')} required type="date" value={payment.payment_date||commercialToday()} onChange={e=>onChange({payment_date:e.target.value,installments:[]})}/></label>}
 {fields.installments&&<label className="field"><span>Parcelas</span><input className="field__input" {...invalid('installment_count')} required inputMode="numeric" pattern="[0-9]*" type="text" min="1" max={payment.method_type==='credit_card'?12:120} value={payment.installment_count??(payment.installments?.length||1)} onChange={e=>onChange({installment_count:e.target.value,installment_interval_days:payment.installment_interval_days??schedule?.interval??30,installments:[]})}/></label>}
 {fields.dueDate&&<label className="field"><span>Primeiro vencimento</span><input className="field__input" {...invalid('first_due_date')} required type="date" value={payment.first_due_date||commercialToday()} onChange={e=>onChange({first_due_date:e.target.value,installments:[]})}/></label>}
 {fields.dynamicPix&&<p>Pagamento imediato por Pix · validade de cinco minutos após a finalização.</p>}
 {integrated&&<div>{bankError?<p role="alert">{bankError}</p>:<p role="status">{standard?'Instituição padrão: '+label(standard):'Configure uma instituição de produção padrão, ativa e habilitada para esta modalidade.'}</p>}{canChoose&&<label className="field"><span>Instituição financeira</span><select className="field__input" value={payment.bank_account_id||''} onChange={e=>onChange({bank_account_id:e.target.value,installments:[]})}><option value="">Usar instituição padrão</option>{eligible.map(b=><option key={b.integration_id} value={b.account_id}>{label(b)}</option>)}</select></label>}</div>}
 {payment.method_type==='check'&&count>1&&<label className="field"><span>Intervalo entre parcelas (dias)</span><input {...invalid('installment_interval_days')} className="field__input" type="number" required min="1" max="36500" value={payment.installment_interval_days??schedule?.interval??30} onChange={e=>onChange({installment_interval_days:e.target.value,installments:[]})}/></label>}
 {payment.method_type==='credit_card'&&schedule&&<p role="status" style={{gridColumn:'1 / -1'}}>Cartão de crédito — {creditCardSummary(cents/100,schedule.count)}</p>}
 {fields.installments&&payment.method_type!=='credit_card'&&<div style={{gridColumn:'1 / -1'}} aria-label={'Parcelas de '+payment.method_type}>{pieces.map((p,i)=><div className="form-grid" key={i}><label className="field"><span>Parcela {i+1} · Vencimento</span><input className="field__input" {...invalid('installments.'+i+'.due_date')} required type="date" value={String(p.due_date||'').slice(0,10)} onChange={e=>piece(i,{due_date:e.target.value})}/></label><label className="field"><span>Parcela {i+1} · Valor</span><MoneyInput {...invalid('installments.'+i+'.amount')} value={p.amount} onChange={value=>piece(i,{amount:value})}/></label></div>)}</div>}
 {validationError&&cents>0&&<p role="alert" style={{gridColumn:'1 / -1'}}>{validationError.message}</p>}
 </>;
}
