import {asaasStatusLabel} from './asaasStatus.js';
export function bankChargePresentation(c,today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Cuiaba'}).format(new Date())){
 if(c.manual_resolution&&c.status==='cancelled')return {label:'Conferência manual concluída',tone:'manual'};
 if(c.status==='review')return {label:'Conferência necessária',tone:'review'};
 if(['received','confirmed'].includes(c.status)||['RECEIVED','CONFIRMED','RECEIVED_IN_CASH'].includes(c.external_status))return {label:c.status==='confirmed'||c.external_status==='CONFIRMED'?'Pagamento confirmado':'Recebida',tone:'received'};
 if(c.status==='cancelled'||c.external_status==='DELETED')return {label:c.pix_expired_at?'Expirada':'Cancelada',tone:'cancelled'};
 if(c.status==='uncertain'||c.status==='cancel_pending')return {label:'Conferência necessária',tone:'review'};
 if(['queued','processing','failed'].includes(c.status))return {label:'Emissão não concluída',tone:'pending'};
 if(c.external_status==='OVERDUE'||c.status==='issued'&&String(c.due_on||'').slice(0,10)<today&&c.due_on)return {label:'Vencida',tone:'overdue'};
 if(c.status==='issued'&&(!c.external_status||['PENDING','AWAITING_PAYMENT'].includes(c.external_status)))return {label:'Aguardando pagamento',tone:'pending'};
 return {label:asaasStatusLabel(c.external_status||c.status),tone:'review'};
}
