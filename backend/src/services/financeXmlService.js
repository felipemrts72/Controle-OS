import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { httpError } from '../utils/httpError.js';

const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const requireValue = (condition, message) => {
  if (!condition) throw httpError(400, message);
};

export function parseInvoiceXml(bytes, companyTaxId) {
  requireValue(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 2 * 1024 * 1024,
    'Envie um XML com até 2 MB.');
  let xml;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw httpError(400, 'O XML precisa estar codificado em UTF-8.');
  }
  requireValue(!/<!DOCTYPE|<!ENTITY/i.test(xml), 'Declarações de entidades e DTD não são permitidas.');
  requireValue(!xml.includes('\u0000'), 'XML inválido.');
  let depth = 0;
  let count = 0;
  for (const match of xml.matchAll(/<([^>]+)>/g)) {
    const tag = match[1];
    if (tag.startsWith('?') || tag.startsWith('!')) continue;
    if (tag.startsWith('/')) depth--;
    else if (!tag.endsWith('/')) depth++;
    requireValue(depth <= 40 && ++count <= 100000, 'O XML excede os limites de processamento.');
  }
  requireValue(XMLValidator.validate(xml) === true, 'O arquivo contém XML inválido.');
  const parser = new XMLParser({
    ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false,
    parseAttributeValue: false, processEntities: false,
  });
  const parsed = parser.parse(xml);
  const process = parsed.nfeProc;
  const invoice = (process?.NFe || parsed.NFe)?.infNFe;
  requireValue(invoice && !Array.isArray(invoice), 'Envie uma única NF-e por arquivo.');
  requireValue(invoice.ide?.mod === '55', 'O documento deve ser uma NF-e modelo 55.');
  const accessKey = String(invoice['@_Id'] || '').replace(/^NFe/, '');
  requireValue(/^\d{44}$/.test(accessKey), 'Chave de acesso ausente ou inválida.');
  let sum = 0;
  for (let i = 42; i >= 0; i--) sum += Number(accessKey[i]) * (2 + ((42 - i) % 8));
  const digit = 11 - sum % 11;
  requireValue(Number(accessKey[43]) === (digit >= 10 ? 0 : digit), 'Dígito da chave de acesso inválido.');
  const recipient = invoice.dest?.CNPJ;
  const expected = String(companyTaxId || '').replace(/\D/g, '');
  requireValue(/^\d{14}$/.test(expected), 'Configure o CNPJ da empresa antes de importar notas.');
  requireValue(recipient === expected, 'O CNPJ destinatário difere do cadastro da empresa.');
  const supplier = invoice.emit;
  requireValue(/^\d{14}$/.test(supplier?.CNPJ || ''), 'CNPJ do fornecedor ausente ou inválido.');
  requireValue(accessKey.slice(6, 20) === supplier.CNPJ, 'A chave diverge do CNPJ emitente.');
  const total = invoice.total?.ICMSTot?.vNF;
  requireValue(/^\d{1,12}\.\d{2}$/.test(total || ''), 'Valor total da nota inválido.');
  const protocol = process?.protNFe?.infProt;
  if (protocol) {
    requireValue(protocol.chNFe === accessKey, 'O protocolo pertence a outra nota.');
    requireValue(['100', '150'].includes(protocol.cStat), 'O XML contém protocolo sem autorização de uso.');
  }
  const items = list(invoice.det);
  requireValue(items.length > 0 && items.length <= 990, 'Quantidade de itens inválida.');
  return {
    accessKey, recipient, supplier, number: invoice.ide.nNF, series: invoice.ide.serie,
    issuedAt: invoice.ide.dhEmi || invoice.ide.dEmi || null, total,
    invoice: invoice.cobr?.fat || null,
    installments: list(invoice.cobr?.dup).map(item => ({
      number: item.nDup || null, due: item.dVenc || null, amount: item.vDup || null,
    })),
    payments: list(invoice.pag?.detPag),
    items: items.map(item => ({ number: item['@_nItem'], product: item.prod, taxes: item.imposto })),
    protocol: protocol || null,
    verification: 'Arquivo interpretado localmente. Autenticidade e situação atual não consultadas na SEFAZ.',
  };
}
