import { lockQuoteCatalogVersions } from './catalogVersionUsageService.js';
import { createHash } from 'node:crypto';
import { pool } from '../database/pool.js';
import { buildQuoteDocumentData, loadFrozenQuoteCatalogs } from './commercialQuoteDocumentDataService.js';
import { buildOrcamentoPdf } from './pdf/orcamentoPdfService.js';
import { sanitizePdfFilename } from './pdf/pdfDocument.js';
import { getRepresentativeSignature } from './companySettingsService.js';
const previewCache=new Map(),pendingPreviews=new Map();
let previewBytes=0;
const previewLimit=32*1024*1024;

async function companyForPdf(quote, database) {
  return {
    ...(quote.company_snapshot || {}),
    logo: quote.company_logo_snapshot || null,
    signature: await getRepresentativeSignature(database),
  };
}

function commercialFilename(quote) {
  const identity = quote.commercial_number == null ? 'Sem-Numero-Comercial' : String(quote.commercial_number);
  return sanitizePdfFilename(`Orcamento-${identity}.pdf`);
}

export async function buildQuotePreview(quote, database = pool) {
  const { catalogs, imageAssets } = await loadFrozenQuoteCatalogs(database, quote);
  const data = buildQuoteDocumentData(quote, { catalogs });
  const company=await companyForPdf(quote,database);
  const hash=createHash('sha256').update(JSON.stringify([quote.id,quote.updated_at,data,company]));
  for(const [id,buffer] of Object.entries(imageAssets).sort(([a],[b])=>a.localeCompare(b)))hash.update(id).update(buffer);
  const key=hash.digest('hex');
  let pdf=previewCache.get(key);
  if(!pdf){
    let pending=pendingPreviews.get(key);
    if(!pending){pending=buildOrcamentoPdf(data,company,{catalogImageAssets:imageAssets}).finally(()=>pendingPreviews.delete(key));pendingPreviews.set(key,pending);}
    pdf=await pending;
    if(!previewCache.has(key)&&pdf.length<=previewLimit){while(previewBytes+pdf.length>previewLimit&&previewCache.size){const first=previewCache.keys().next().value;previewBytes-=previewCache.get(first).length;previewCache.delete(first);}previewCache.set(key,pdf);previewBytes+=pdf.length;}
  }
  return { pdf, data, filename: commercialFilename(quote) };
}

export async function createOfficialQuoteDocument(client, quote, userId, { forceNewVersion = false } = {}) {
  const existing = await client.query(
    `SELECT * FROM commercial_quote_documents
     WHERE commercial_quote_id = $1 ORDER BY document_version DESC LIMIT 1`,
    [quote.id],
  );
  if (existing.rows[0] && !forceNewVersion) return existing.rows[0];

  await lockQuoteCatalogVersions(client, quote);
  const { catalogs, imageAssets } = await loadFrozenQuoteCatalogs(client, quote);
  const data = buildQuoteDocumentData(quote, { catalogs });
  const createdAt = new Date();
  const pdf = await buildOrcamentoPdf(data, await companyForPdf(quote, client), {
    emittedAt: createdAt, catalogImageAssets: imageAssets,
  });
  const hash = createHash('sha256').update(pdf).digest('hex');
  const version = Number(existing.rows[0]?.document_version || 0) + 1;
  const filename = commercialFilename(quote);
  const result = await client.query(
    `INSERT INTO commercial_quote_documents (
      commercial_quote_id, document_version, quote_status, filename, pdf_data, byte_size, sha256,
      document_data_snapshot, company_snapshot, company_logo_snapshot, created_by, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [quote.id, version, quote.status, filename, pdf, pdf.length, hash, data,
      quote.company_snapshot || {}, quote.company_logo_snapshot || null, userId, createdAt],
  );
  return result.rows[0];
}

export async function getLatestOfficialQuoteDocument(database, quoteId) {
  const result = await database.query(
    `SELECT * FROM commercial_quote_documents
     WHERE commercial_quote_id = $1 ORDER BY document_version DESC LIMIT 1`,
    [quoteId],
  );
  return result.rows[0] || null;
}
