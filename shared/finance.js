export const financePermissions = {
  view: 'Consultar financeiro',
  'payables.create': 'Cadastrar contas a pagar',
  'payables.edit': 'Editar obrigações financeiras',
  'payments.register': 'Registrar pagamentos',
  'payments.correct': 'Corrigir pagamentos',
  'xml.import': 'Importar XML de NF-e',
  'receivables.view': 'Consultar contas a receber',
  'charges.issue': 'Emitir cobranças',
  'charges.cancel': 'Cancelar cobranças',
  'accounts.manage': 'Configurar contas bancárias',
  'integrations.manage': 'Configurar integrações financeiras',
  'documents.view': 'Consultar documentos financeiros',
};

export function moneyCents(value) {
  const text = String(value ?? '');
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export const decimalMoney = value => (value / 100).toFixed(2);
