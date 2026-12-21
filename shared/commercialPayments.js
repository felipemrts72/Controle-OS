export const commercialToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba'}).format(new Date());
export const paymentFields=type=>({paymentDate:!['bank_slip','pix_dynamic','check'].includes(type),installments:['bank_slip','credit_card','check'].includes(type),dueDate:['bank_slip','check'].includes(type),dynamicPix:type==='pix_dynamic'});
export function changePaymentType(payment,type){
 const fields=paymentFields(type);
 return {...payment,...(type==='credit_card'?{calculation_type:'amount',percentage:''}:{}),method_type:type,is_dynamic_pix:type==='pix_dynamic',installment_count:1,installment_interval_days:30,installments:[],bank_account_id:'',first_due_date:fields.dueDate?(payment.first_due_date||commercialToday()):'',payment_date:fields.paymentDate?(payment.payment_date||commercialToday()):null};
}
