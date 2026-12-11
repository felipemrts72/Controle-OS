import { isValidCpf, isValidCnpj, normalizeCustomerDocument } from './customerService.js';

export function missingBoletoCustomerFields(customer) {
  const address = customer?.address || {};
  const tax = normalizeCustomerDocument(customer?.tax_id);
  const missing = [];
  if (!customer?.id) missing.push('cliente identificado');
  if (!customer?.name?.trim()) missing.push('nome completo ou razão social');
  if (!tax || !(isValidCpf(tax) || isValidCnpj(tax))) missing.push('CPF ou CNPJ válido');
  const phone=String(customer?.phone||'').replace(/\D/g,'');
  const whatsapp=String(customer?.whatsapp||'').replace(/\D/g,'');
  const email=String(customer?.email||'').trim();
  if (![10,11].includes(phone.length)&&whatsapp.length!==11&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) missing.push('telefone, WhatsApp ou e-mail válido');
  if (!/^\d{8}$/.test(String(address.zip_code||'').replace(/\D/g,''))) missing.push('CEP');
  for (const [field,label] of [['street','logradouro'],['number','número (ou S/N)'],['neighborhood','bairro'],['city','cidade'],['state','UF']])
    if (!String(address[field]||'').trim()) missing.push(label);
  return missing;
}

export function missingPixCustomerFields(customer) {
  const tax=normalizeCustomerDocument(customer?.tax_id);
  return [
    ...(!customer?.id?['cliente identificado']:[]),
    ...(!customer?.name?.trim()?['nome completo ou razão social']:[]),
    ...(!tax || !(isValidCpf(tax)||isValidCnpj(tax))?['CPF ou CNPJ válido']:[]),
  ];
}
