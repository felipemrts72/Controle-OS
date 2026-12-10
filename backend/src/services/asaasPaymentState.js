export const asaasPaymentStatus = payment => payment?.deleted === true ? 'DELETED' : String(payment?.status || 'UNKNOWN');
export const cancelledPayment = payment => asaasPaymentStatus(payment) === 'DELETED';
export const needsPaymentInstructions = payment => !['DELETED','RECEIVED','CONFIRMED','REFUNDED','PARTIALLY_REFUNDED'].includes(asaasPaymentStatus(payment));
