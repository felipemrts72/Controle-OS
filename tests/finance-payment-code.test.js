import assert from 'node:assert/strict';
import test from 'node:test';
import { validPaymentCode } from '../shared/finance.js';

test('aceita linha digitável bancária com ou sem formatação', () => {
  const code = '00190500954014481606906809350314337370000000100';
  assert.equal(validPaymentCode(code), true);
  assert.equal(validPaymentCode('00190.50095 40144.816069 06809.350314 3 37370000000100'), true);
});

test('rejeita alteração dos dígitos verificadores e caracteres indevidos', () => {
  const code = '00190500954014481606906809350314337370000000100';
  assert.equal(validPaymentCode(code.slice(0, 9) + '6' + code.slice(10)), false);
  assert.equal(validPaymentCode(code.slice(0, 32) + '4' + code.slice(33)), false);
  assert.equal(validPaymentCode(code + 'x'), false);
});
