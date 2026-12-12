import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryData} from '../backend/src/services/saleDelivery.js';

test('entrega preserva transportadora, destino e peso sem exigir dados ainda desconhecidos',()=>{
 const data=deliveryData({mode:'transportadora',carrier:'Transportadora teste',carrier_id:'00000000-0000-4000-8000-000000000004',city:'Peixoto de Azevedo',state:'mt',estimated_weight_kg:'2,500',weight_missing_items:'1',volume_quantity:'2'});
 assert.equal(data.carrier,'Transportadora teste');assert.equal(data.state,'MT');assert.equal(data.estimated_weight_kg,2.5);assert.equal(data.weight_missing_items,1);assert.equal(data.volume_quantity,2);
 assert.deepEqual(deliveryData({mode:'retirada'}),{mode:'retirada'});
 assert.throws(()=>deliveryData({mode:'transportadora',volume_quantity:'1.5'}),/inteira/);
 assert.throws(()=>deliveryData({mode:'transportadora',estimated_weight_kg:'-1'}),/Revise/);
});
