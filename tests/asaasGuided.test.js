import test from 'node:test';
import assert from 'node:assert/strict';
import {asaasAdapter} from '../backend/src/services/asaasAdapter.js';

test('Asaas uses official environment URLs and headers',async()=>{
 const calls=[];const transport=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({data:[],id:'wh_qa'})}};
 const api=asaasAdapter({environment:'sandbox',apiKey:'$aact_hmlg_qa'},transport);
 await api.test();await api.webhooks();await api.createWebhook({name:'OliMen Gestão',url:'https://example.com/hook',email:'qa@example.com',enabled:true,interrupted:false,authToken:'x'.repeat(64),events:['PAYMENT_RECEIVED'],sendType:'SEQUENTIALLY',apiVersion:3});
 await api.identificationField('pay_qa');await api.pix('pay_qa');await api.cancel('pay_qa');
 assert.deepEqual(calls.map(x=>new URL(x.url).pathname),['/v3/customers','/v3/webhooks','/v3/webhooks','/v3/payments/pay_qa/identificationField','/v3/payments/pay_qa/pixQrCode','/v3/payments/pay_qa']);
 assert.ok(calls.every(x=>x.url.startsWith('https://api-sandbox.asaas.com/v3/')));
 assert.ok(calls.every(x=>x.options.headers.access_token==='$aact_hmlg_qa'&&x.options.headers['User-Agent']==='OliMen-Gestao/1.0'));
 assert.equal(calls[2].options.method,'POST');assert.equal(JSON.parse(calls[2].options.body).authToken.length,64);
 const prod=asaasAdapter({environment:'production',apiKey:'$aact_prod_qa'},transport);await prod.test();assert.ok(calls.at(-1).url.startsWith('https://api.asaas.com/v3/'));
});
test('Asaas errors are sanitized',async()=>{
 const api=asaasAdapter({environment:'sandbox',apiKey:'secret'},async()=>({ok:false,status:401,json:async()=>({secret:'should never appear'})}));
 await assert.rejects(api.test(),error=>{assert.equal(error.status,401);assert.ok(!error.message.includes('should never appear'));return true});
});
