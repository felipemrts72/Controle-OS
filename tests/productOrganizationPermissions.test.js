import test from 'node:test';
import assert from 'node:assert/strict';
import { requirePermission } from '../backend/src/middlewares/authMiddleware.js';
test('administrative actions require their specific permissions',()=>{
 for(const code of ['measurement_units.manage','products.organization.manage','products.merge.manage']){
  let error;
  requirePermission(code)({user:{permissions:['commercial.sales.create','products.view']}},{},value=>{error=value});assert.equal(error.status,403);
  error=null;requirePermission(code)({user:{permissions:[code]}},{},value=>{error=value});assert.equal(error,undefined);
 }
});
