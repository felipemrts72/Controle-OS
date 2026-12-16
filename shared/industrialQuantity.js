export function validateIndustrialQuantity(value,unit){
 const precision=Number(unit?.industrial_precision);
 if(!Number.isInteger(precision)||precision<0||precision>6)throw new Error('Precisão industrial inválida.');
 const raw=String(value??'').trim().replace(',','.');
 const normalized=raw.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
 const pattern=precision===0?/^\d+$/:new RegExp(`^\\d+(?:\\.\\d{1,${precision}})?$`);
 if(!pattern.test(normalized)||Number(normalized)<=0)throw new Error(`A quantidade industrial em ${unit.code} aceita até ${precision} casas decimais, sem arredondamento automático.`);
 return raw;
}
