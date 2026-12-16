import { cancelledPayment,needsPaymentInstructions } from './asaasPaymentState.js';
export async function boletoInstructions(api,payment){
 if(cancelledPayment(payment)||!needsPaymentInstructions(payment))return null;
 const data=await api.identificationField(payment.id);
 if(typeof data?.identificationField!=='string'||!/^\d{44,48}$/.test(data.identificationField.replace(/\D/g,'')))throw new Error('A instituição não confirmou a linha digitável.');
 return {identificationField:data.identificationField,barCode:data.barCode||null,nossoNumero:data.nossoNumero||null};
}
