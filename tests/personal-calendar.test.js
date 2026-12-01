import test from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, validDate, localDay } from '../shared/calendar.js';
const dates = (start, rule, to) =>
  occurrences({ id: 's', payload: { date: start, rule } }, start, to).map((i) => i.date);
test('Distingue quinzenas de dois dias fixos no mês', () => {
  assert.deepEqual(dates('2026-11-02', { unit: 'week', interval: 2, weekdays: [1] }, '2026-12-01'), [
    '2026-11-02',
    '2026-11-16',
    '2026-11-30',
  ]);
  assert.deepEqual(dates('2026-11-02', { unit: 'month', interval: 1, monthdays: [5, 20] }, '2026-12-20'), [
    '2026-11-05',
    '2026-11-20',
    '2026-12-05',
    '2026-12-20',
  ]);
});
test('Posições no mês, dias inexistentes e bissextos', () => {
  assert.deepEqual(dates('2024-01-31', { unit: 'month', interval: 1, missing: 'last' }, '2024-03-31'), [
    '2024-01-31',
    '2024-02-29',
    '2024-03-31',
  ]);
  assert.deepEqual(dates('2024-01-31', { unit: 'month', interval: 1, missing: 'skip' }, '2024-03-31'), [
    '2024-01-31',
    '2024-03-31',
  ]);
  assert.deepEqual(
    dates('2024-01-01', { unit: 'month', interval: 1, ordinal: -1, weekday: 5, count: 2 }, '2024-04-01'),
    ['2024-01-26', '2024-02-23'],
  );
  assert.equal(validDate('2025-02-29'), false);
  assert.equal(localDay('America/Cuiaba', new Date('2026-11-30T02:00:00Z')), '2026-11-29');
});
test('Exceções movidas para fora da série e ajustes em feriados', () => {
  const series = {
    id: 's',
    payload: { date: '2026-11-28', rule: { unit: 'week', interval: 1, business: 'after', count: 2 } },
  };
  const result = occurrences(
    series,
    '2026-11-01',
    '2026-12-31',
    [{ original: '2026-12-05', effective_date: '2026-12-15', payload: { date: '2026-12-15' } }],
    new Set(['2026-11-30']),
  );
  assert.deepEqual(result.map((i) => [i.original, i.date]).sort(), [
    ['2026-11-28', '2026-12-01'],
    ['2026-12-05', '2026-12-15'],
  ]);
});
