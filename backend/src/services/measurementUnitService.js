import { query } from '../database/pool.js';
import { httpError } from '../utils/httpError.js';

function comparable(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
}

export async function listMeasurementUnits({ include_inactive = 'false' } = {}) {
  const result = await query(
    `SELECT id, code, name, symbol, aliases, is_active, sort_order,
            description, commercial_precision, industrial_precision, is_fractional
     FROM measurement_units
     WHERE ($1::boolean = TRUE OR is_active = TRUE)
     ORDER BY sort_order, code`,
    [String(include_inactive) === 'true'],
  );
  return result.rows;
}
export async function measurementUnitAudit(){return (await query(`SELECT a.id,a.unit_code,a.action,a.before_value,a.after_value,a.created_at,u.name actor_name FROM measurement_unit_change_audit a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 250`)).rows;}

export async function saveMeasurementUnit(input, actorId, code = null) {
  const cleanCode = String(code || input.code || '').trim().toUpperCase();
  if(cleanCode==='CONJ')throw httpError(400,'CONJ foi padronizado como CJ. Utilize a unidade CJ.',{code:'MEASUREMENT_UNIT_REPLACED',field:'code'});
  const name = String(input.name || '').trim();
  const description = String(input.description || '').trim() || null;
  const commercialPrecision = Number(input.commercial_precision);
  const industrialPrecision = Number(input.industrial_precision);
  const isFractional = input.is_fractional === true;
  const isActive = input.is_active !== false;
  if (!/^[A-Z0-9²³]{1,20}$/.test(cleanCode) || !name || name.length > 80 ||
      !Number.isInteger(commercialPrecision) || commercialPrecision < 0 || commercialPrecision > 3 ||
      !Number.isInteger(industrialPrecision) || industrialPrecision < 0 || industrialPrecision > 6 ||
      (!isFractional && commercialPrecision !== 0)) {
    throw httpError(400, 'Dados da unidade inválidos.', { code: 'MEASUREMENT_UNIT_INVALID' });
  }
  const { pool } = await import('../database/pool.js');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const previous = code ? (await client.query('SELECT * FROM measurement_units WHERE code=$1 FOR UPDATE', [cleanCode])).rows[0] : null;
    if (code && !previous) throw httpError(404, 'Unidade não encontrada.');
    const saved = (await client.query(code
      ? `UPDATE measurement_units SET name=$2,description=$3,commercial_precision=$4,industrial_precision=$5,
           is_fractional=$6,is_active=$7,updated_at=NOW() WHERE code=$1 RETURNING *`
      : `INSERT INTO measurement_units(code,name,symbol,description,commercial_precision,industrial_precision,is_fractional,is_active)
           VALUES($1,$2,$1,$3,$4,$5,$6,$7) RETURNING *`,
    [cleanCode,name,description,commercialPrecision,industrialPrecision,isFractional,isActive])).rows[0];
    await client.query(`INSERT INTO measurement_unit_change_audit(unit_code,actor_id,action,before_value,after_value)
      VALUES($1,$2,$3,$4,$5)`, [cleanCode,actorId,code?'update':'create',previous||null,saved]);
    await client.query('COMMIT');
    return saved;
  } catch (error) { await client.query('ROLLBACK'); if (error.code === '23505') throw httpError(409, 'Código de unidade já cadastrado.'); throw error; }
  finally { client.release(); }
}

export async function resolveMeasurementUnit(value, client = { query }, { allowLegacy = false } = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) throw httpError(400, 'Informe uma unidade de medida.', { code: 'MEASUREMENT_UNIT_REQUIRED', field: 'unit' });
  const normalized = comparable(raw);
  const result = await client.query(
    `SELECT id, code, name, symbol, is_active,commercial_precision,industrial_precision,is_fractional
       , aliases
     FROM measurement_units
     WHERE is_active = TRUE
     ORDER BY sort_order`,
  );
  const byCode=result.rows.filter(unit=>comparable(unit.code)===normalized);
  const matches = byCode.length?byCode:result.rows.filter((unit) => comparable(unit.code) === normalized
    || comparable(unit.name) === normalized || unit.aliases.some((alias) => comparable(alias) === normalized));
  if(matches.length>1)throw httpError(409,'Unidade ambígua; selecione um código do cadastro central.',{code:'MEASUREMENT_UNIT_AMBIGUOUS'});
  const matched = matches[0];
  if (matched) return { ...matched, input: raw, is_legacy: false };
  if (allowLegacy) return { code: raw, name: raw, symbol: raw, input: raw, is_legacy: true };
  throw httpError(400, `A unidade "${raw}" não pertence ao catálogo de unidades de medida.`, {
    code: 'MEASUREMENT_UNIT_INVALID', field: 'unit', value: raw,
  });
}

export async function normalizeMeasurementUnitCode(value, client) {
  return (await resolveMeasurementUnit(value, client)).code;
}

export function presentLegacyMeasurementUnit(value, knownUnits = []) {
  const raw = String(value ?? '').trim();
  const matches = knownUnits.filter((item) => comparable(item.code) === comparable(raw)
    || (item.aliases || []).some((alias) => comparable(alias) === comparable(raw)));
  const unit = matches.length===1?matches[0]:null;
  return unit ? { ...unit, is_legacy: false, original: raw } : { code: raw, name: raw || 'Sem unidade', symbol: raw, is_legacy: Boolean(raw), original: raw };
}
