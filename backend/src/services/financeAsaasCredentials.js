import { check } from './saleHub.js';

export function asaasCredentialForSave(input,previousToken=null){
 const prefix=input.environment==='production'?'$aact_prod_':'$aact_hmlg_';
 check(['sandbox','production'].includes(input.environment),'Ambiente Asaas inválido.');
 check(typeof input.apiKey==='string'&&input.apiKey.startsWith(prefix)&&input.apiKey.length<=1000,'A chave da API não pertence ao ambiente selecionado. Confira o prefixo e preserve o caractere $.');
 return {apiKey:input.apiKey,webhookToken:previousToken||null};
}
