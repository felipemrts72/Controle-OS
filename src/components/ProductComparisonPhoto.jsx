import { useEffect,useState } from 'react';
import { api } from '../services/api.js';
export function ProductComparisonPhoto({product}){
 const [src,setSrc]=useState('');
 useEffect(()=>{if(!product.has_photo)return;let active=true,url;api.get('/products/'+product.id+'/photo',{responseType:'blob'}).then(r=>{if(active){url=URL.createObjectURL(r.data);setSrc(url)}}).catch(()=>{});return()=>{active=false;if(url)URL.revokeObjectURL(url)}},[product.id,product.has_photo]);
 return src?<img src={src} alt={'Foto de '+product.name} style={{maxWidth:'100%',maxHeight:180,objectFit:'contain'}}/>:null;
}
