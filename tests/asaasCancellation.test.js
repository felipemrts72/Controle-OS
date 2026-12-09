import test from 'node:test';
import assert from 'node:assert/strict';
import {asaasPaymentStatus,cancelledPayment} from '../backend/src/services/asaasPaymentState.js';
import {asaasAdapter} from '../backend/src/services/asaasAdapter.js';
import {asaasStatusLabel} from '../shared/asaasStatus.js';

test('boleto and Pix deleted flag overrides overdue or pending status',()=>{
 for(const method of ['BOLETO','PIX'])for(const status of ['OVERDUE','PENDING']){
  const payment={billingType:method,status,deleted:true};
  assert.equal(asaasPaymentStatus(payment),'DELETED');
  assert.equal(cancelledPayment(payment),true);
  assert.equal(asaasStatusLabel(asaasPaymentStatus(payment)),'Cancelado');
 }
});

test('restored payment can regain its bank status only when deleted is false',()=>{
 assert.equal(asaasPaymentStatus({status:'OVERDUE',deleted:false}),'OVERDUE');
 assert.equal(asaasStatusLabel('OVERDUE'),'Vencido');
 assert.equal(asaasPaymentStatus({status:'OVERDUE',deleted:true}),'DELETED');
});

test('adapter uses official GET and DELETE paths and separates Sandbox',async()=>{
 const calls=[];
 const transport=async(url,options)=>{calls.push({url,method:options.method});return {ok:true,json:async()=>({id:'pay_test',status:'OVERDUE',deleted:true})}};
 const api=asaasAdapter({environment:'sandbox',apiKey:'ficticia'},transport);
 assert.equal((await api.cancel('pay_test')).deleted,true);
 assert.equal(asaasPaymentStatus(await api.get('pay_test')),'DELETED');
 assert.deepEqual(calls.map(call=>[new URL(call.url).pathname,call.method]),[['/v3/payments/pay_test','DELETE'],['/v3/payments/pay_test','GET']]);
 assert.ok(calls.every(call=>call.url.startsWith('https://api-sandbox.asaas.com/')));
});

test('existing webhook can be updated through the documented PUT endpoint',async()=>{
 const calls=[];
 const api=asaasAdapter({environment:'sandbox',apiKey:'ficticia'},async(url,options)=>{calls.push({url,method:options.method,body:JSON.parse(options.body)});return {ok:true,json:async()=>({id:'hook_test'})}});
 await api.updateWebhook('hook_test',{events:['PAYMENT_DELETED','PAYMENT_RESTORED']});
 assert.deepEqual(calls.map(call=>[new URL(call.url).pathname,call.method]),[['/v3/webhooks/hook_test','PUT']]);
 assert.deepEqual(calls[0].body.events,['PAYMENT_DELETED','PAYMENT_RESTORED']);
});
