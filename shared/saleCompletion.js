export const paymentNames={cash:'Dinheiro',pix:'Pix convencional',pix_dynamic:'Pix dinâmico',credit_card:'Cartão de crédito',debit_card:'Cartão de débito',check:'Cheque',bank_slip:'Boleto',bank_transfer:'Transferência',other:'Outra condição'};
export function chargeCondition(charge,payments=[]){
 for(const [index,method] of payments.entries()){
  const piece=method.installments?.find(item=>String(item.id)===String(charge.installment));
  if(piece)return {condition:index+1,number:piece.installment_number||1,count:method.installment_count||method.installments.length||1};
 }
 return {condition:null,number:charge.number||null,count:null};
}
export function chargeHeading(charge,payments=[]){
 const info=chargeCondition(charge,payments);
 return info.condition?`Condição ${info.condition} · Parcela ${info.number}/${info.count}`:info.number?`Parcela ${info.number}`:'Cobrança';
}
export function paymentReceived(method,allocations=[]){
 const ids=new Set((method.installments||[]).map(piece=>String(piece.id)));
 return allocations.filter(row=>ids.has(String(row.installment))).reduce((sum,row)=>sum+Number(row.received||0),0);
}
