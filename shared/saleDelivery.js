export const deliveryModes = Object.freeze({
  a_definir: 'A definir',
  retirada: 'Retirada pelo cliente',
  transportadora: 'Envio por transportadora',
  frota_propria: 'Entrega própria',
});
export function addressSuggestion(data = {}) {
  const a = typeof data?.address === 'object' ? data.address : data || {};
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
