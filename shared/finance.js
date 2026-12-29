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
  'charges.resolve_manual': 'Resolver conferências bancárias manualmente',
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

export const paymentMethods = ['Pix','Boleto','Transferência bancária','Dinheiro','Cartão','Débito automático','Outros','A definir'];
export const pixKeyTypes = ['CPF','CNPJ','Telefone','E-mail','Chave aleatória'];

const mod10 = digits => {
  let sum = 0, weight = 2;
  for (let i = digits.length - 1; i >= 0; i--, weight = weight === 2 ? 1 : 2) {
    const product = Number(digits[i]) * weight;
    sum += Math.floor(product / 10) + product % 10;
  }
  return (10 - sum % 10) % 10;
};
const mod11Bank = digits => {
  let sum = 0, weight = 2;
  for (let i = digits.length - 1; i >= 0; i--, weight = weight === 9 ? 2 : weight + 1) sum += Number(digits[i]) * weight;
  const digit = 11 - sum % 11;
  return digit === 0 || digit === 10 || digit === 11 ? 1 : digit;
};
const mod11Collection = digits => {
  let sum = 0, weight = 2;
  for (let i = digits.length - 1; i >= 0; i--, weight = weight === 9 ? 2 : weight + 1) sum += Number(digits[i]) * weight;
  const digit = 11 - sum % 11;
  return digit > 9 ? 0 : digit;
};
export function validPaymentCode(value) {
  if (!/^[\d.\s-]+$/.test(value)) return false;
  const code = value.replace(/\D/g, '');
  if (code.length === 47) {
    const fields = [[code.slice(0, 9), code[9]], [code.slice(10, 20), code[20]], [code.slice(21, 31), code[31]]];
    if (!fields.every(([part, digit]) => mod10(part) === Number(digit))) return false;
    const barcode = code.slice(0, 4) + code[32] + code.slice(33, 37) + code.slice(37, 47) + code.slice(4, 9) + code.slice(10, 20) + code.slice(21, 31);
    return mod11Bank(barcode.slice(0, 4) + barcode.slice(5)) === Number(code[32]);
  }
  if (code.length === 48 && ['6','7','8','9'].includes(code[2])) {
    const digit = ['6','7'].includes(code[2]) ? mod10 : mod11Collection;
    if (![0, 12, 24, 36].every(start => digit(code.slice(start, start + 11)) === Number(code[start + 11]))) return false;
    const barcode = [0, 12, 24, 36].map(start => code.slice(start, start + 11)).join('');
    return digit(barcode.slice(0, 3) + barcode.slice(4)) === Number(barcode[3]);
  }
  return false;
}
