import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialQuantityScale,commercialQuantityStep,normalizeCommercialQuantity,formatCommercialQuantity } from '../shared/commercialQuantity.js';

test('unidades indivisíveis exigem inteiro positivo',()=>{
  for(const unit of ['UN','PC','CJ','JG']){
    assert.equal(commercialQuantityScale(unit),0);
    assert.equal(commercialQuantityStep(unit),'1');
    assert.equal(normalizeCommercialQuantity('2',unit),'2');
    assert.throws(()=>normalizeCommercialQuantity('1.001',unit),/inteiro positivo/);
    assert.throws(()=>normalizeCommercialQuantity('0',unit),/inteiro positivo/);
    assert.equal(formatCommercialQuantity(2,unit),'2');
  }
});
test('KG usa centésimos e formato brasileiro',()=>{
  assert.equal(commercialQuantityScale('KG'),2);
  assert.equal(commercialQuantityStep('KG'),'0.01');
  assert.equal(normalizeCommercialQuantity('10,50','KG'),'10.50');
  assert.equal(formatCommercialQuantity(10.5,'KG'),'10,50');
  assert.throws(()=>normalizeCommercialQuantity('1,001','KG'),/duas casas|2 casas/);
});
