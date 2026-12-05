import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {check} from './saleHub.js';

function key(){
  const configured=process.env.FINANCE_ENCRYPTION_KEY||'';
  check(/^[a-f0-9]{64}$/i.test(configured),'O servidor precisa de FINANCE_ENCRYPTION_KEY para proteger as credenciais.',503);
  return Buffer.from(configured,'hex');
}
export function encryptFinancialSecret(value){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
  const content=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),content]);
}
export function decryptFinancialSecret(value){
  const decipher=createDecipheriv('aes-256-gcm',key(),value.subarray(0,12));
  decipher.setAuthTag(value.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(value.subarray(28)),decipher.final()]).toString('utf8'));
}
