export const asaasPaymentStatus = payment => payment?.deleted === true ? 'DELETED' : String(payment?.status || 'UNKNOWN');
export const cancelledPayment = payment => asaasPaymentStatus(payment) === 'DELETED';
