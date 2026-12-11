import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupBrazilianZip } from '../backend/src/services/cepLookup.js';

test('CEP inválido é rejeitado sem consultar serviço externo',async()=>{
  const original=globalThis.fetch;globalThis.fetch=()=>{throw Error('Não deveria consultar')};
  try{assert.equal((await lookupBrazilianZip('123')).status,400)}finally{globalThis.fetch=original}
});

test('CEP completo e CEP genérico preservam somente campos retornados',async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>({ok:true,json:async()=>({logradouro:'Rua A',bairro:'Centro',localidade:'Carlinda',uf:'MT'})});
    assert.deepEqual((await lookupBrazilianZip('78587-000')).body,{found:true,address:'Rua A',neighborhood:'Centro',city:'Carlinda',state:'MT'});
    globalThis.fetch=async()=>({ok:true,json:async()=>({logradouro:'',bairro:'',localidade:'Peixoto de Azevedo',uf:'MT'})});
    assert.deepEqual((await lookupBrazilianZip('78530000')).body,{found:true,address:'',neighborhood:'',city:'Peixoto de Azevedo',state:'MT'});
  }finally{globalThis.fetch=original}
});

test('CEP inexistente e indisponibilidade têm respostas distintas',async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>({ok:true,json:async()=>({erro:true})});
    assert.equal((await lookupBrazilianZip('78530000')).body.found,false);
    globalThis.fetch=async()=>{throw Error('timeout')};
    const unavailable=await lookupBrazilianZip('78530000');
    assert.equal(unavailable.status,503);
    assert.match(unavailable.body.message,/indisponível/);
  }finally{globalThis.fetch=original}
});
