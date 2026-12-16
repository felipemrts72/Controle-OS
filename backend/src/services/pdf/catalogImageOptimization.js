import sharp from 'sharp';
import { createHash } from 'node:crypto';

const cache=new Map();
let cacheBytes=0;
const maxBytes=32*1024*1024;
export async function optimizeCatalogImage(original){
 const key=createHash('sha256').update(original).digest('hex');
 const existing=cache.get(key);
 if(existing){cache.delete(key);cache.set(key,existing);return existing;}
 const metadata=await sharp(original).metadata();
 // Preserve dimensions and transparency. Originals and their provenance hashes stay intact.
 let output=original;
 if(!metadata.hasAlpha&&['png','webp'].includes(metadata.format)){
  const jpeg=await sharp(original).jpeg({quality:95,chromaSubsampling:'4:4:4'}).toBuffer();
  if(jpeg.length<original.length)output=jpeg;
 }else if(metadata.format==='webp')output=await sharp(original).png().toBuffer();
 if(output.length<=maxBytes){while(cacheBytes+output.length>maxBytes&&cache.size){const first=cache.keys().next().value;cacheBytes-=cache.get(first).length;cache.delete(first);}cache.set(key,output);cacheBytes+=output.length;}
 return output;
}
export async function optimizePdfBrandImage(original){
 if(!Buffer.isBuffer(original)||!original.length)return original;
 // Header logos occupy at most 76 pt. 600 px exceeds 500 dpi at that width.
 const key='brand:'+createHash('sha256').update(original).digest('hex');
 if(cache.has(key))return cache.get(key);
 const image=sharp(original),metadata=await image.metadata();
 if((metadata.width||0)<=600&&(metadata.height||0)<=600)return original;
 const output=await image.resize({width:600,height:600,fit:'inside',withoutEnlargement:true}).png({compressionLevel:9,adaptiveFiltering:true}).toBuffer();
 if(output.length>=original.length)return original;
 if(cacheBytes+output.length<=maxBytes){cache.set(key,output);cacheBytes+=output.length;}
 return output;
}
