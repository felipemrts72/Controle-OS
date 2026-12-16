import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { optimizeCatalogImage } from '../backend/src/services/pdf/catalogImageOptimization.js';
test('preserves dimensions, transparency and original buffers',async()=>{
 const transparent=await sharp({create:{width:40,height:30,channels:4,background:{r:30,g:50,b:70,alpha:.5}}}).png().toBuffer();
 const before=Buffer.from(transparent),after=await optimizeCatalogImage(transparent);
 assert.deepEqual(transparent,before);assert.deepEqual(after,before);
 const meta=await sharp(after).metadata();assert.equal(meta.width,40);assert.equal(meta.height,30);assert.equal(meta.hasAlpha,true);
});
