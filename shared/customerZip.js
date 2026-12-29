export function applyZipAddress(current,data,requestedZip){
 if(!data?.found||String(current.zip_code||'').replace(/\D/g,'')!==requestedZip)return current;
 const next={...current};for(const field of ['address','neighborhood','city','state'])next[field]=typeof data[field]==='string'?data[field]:'';
 return next;
}
export const zipReviewMessage='Endereço atualizado pelo CEP. Confira o número e o complemento antes de salvar.';
