import {query} from '../database/pool.js';
import {assertCommercialChargeAccess} from './commercialChargeAuthorization.js';
import {requestCharge,processCharge} from './financeCharges.js';
import {commercialBankOptions,chooseCommercialBank} from './commercialBankService.js';
import {httpError} from '../utils/httpError.js';
export function presentCommercialCharge(row,now=Date.now()){
 const expired=row.pix_expires_at&&new Date(row.pix_expires_at).getTime()<=now;
 const hidden=row.method==='PIX'&&(expired||['received','confirmed','cancelled','review'].includes(row.status));
 return {...row,server_now:new Date(now).toISOString(),payment_data:hidden?{...row.payment_data,pix:undefined,invoiceUrl:undefined}:row.payment_data};
}
export async function commercialSaleCharges(id){return (await query('SELECT id,installment,method,amount,due_on,status,manual_resolution,external_status,payment_data,failure,pix_expires_at,pix_expired_at,replaces_charge_id FROM finance_charges WHERE sale_id=$1 ORDER BY due_on,created_at',[id])).rows.map(row=>presentCommercialCharge(row));}
export async function regenerateCommercialPix(saleId,chargeId,user){
 const sale=(await query('SELECT id,approved_by,status FROM commercial_sales WHERE id=$1',[saleId])).rows[0];
 assertCommercialChargeAccess(user,sale);if(sale?.status!=='confirmed')throw httpError(409,'A venda precisa estar ativa.');
 let charge=(await query("SELECT * FROM finance_charges WHERE id=$1 AND sale_id=$2 AND method='PIX'",[chargeId,saleId])).rows[0];
 if(!charge?.pix_expires_at||new Date(charge.pix_expires_at).getTime()>Date.now())throw httpError(409,'O Pix ainda está válido.');
 // Reconcile the old bank object; a visual timer is never proof of cancellation.
 await query('UPDATE finance_charges SET next_attempt=now() WHERE id=$1',[charge.id]);await processCharge(charge.id);
 charge=(await query('SELECT * FROM finance_charges WHERE id=$1',[charge.id])).rows[0];
 if(charge.status!=='cancelled'||charge.anonymous_pix&&charge.attempted_at&&!charge.pix_invalidated_at||!charge.anonymous_pix&&charge.external_id&&charge.external_status!=='DELETED')throw httpError(409,['received','confirmed','review'].includes(charge.status)?'O Pix possui pagamento confirmado ou em conferência. Não será emitida outra cobrança.':'Cancelamento ainda não confirmado pela instituição. Aguarde a conferência.');
 const option=chooseCommercialBank(await commercialBankOptions(),'PIX');
 const replacement=await requestCharge(saleId,{installment:charge.installment,method:'PIX',integration_id:option.integration_id,confirmed:true,commercial:true,pix_window:true,replaces_charge_id:charge.id},user);
 await processCharge(replacement.id);return {charges:await commercialSaleCharges(saleId)};
}
