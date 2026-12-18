import { createHash } from 'node:crypto';
import { localDay } from '../../../shared/calendar.js';
import { receive, installments } from './saleHub.js';
import { logAudit } from './auditService.js';

const labels = { cash: 'Dinheiro', pix: 'Pix', debit_card: 'Cartão', credit_card: 'Cartão', bank_transfer: 'Transferência bancária', other: 'Outra' };
const day = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);

// Called only by a confirmed commercial operation, never by a read or scheduled job.
export function immediatePaymentSlots(snapshot, today = localDay('America/Cuiaba')) {
  return snapshot.flatMap(method => {
    const date = day(method.first_due_date) || day(method.installments?.[0]?.due_date) || today;
    return (method.installments || []).filter(piece => {
      const type = piece.payment_type || method.method_type;
      if (!labels[type] || type === 'pix' && piece.bank_account_id) return false;
      // Card installments describe the operator's settlement, not customer debt.
      return (type === 'credit_card' ? date : day(piece.due_date) || date) === today;
    }).map(piece => ({ ...piece, method: labels[piece.payment_type || method.method_type], date: today }));
  });
}

export async function recordImmediateSaleReceipts(db, sale, actor, snapshot = sale.payment_methods_snapshot) {
  const schedule = await installments(db, sale.id);
  for (const piece of immediatePaymentSlots(snapshot || [])) {
    const remaining = schedule.find(slot => slot.installment === piece.id)?.remaining;
    if (!(Number(remaining) > 0)) continue;
    const hex = createHash('sha256').update(`commercial-finalization:${sale.id}:${piece.id}`).digest('hex');
    const key = `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
    const note = 'Recebimento declarado automaticamente na confirmação comercial; sem confirmação bancária integrada.';
    await receive(sale.id, { key, amount: String(remaining), date: piece.date, method: piece.method, installment: piece.id, note }, actor, db);
    await logAudit(db, { entityType: 'commercial_sale', entityId: sale.id, action: 'commercial_payment_declared', userId: actor,
      newValue: { receipt_id: key, installment: piece.id, amount: remaining, method: piece.method, institution_id: piece.bank_account_id || null, source: 'commercial_confirmation' } });
  }
}
