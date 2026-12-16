import test from 'node:test';
import assert from 'node:assert/strict';
import { validateIndustrialQuantity } from '../shared/industrialQuantity.js';
import { normalizeCommercialQuantity } from '../shared/commercialQuantity.js';
test('industrial precision remains independent from indivisible commercial quantities',()=>{
 const unit={code:'UN',is_fractional:false,commercial_precision:0,industrial_precision:6};
 assert.equal(validateIndustrialQuantity('0.333333',unit),'0.333333');
 assert.throws(()=>normalizeCommercialQuantity('0.333333',unit));
 assert.throws(()=>validateIndustrialQuantity('0.3333333',unit),/sem arredondamento/);
 assert.throws(()=>validateIndustrialQuantity('0.123',{...unit,industrial_precision:2}));
 assert.equal(validateIndustrialQuantity('2.000000',{...unit,industrial_precision:0}),'2.000000');
});
