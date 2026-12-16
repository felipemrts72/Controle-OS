export const normalizeProductName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\bPCA\b/g,'PECA').replace(/\bCJ\b/g,'CONJUNTO').replace(/[^A-Z0-9]+/g,' ').trim().replace(/\s+/g,' ');
export function duplicateGroups(products){
 const groups=[];
 for(let i=0;i<products.length;i++)for(let j=i+1;j<products.length;j++){
  const a=products[i],b=products[j],x=normalizeProductName(a.name),y=normalizeProductName(b.name);
  if(!x||!y)continue;
  const exact=x===y;
  const grams=s=>new Set(Array.from({length:Math.max(0,s.length-1)},(_,k)=>s.slice(k,k+2)));
  const gx=grams(x),gy=grams(y),score=2*[...gx].filter(g=>gy.has(g)).length/(gx.size+gy.size||1);
  if(!exact&&(x.length<8||y.length<8||x.split(' ')[0]!==y.split(' ')[0]||score<.84))continue;
  const compatible=Boolean(a.measurement_unit_code)&&a.measurement_unit_code===b.measurement_unit_code&&a.type===b.type;
  const generic=/^(BASE|CAIXA DO MOINHO|BATERIAS MARTElOS)$/i.test(x);
  const ids=[a.id,b.id].sort();
  const complete=p=>Boolean(p.internal_code&&p.measurement_unit_code&&p.type&&p.sector_id&&p.unit_weight_kg!=null&&p.review_status==='approved');
  const suggested=complete(a)!==complete(b)?(complete(a)?a:b):null;
  groups.push({key:ids.join(':'),ids,category:exact?(compatible&&!generic?'high':'coincident'):'similar',reason:exact?'Nome coincidente; conferir especificações, material, dimensão e aplicação.':'Semelhança textual; não comprova equivalência.',products:[a,b],suggested_id:compatible?suggested?.id||null:null,suggestion_reason:compatible&&suggested?'Cadastro com código, unidade, tipo, peso, setor e revisão completos; sugestão sujeita à conferência administrativa.':null});
 }
 const exact=new Map(),similar=[];
 for(const group of groups){const name=normalizeProductName(group.products[0].name);if(group.products.every(p=>normalizeProductName(p.name)===name)){if(!exact.has(name))exact.set(name,{products:new Map(),allHigh:true});const entry=exact.get(name);entry.allHigh&&=group.category==='high';for(const product of group.products)entry.products.set(product.id,product);}else similar.push(group);}
 const combined=[...exact.values()].map(entry=>{
  const items=[...entry.products.values()].sort((a,b)=>a.id.localeCompare(b.id)),ids=items.map(p=>p.id);
  const complete=items.filter(p=>p.internal_code&&p.measurement_unit_code&&p.type&&p.sector_id&&p.unit_weight_kg!=null&&p.review_status==='approved');
  const candidate=complete.length===1&&new Set(items.map(p=>p.measurement_unit_code)).size===1?complete[0]:null;
  return {key:ids.join(':'),ids,products:items,category:entry.allHigh?'high':'coincident',reason:'Grupo de nomes coincidentes; conferir especificações, material, dimensão e aplicação.',suggested_id:candidate?.id||null,suggestion_reason:candidate?'Único cadastro com código, unidade, tipo, peso, setor e revisão completos; decisão administrativa necessária.':null};
 });
 return [...combined,...similar];
}
