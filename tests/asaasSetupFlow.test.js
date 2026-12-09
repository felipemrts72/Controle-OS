import test from 'node:test';
import assert from 'node:assert/strict';
import { asaasCredentialForSave } from '../backend/src/services/financeAsaasCredentials.js';
import { encryptFinancialSecret, decryptFinancialSecret } from '../backend/src/services/financeSecrets.js';

test('fresh Sandbox account saves API key with no webhook token',()=>{
 const previous=process.env.FINANCE_ENCRYPTION_KEY;
 try{
  process.env.FINANCE_ENCRYPTION_KEY='a'.repeat(64);
  const input={environment:'sandbox',apiKey:'$aact_hmlg_test-only',webhookToken:''};
  const normalized=asaasCredentialForSave(input);
  assert.deepEqual(normalized,{apiKey:input.apiKey,webhookToken:null});
  const encrypted=encryptFinancialSecret(normalized);
  assert.ok(!encrypted.toString('utf8').includes(input.apiKey));
  assert.deepEqual(decryptFinancialSecret(encrypted),normalized);
  assert.equal(asaasCredentialForSave({...input,apiKey:'$aact_hmlg_replaced'},'manual-token').webhookToken,'manual-token');
  assert.throws(()=>asaasCredentialForSave({...input,apiKey:'$aact_prod_wrong'}),/ambiente/);
 }finally{if(previous===undefined)delete process.env.FINANCE_ENCRYPTION_KEY;else process.env.FINANCE_ENCRYPTION_KEY=previous}
});
