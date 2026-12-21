import {commercialToday} from './commercialPayments.js';
export function requiresIdentifiedCustomer(method,today=commercialToday()){
 const type=method.method_type;
 if(['check','bank_slip','other','bank_transfer'].includes(type))return true;
 const dynamic=type==='pix_dynamic'||type==='pix'&&method.is_dynamic_pix;
 if(dynamic)return false;
 if(type!=='credit_card'&&method.installments?.some(piece=>String(piece.due_date||'').slice(0,10)>today))return true;
 const date=String(method.payment_date||method.first_due_date||method.installments?.[0]?.due_date||today).slice(0,10);
 return date>today||!['cash','pix','debit_card','credit_card'].includes(type);
}
