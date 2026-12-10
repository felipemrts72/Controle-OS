import test from 'node:test';
import assert from 'node:assert/strict';
import {asaasPaymentStatus,needsPaymentInstructions} from '../backend/src/services/asaasPaymentState.js';

test('received Pix and boleto persist their status without requiring payment instructions',()=>{
 for(const billingType of ['PIX','BOLETO'])for(const status of ['RECEIVED','CONFIRMED']){
  const payment={id:'pay_test',billingType,status,deleted:false};
  assert.equal(asaasPaymentStatus(payment),status);
  assert.equal(needsPaymentInstructions(payment),false);
 }
});

test('only unpaid charges request QR code or boleto details',()=>{
 for(const status of ['PENDING','OVERDUE'])assert.equal(needsPaymentInstructions({status,deleted:false}),true);
 for(const status of ['RECEIVED','CONFIRMED','REFUNDED','PARTIALLY_REFUNDED'])assert.equal(needsPaymentInstructions({status,deleted:false}),false);
 assert.equal(needsPaymentInstructions({status:'OVERDUE',deleted:true}),false);
});
