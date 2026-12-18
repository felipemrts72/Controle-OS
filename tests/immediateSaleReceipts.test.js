import test from 'node:test';
import assert from 'node:assert/strict';
import { immediatePaymentSlots } from '../backend/src/services/immediateSaleReceipts.js';
const today = '2026-12-18';
const payment = (method_type, due_date = today, bank_account_id = null) => ({ method_type, first_due_date: due_date, installments: [{ id: '1', amount: '320.00', due_date, bank_account_id }] });
for (const method of ['cash','pix','debit_card','credit_card','bank_transfer','other']) {
  test(`${method}: confirmação hoje recebe e data futura permanece pendente`, () => {
    assert.equal(immediatePaymentSlots([payment(method)], today).length, 1);
    assert.equal(immediatePaymentSlots([payment(method, '2026-12-22')], today).length, 0);
  });
}
test('boleto e Pix integrado não recebem pela emissão', () => {
  assert.deepEqual(immediatePaymentSlots([payment('bank_slip'), payment('pix', today, 'asaas')], today), []);
});
test('crédito parcelado recebe comercialmente todas as parcelas da operação de hoje', () => {
  const card = payment('credit_card');
  card.installments.push({ id: '2', amount: '320.00', due_date: '2027-01-18' });
  assert.equal(immediatePaymentSlots([card], today).length, 2);
});
test('misto recebe apenas modalidades manuais confirmadas hoje', () => {
  const slots = immediatePaymentSlots([payment('cash'), payment('pix'), payment('bank_slip'), payment('pix', today, 'asaas')], today);
  assert.equal(slots.reduce((sum, slot) => sum + Number(slot.amount), 0), 640);
});
test('data ausente usa hoje; data antiga nunca recebe por passagem do tempo', () => {
  assert.equal(immediatePaymentSlots([payment('cash', null)], today).length, 1);
  assert.equal(immediatePaymentSlots([payment('cash', '2026-12-17')], today).length, 0);
});
