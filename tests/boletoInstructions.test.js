import test from 'node:test';
import assert from 'node:assert/strict';
import { boletoInstructions } from '../backend/src/services/boletoInstructions.js';
test('uses provider instructions and never synthesizes a boleto',async()=>{
 let calls=0;const value='1'.repeat(47),api={identificationField:async id=>{calls++;assert.equal(id,'provider-id');return {identificationField:value,barCode:'2'.repeat(44)}}};
 assert.equal((await boletoInstructions(api,{id:'provider-id',status:'PENDING'})).identificationField,value);
 assert.equal(await boletoInstructions(api,{id:'provider-id',status:'RECEIVED'}),null);
 assert.equal(await boletoInstructions(api,{id:'provider-id',status:'PENDING',deleted:true}),null);
 assert.equal(calls,1);
 await assert.rejects(()=>boletoInstructions({identificationField:async()=>({})},{id:'provider-id',status:'PENDING'}),/não confirmou/);
});
