import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {savePayable,recordPayment} from '../backend/src/services/financePayables.js';
import {parseInvoiceXml} from '../backend/src/services/financeXmlService.js';
import {pixPayload} from '../backend/src/services/financePix.js';
import {asaasAdapter} from '../backend/src/services/asaasAdapter.js';

export async function checkFinance({db,actor,transaction,token,restricted,base}){
  const call=async(path,method='GET',body,auth=token,expected=200)=>{
    const response=await fetch(base+'/api/finance/'+path,{method,headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
    assert.equal(response.status,expected,path+' '+await response.clone().text());return response.json();
  };
  assert.ok(Array.isArray(await call('payables')));
  await call('payables','GET',null,restricted,403);
  const bank=await call('integrations');
  assert.equal(bank.items.length,0);
  assert.deepEqual(await call('charge-options'),[]);
  assert.ok((await call('preferences')).reminders.length);
  const payload=pixPayload({active:true,pix_key:'12345678000195',beneficiary:'Empresa QA',city:'Cuiaba'},'10.00');
  assert.match(payload,/^000201/);assert.match(payload,/6304[0-9A-F]{4}$/);
  const requests=[];
  const adapter=asaasAdapter({environment:'sandbox',apiKey:'ficticia'},async(url,options)=>{
    requests.push({url,options});return {ok:true,json:async()=>({id:'pay_qa',deleted:true})};
  });
  await adapter.create({customer:'cus_qa',billingType:'BOLETO',value:10,dueDate:'2031-01-12',externalReference:'qa'});
  await adapter.pix('pay_qa');await adapter.cancel('pay_qa');
  assert.equal(requests[0].options.method,'POST');
  assert.ok(requests.every(x=>x.url.startsWith('https://api-sandbox.asaas.com/v3/')));
  const p=await transaction(c=>savePayable(c,null,{description:'Aluguel fictício QA',amount:'1000.00',due_on:'2031-01-12',calendar_enabled:true},actor));
  const before=(await db.query('SELECT calendar_series_id FROM finance_payables WHERE id=$1',[p.id])).rows[0];
  assert.ok(before.calendar_series_id);
  const payment={key:randomUUID(),principal:'400.00',interest:'10.00',fine:'0',discount:'5.00',paid_on:'2026-12-01',method:'Pix'};
  await recordPayment(p.id,payment,actor);
  await recordPayment(p.id,payment,actor);
  await assert.rejects(recordPayment(p.id,{...payment,principal:'401.00'},actor),/Identificador/);
  assert.equal((await db.query('SELECT balance FROM finance_payable_balances WHERE id=$1',[p.id])).rows[0].balance,'600.00');
  await assert.rejects(recordPayment(p.id,{...payment,key:randomUUID(),principal:'601'},actor),/saldo/);
  await transaction(c=>savePayable(c,p.id,{...p,amount:'1000',due_on:'2031-02-12',version:1},actor));
  assert.equal((await db.query('SELECT calendar_series_id FROM finance_payables WHERE id=$1',[p.id])).rows[0].calendar_series_id,before.calendar_series_id);
  await recordPayment(p.id,{...payment,key:randomUUID(),principal:'600',interest:'0',discount:'0'},actor);
  assert.equal((await db.query('SELECT status FROM finance_payable_balances WHERE id=$1',[p.id])).rows[0].status,'Pago');
  assert.ok((await db.query('SELECT completed_at FROM calendar_exceptions WHERE series_id=$1 AND NOT cancelled',[before.calendar_series_id])).rows[0].completed_at);
  assert.throws(()=>parseInvoiceXml(Buffer.from('<!DOCTYPE a [<!ENTITY b SYSTEM "file:///secret">]><a>&b;</a>'),'12345678000195'),/entidades/);
  assert.throws(()=>parseInvoiceXml(Buffer.from('<broken>'),'12345678000195'),/inválido/);
  const stem='5126121234567800019555001000000001112345678';
  let weighted=0;for(let i=42;i>=0;i--)weighted+=Number(stem[i])*(2+((42-i)%8));
  const mod=11-weighted%11,key=stem+(mod>=10?0:mod);
  const xml=Buffer.from(`<nfeProc><NFe><infNFe Id="NFe${key}"><ide><mod>55</mod><nNF>1</nNF><serie>1</serie></ide><emit><CNPJ>12345678000195</CNPJ><xNome>Fornecedor QA</xNome></emit><dest><CNPJ>98765432000100</CNPJ></dest><total><ICMSTot><vNF>10.00</vNF></ICMSTot></total><det nItem="1"><prod><xProd>Insumo QA</xProd></prod></det><cobr><dup><nDup>001</nDup><dVenc>2031-01-12</dVenc><vDup>10.00</vDup></dup></cobr></infNFe></NFe><protNFe><infProt><chNFe>${key}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`);
  const parsed=parseInvoiceXml(xml,'98765432000100');assert.equal(parsed.installments[0].amount,'10.00');
  assert.throws(()=>parseInvoiceXml(xml,'11111111000111'),/destinatário/);
  await db.query('INSERT INTO company_settings(singleton_key,cnpj) VALUES(true,$1) ON CONFLICT(singleton_key) DO UPDATE SET cnpj=EXCLUDED.cnpj',['98765432000100']);
  const upload=async()=>{
    const r=await fetch(base+'/api/finance/invoices/import',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/xml'},body:xml});
    assert.equal(r.status,200,await r.clone().text());return r.json();
  };
  const imported=await upload();assert.equal(imported.duplicate,false);
  assert.equal((await upload()).duplicate,true);
  const review=await call('invoices/'+imported.id);assert.equal(review.document.items[0].product.xProd,'Insumo QA');
  await call('invoices/'+imported.id+'/confirm','POST',{without_obligation:true,justification:'Nota fictícia de validação'},token,200);
  assert.equal((await call('invoices/'+imported.id)).status,'without_obligation');
  console.log('PASS financeiro: pagamento parcial e integral, idempotência, saldo, vencimento, calendário e rejeição de XML inseguro.');
}
