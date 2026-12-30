import { addDays, shiftMonth, validDate, daysBetween } from './calendar.js';
import { commercialToday, paymentFields } from './commercialPayments.js';
export const paymentNames={pix:'Pix convencional',pix_dynamic:'Pix dinâmico',cash:'Dinheiro',debit_card:'Cartão de débito',credit_card:'Cartão de crédito',check:'Cheque',bank_slip:'Boleto',bank_transfer:'Transferência',other:'Outra condição'};
const day=value=>value instanceof Date?value.toISOString().slice(0,10):String(value||'').slice(0,10);
export function paymentSchedule(payment, amountCents, index=0) {
 const type=payment.method_type==='pix_dynamic'||payment.method_type==='pix'&&payment.is_dynamic_pix?'pix_dynamic':payment.method_type,fields=paymentFields(type);
 const fail=(field,message)=>{const error=new Error(`Condição ${index+1} — ${paymentNames[type]||'Pagamento'}: ${message}`);error.field=`payment_methods.${index}.${field}`;error.status=400;throw error};
 if(!Number.isSafeInteger(amountCents)||amountCents<=0)fail('amount','informe um valor positivo com até duas casas decimais.');
 if(payment.installments!=null&&!Array.isArray(payment.installments))fail('installments','informe parcelas válidas.');
 const entries=payment.installments||[];
 const raw=payment.installment_count;
 const inferred=type==='credit_card'&&raw===''?'':raw==null||raw===''?(entries.length||1):raw;
 const count=Number(inferred);
 if(!/^\d+$/.test(String(inferred))||!Number.isInteger(count)||count<1||count>(type==='credit_card'?12:120))fail('installment_count',type==='credit_card'?'informe uma quantidade válida de parcelas (1 a 12).':'informe uma quantidade válida de parcelas (1 a 120).');
 if(!fields.installments&&count!==1)fail('installment_count','esta modalidade permite uma parcela por condição.');
 if(type==='credit_card'){
  const paymentDate=day(payment.payment_date||payment.first_due_date||entries[0]?.due_date)||commercialToday();
  if(!validDate(paymentDate))fail('payment_date','informe uma data do pagamento válida.');
  if(amountCents<count)fail('installment_count','o valor deve permitir parcelas de pelo menos R$ 0,01.');
  return {count,firstDate:paymentDate,paymentDate,interval:null,installments:[{amount:(amountCents/100).toFixed(2),due_date:paymentDate,installment_number:1,payment_type:'credit_card',bank_account_id:null}]};
 }
 // An empty array requests automatic generation; a nonempty array is an explicit schedule.
 if(entries.length&&entries.length!==count)fail(`installments.${Math.min(entries.length,count-1)}.amount`,`informe todas as ${count} parcelas ou gere novamente o parcelamento.`);
 const paymentDate=fields.paymentDate?day(payment.payment_date||payment.first_due_date||entries[0]?.due_date)||commercialToday():null;
 const firstDate=fields.dueDate?day(payment.first_due_date||entries[0]?.due_date||payment.payment_date)||commercialToday():paymentDate||commercialToday();
 if(!validDate(firstDate))fail(fields.dueDate?'first_due_date':'payment_date',fields.dueDate?'informe o primeiro vencimento.':'informe uma data do pagamento válida.');
 let interval=30;
 if(type==='check'&&count>1){
  const implicit=entries.length>1&&validDate(day(entries[0].due_date))&&validDate(day(entries[1].due_date))?daysBetween(day(entries[0].due_date),day(entries[1].due_date)):30;
  interval=Number(payment.installment_interval_days??(implicit>0?implicit:30));
  if(!Number.isInteger(interval)||interval<1||interval>36500)fail('installment_interval_days','informe um intervalo inteiro de 1 a 36500 dias.');
 }
 const customAmounts=entries.some(entry=>entry.amount!=null&&entry.amount!=='');
 const installments=Array.from({length:count},(_,i)=>{
  const entry=entries[i]||{},amount=entry.amount==null||entry.amount===''?null:String(entry.amount);
  if(customAmounts&&amount===null)fail(`installments.${i}.amount`,`informe o valor da parcela ${i+1}.`);
  if(amount!==null&&!/^\d{1,12}(?:\.\d{1,2})?$/.test(amount))fail(`installments.${i}.amount`,`informe um valor válido para a parcela ${i+1}.`);
  const cents=amount===null?Math.floor(amountCents/count)+(i<amountCents%count?1:0):Math.round(Number(amount)*100);
  if(cents<=0)fail(`installments.${i}.amount`,`informe um valor positivo para a parcela ${i+1}.`);
  const due=entries.length&&Object.hasOwn(entry,'due_date')?day(entry.due_date):type==='check'?addDays(firstDate,i*interval):shiftMonth(firstDate,i);
  if(!validDate(due))fail(`installments.${i}.due_date`,`informe o vencimento da parcela ${i+1}.`);
  return {...entry,amount:(cents/100).toFixed(2),due_date:due,installment_number:i+1};
 });
 const difference=installments.reduce((sum,p)=>sum+Math.round(Number(p.amount)*100),0)-amountCents;
 if(difference)fail('installments',`a soma das parcelas difere do valor da condição em ${(Math.abs(difference)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}.`);
 return {count,firstDate,paymentDate,interval,installments};
}
