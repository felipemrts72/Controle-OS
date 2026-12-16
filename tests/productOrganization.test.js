import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateGroups } from '../shared/productDuplicates.js';
import { normalizeCommercialQuantity,commercialQuantityStep } from '../shared/commercialQuantity.js';
test('empty units never establish high confidence',()=>{
 const groups=duplicateGroups([{id:'a',name:'Eixo 100',type:'manufactured'},{id:'b',name:'Eixo 100',type:'manufactured'}]);
 assert.equal(groups[0].category,'coincident');
});
test('generic names require specification review',()=>{
 const groups=duplicateGroups([{id:'a',name:'Base',type:'manufactured',measurement_unit_code:'UN'},{id:'b',name:'Base',type:'manufactured',measurement_unit_code:'UN'}]);
 assert.equal(groups[0].category,'coincident');
});
test('coincident names form a single comparison group',()=>{
 const groups=duplicateGroups(['a','b','c'].map(id=>({id,name:'Eixo 100',type:'manufactured',measurement_unit_code:'UN'})));
 assert.equal(groups.length,1);assert.equal(groups[0].products.length,3);
 assert.deepEqual(groups[0].ids,['a','b','c']);
});
test('configured commercial precision is independent of industrial precision',()=>{
 const unit={code:'KG',is_fractional:true,commercial_precision:2,industrial_precision:6};
 assert.equal(normalizeCommercialQuantity('1,25',unit),'1.25');
 assert.throws(()=>normalizeCommercialQuantity('1.234',unit));
 assert.equal(unit.industrial_precision,6);
 assert.equal(commercialQuantityStep({...unit,commercial_precision:4}),'0.0001');
 assert.throws(()=>normalizeCommercialQuantity('1.5',{...unit,is_fractional:false}));
});
