import * as payments from '../services/employeePaymentService.js';
import { httpError } from '../utils/httpError.js';
import { getCompanyPdfData } from '../services/companySettingsService.js';
import { addTable, addTotalLine, createPdfDocument, finalizePdf, formatCurrencyBR, formatDateTimeBR, sendPdfResponse } from '../services/pdf/pdfDocument.js';

export const list = async (_req, res, next) => {
  try { res.json(await payments.listPayments()); } catch (error) { next(error); }
};
export const employees = async (_req, res, next) => {
  try { res.json(await payments.paymentEmployees()); } catch (error) { next(error); }
};
export const show = async (req, res, next) => {
  try { res.json(await payments.getPayment(req.params.id)); } catch (error) { next(error); }
};
export const save = async (req, res, next) => {
  try {
    const payment = await payments.savePayment(req.params.id, req.body, req.user.id);
    res.status(req.params.id ? 200 : 201).json(payment);
  } catch (error) { next(error); }
};
export const finalize = async (req, res, next) => {
  try { res.json(await payments.finalizePayment(req.params.id, req.body?.version, req.user.id)); }
  catch (error) { next(error); }
};
export const mark = async (req,res,next) => {
  try { res.json(await payments.setEmployeePaid(req.params.id,req.params.employeeId,req.body,req.user)); }
  catch(error){next(error)}
};

export async function buildPaymentPdf(payment, company, filter = 'all') {
  if(!['all','paid','pending'].includes(filter))throw httpError(400,'Filtro inválido.');
  const items=(payment.items||[]).filter(row=>filter==='all'||(filter==='paid'?row.paid_at:!row.paid_at));
  const timeZone = 'America/Cuiaba';
  const date = formatDateTimeBR(payment.finalized_at || payment.created_at, timeZone);
  const context = createPdfDocument({
    title: 'Relação de pagamentos',
    subtitle: `Pagamento nº ${payment.id} • ${payment.reference||'Sem referência'} • ${payment.status|| (payment.finalized_at?'Finalizado':'Rascunho')} • ${date}`,
    company, timeZone,
  });
  addTable(context, {
    columns: [
      { key: 'full_name', label: 'FUNCIONÁRIO', width: 0.27 },
      { key: 'pix_key_type', label: 'TIPO', width: 0.11, format: key=>key||'—' },
      { key: 'pix_key', label: 'CHAVE PIX', width: 0.32, format: (key) => key || 'Pendente' },
      { key: 'amount_cents', label: 'VALOR', width: 0.16, align: 'right', format: (cents) => formatCurrencyBR(cents / 100) },
      { key: 'paid_at', label: 'SITUAÇÃO', width: 0.14,format: key=>key?'Pago':payment.legacy_confirmation_unknown?'Não informado':'Pendente' },
    ],
    rows: items,
    keepWithNextHeight: 38,
  });
  addTotalLine(context, 'TOTAL DA RELAÇÃO', formatCurrencyBR(payment.total_cents / 100));
  addTotalLine(context, 'VALOR CONFIRMADO', formatCurrencyBR((payment.paid_cents||0) / 100));
  addTotalLine(context, 'VALOR PENDENTE', formatCurrencyBR((payment.pending_cents??payment.total_cents) / 100));
  return finalizePdf(context);
}

export const pdf = async (req, res, next) => {
  try {
    const payment = await payments.getPayment(req.params.id);
    const filter=req.query.filter||'all';
    sendPdfResponse(res, await buildPaymentPdf(payment, await getCompanyPdfData(),filter), `pagamento-${payment.id}-${filter}.pdf`);
  } catch (error) { next(error); }
};
