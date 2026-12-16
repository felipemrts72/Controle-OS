import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBlockers } from '../backend/src/services/productMergeService.js';
const products=[{id:'a',type:'manufactured',measurement_unit_code:'UN',is_active:true},{id:'b',type:'manufactured',measurement_unit_code:'UN',is_active:true}];
test('supports only secondaries without references',()=>{
 assert.deepEqual(mergeBlockers(products,[],'a'),[]);
 assert.equal(mergeBlockers(products,[{table_name:'sold_items',column_name:'product_id',rows:[{product_id:'b',count:1}]}],'a').length,1);
 assert.deepEqual(mergeBlockers(products,[{table_name:'sold_items',column_name:'product_id',rows:[{product_id:'a',count:1}]}],'a'),[]);
});
test('blocks incompatible units and inactive primary',()=>{
 assert.ok(mergeBlockers([products[0],{...products[1],measurement_unit_code:'KG'}],[],'a').length);
 assert.ok(mergeBlockers([products[0],{...products[1],measurement_unit_code:null}],[],'a').length);
 assert.ok(mergeBlockers([{...products[0],is_active:false},products[1]],[],'a').length);
});
