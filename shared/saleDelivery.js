export const deliveryModes = Object.freeze({
  a_definir: 'A definir',
  retirada: 'Retirada pelo cliente',
  transportadora: 'Envio por transportadora',
  frota_propria: 'Entrega própria',
});
export function addressSuggestion(data = {}) {
  const a = data?.address && typeof data.address === 'object' ? data.address : data || {};
  return {
    address: [
      a.street || (typeof a.address === 'string' ? a.address : ''),
      a.number || a.address_number,
      a.neighborhood,
    ]
      .filter(Boolean)
      .join(', '),
    city: a.city || '',
    state: a.state || a.uf || '',
    zip: a.zip_code || a.cep || a.postal_code || '',
    contact: data?.phone || data?.whatsapp || '',
  };
}

export function customerDelivery(value,customer){
 const d=value||{mode:'a_definir'};
 const suggestion=addressSuggestion(customer);
 const alternate=d.different_address ?? ['address','city','state','zip'].some(key=>d[key]&&d[key]!==suggestion[key]);
 return alternate?{...d,different_address:true}:{...d,...suggestion,contact:d.contact||suggestion.contact,different_address:false};
}
