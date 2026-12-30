import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentSchedule} from '../shared/paymentSchedule.js';
import {creditCardSummary} from '../shared/creditCard.js';
import {customerDelivery} from '../shared/saleDelivery.js';
import {assertProductChangeSafety} from '../backend/src/services/productSafetyService.js';
test('cartão rejeita vazio, zero, decimal e acima do limite sem corrigir o valor',()=>{
 for(const installment_count of ['',0,'0',13,16,'1.5','abc'])assert.throws(()=>paymentSchedule({method_type:'credit_card',installment_count},850000),/1 a 12/);
 for(const installment_count of [1,3,6,8,12]){const s=paymentSchedule({method_type:'credit_card',installment_count},850000);assert.equal(s.count,installment_count);assert.equal(s.installments[0].amount,'8500.00');assert.equal(creditCardSummary(8500,installment_count),installment_count+'x');}
});
test('endereço padrão, alternativo, retorno e legado preservam logística',()=>{
 const customer={address:{street:'Rua A',number:'10',city:'Cuiabá',state:'MT',zip_code:'78000000'}};
 const base=customerDelivery({mode:'frota_propria',carrier:'Transportador',gross_weight_kg:25},customer);
 assert.equal(base.address,'Rua A, 10');assert.equal(base.different_address,false);assert.equal(base.gross_weight_kg,25);
 const alt=customerDelivery({...base,address:'Rua B',different_address:true},customer);assert.equal(alt.address,'Rua B');
 assert.equal(customerDelivery({...alt,different_address:false},customer).address,'Rua A, 10');
 assert.equal(customerDelivery({mode:'transportadora',address:'Legado',carrier:'X'},customer).address,'Legado');
 assert.equal(customer.address.street,'Rua A');assert.equal(customerDelivery(undefined,null).mode,'a_definir');
});
test('tipo e campos omitidos não bloqueiam cadastro; unidade e desativação mantêm proteção',async()=>{
 const previous={id:'fixture',type:'resale',measurement_unit_code:'UN',is_active:true};let calls=0;
 const units=[{code:'UN',name:'Unidade',aliases:[]},{code:'KG',name:'Quilograma',aliases:[]}];
 const client={query:async sql=>{if(sql.includes('FROM measurement_units'))return {rows:units};calls++;return {rowCount:1,rows:[{}]}}};
 await assertProductChangeSafety(client,previous,{type:'manufactured'});assert.equal(calls,0);
 await assertProductChangeSafety(client,previous,{...previous,type:'manufactured'});assert.equal(calls,0);
 await assert.rejects(()=>assertProductChangeSafety(client,previous,{...previous,measurement_unit_code:'KG'}),/produção/);
 await assert.rejects(()=>assertProductChangeSafety(client,previous,{...previous,is_active:false}),/produção/);
 const quotesOnly={query:async sql=>({rowCount:sql.includes('commercial_quotes')?1:0,rows:sql.includes('FROM measurement_units')?units:[]})};
 await assert.rejects(()=>assertProductChangeSafety(quotesOnly,previous,{...previous,is_active:false}),/orçamento aberto/);
});
