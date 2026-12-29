export const manualResolutionDecisions = {
  not_found: 'Cobrança não localizada na instituição financeira',
  cancelled_externally: 'Cobrança já cancelada na instituição financeira',
  keep_pending: 'Manter pendência para conferência posterior',
};
export const manualResolutionConfirmation = 'Confirmo que realizei a conferência diretamente na instituição financeira e assumo a responsabilidade pela resolução manual desta pendência.';
export function canResolveBankManually(c) {
  return Boolean(c && !c.manual_resolution && ['uncertain','failed','processing','cancel_pending','review'].includes(c.status)
    && (c.attempted_at || c.external_id) && (!c.external_status || ['DELETED','QR_INVALIDATED'].includes(c.external_status))
    && !c.payment_data?.paymentDate && !c.payment_data?.confirmedDate && !c.payment_data?.pix?.payload
    && !c.payment_data?.invoiceUrl && !c.payment_data?.identificationField && !c.payment_data?.barCode && !c.payment_data?.bankSlipUrl && !c.pix_qr_code_id);
}
export const chargeStatusLabel = c => c.manual_resolution && c.status === 'cancelled'
  ? 'Conferência manual concluída' : null;
