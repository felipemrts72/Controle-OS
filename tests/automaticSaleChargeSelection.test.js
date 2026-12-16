import test from 'node:test';
import assert from 'node:assert/strict';
import {selectChargeIntegration} from '../backend/src/services/automaticSaleCharges.js';
test('preserves the selected bank and never silently substitutes it',()=>{
 const options=[{account_id:'a',account_default:true},{account_id:'b'}];
 assert.equal(selectChargeIntegration(options,'b').account_id,'b');
 assert.equal(selectChargeIntegration(options,null).account_id,'a');
 assert.throws(()=>selectChargeIntegration(options,'inactive'),/selecionada não está ativa/);
 assert.equal(selectChargeIntegration([{account_id:'a',preference_default:'b'},{account_id:'b'}],null).account_id,'b');
});
