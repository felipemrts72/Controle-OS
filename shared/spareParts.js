import {normalizeCommercialQuantity} from './commercialQuantity.js';
export const relationshipNames={spare_part:'Peça de reposição',component:'Componente',accessory:'Acessório',variant:'Variante do equipamento'};
export const maintenanceTypes=new Set(['spare_part','component','accessory']);
export const editableReferenceQuantity=value=>String(value??'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
export function commercialLine(product,quantity){
  return {...product,id:undefined,_row_key:crypto.randomUUID(),item_type:'product',quantity:normalizeCommercialQuantity(quantity,product.unit),unit_price:product.reference_price??0,discount_amount:0,description:product.description||product.name};
}
export function includeSpareParts(current,products,duplicateMode='sum'){
  const next=current.map(item=>({...item}));
  for(const product of products){
    const line=commercialLine(product,product.quantity);
    const existing=next.find(item=>item.commercial_product_id===line.commercial_product_id&&item.unit===line.unit);
    if(existing&&duplicateMode==='sum'){
      const quantity=Number(normalizeCommercialQuantity(existing.quantity,existing.unit))+Number(line.quantity);
      existing.quantity=normalizeCommercialQuantity(quantity.toFixed(6).replace(/\.?0+$/,''),existing.unit);
    }else next.push(line);
  }
  return next;
}
