const DAY = 86400000;
const stamp = (day) => Date.parse(day + 'T00:00:00Z');
export const dateKey = (date) => date.toISOString().slice(0, 10);
export const addDays = (day, n) => dateKey(new Date(stamp(day) + n * DAY));
export const daysBetween = (a, b) => Math.round((stamp(b) - stamp(a)) / DAY);
export const weekday = (day) => new Date(stamp(day)).getUTCDay();
export const validDate = (day) =>
  typeof day === 'string' &&
  /^(19|20|21)\d\d-\d\d-\d\d$/.test(day) &&
  Number.isFinite(stamp(day)) &&
  addDays(day, 0) === day;
export const validTime = (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
export const localDay = (zone, now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now);
export const shiftMonth = (day, n) => {
  const date = new Date(stamp(day));
  const number = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + n);
  return addDays(dateKey(date), Math.min(number, monthLength(dateKey(date))) - 1);
};
function monthLength(day) {
  return new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate();
}
export const defaultPrefs = {
  view: 'Mensal',
  firstDay: 0,
  workStart: '07:00',
  workEnd: '19:00',
  zone: 'America/Cuiaba',
  duration: 60,
  category: '',
  reminders: [],
  allDayTime: '09:00',
  toasts: true,
  onLogin: true,
  summary: true,
  overdue: true,
  quietStart: '',
  quietEnd: '',
  sound: false,
};
export function matches(start, day, rule) {
  if (day < start) return false;
  if (!rule) return day === start;
  const delta = daysBetween(start, day);
  const weekDay = weekday(day);
  if (rule.unit === 'day') return delta % rule.interval === 0;
  if (rule.unit === 'week') {
    const weeks = Math.floor((delta + ((weekday(start) + 6) % 7)) / 7);
    return (
      weeks % rule.interval === 0 &&
      (rule.weekdays?.length ? rule.weekdays : [weekday(start)]).includes(weekDay)
    );
  }
  const months = (+day.slice(0, 4) - +start.slice(0, 4)) * 12 + +day.slice(5, 7) - +start.slice(5, 7);
  if (months % (rule.interval * (rule.unit === 'year' ? 12 : 1))) return false;
  const last = monthLength(day),
    num = +day.slice(-2);
  if (rule.ordinal)
    return (
      weekDay === rule.weekday && (rule.ordinal === -1 ? num + 7 > last : Math.ceil(num / 7) === rule.ordinal)
    );
  return (rule.monthdays?.length ? rule.monthdays : [+start.slice(-2)]).some(
    (n) => num === (n === -1 || rule.missing === 'last' ? Math.min(n === -1 ? last : n, last) : n),
  );
}
export function* nominalDates(start, from, to, rule) {
  if (!rule) {
    if (start >= from && start <= to) yield start;
    return;
  }
  const step = rule.interval;
  const lower = from > start ? from : start;
  if (lower > to) return;
  if (rule.unit === 'day') {
    for (let n = Math.ceil(daysBetween(start, lower) / step); !rule.count || n < rule.count; n++) {
      const day = addDays(start, n * step);
      if (day > to) break;
      yield day;
    }
    return;
  }
  if (rule.unit === 'week') {
    const anchor = addDays(start, -((weekday(start) + 6) % 7));
    const days = [...new Set(rule.weekdays?.length ? rule.weekdays : [weekday(start)])]
      .map((d) => (d + 6) % 7)
      .sort((a, b) => a - b);
    const first = days.filter((n) => addDays(anchor, n) >= start).length;
    for (let n = Math.floor(daysBetween(anchor, lower) / (step * 7)); ; n++) {
      const week = addDays(anchor, n * step * 7);
      if (week > to) break;
      let prior = n === 0 ? 0 : first + (n - 1) * days.length;
      for (const index of days) {
        const day = addDays(week, index);
        if (day < start) continue;
        if (rule.count && ++prior > rule.count) return;
        if (day >= lower && day <= to) yield day;
      }
    }
    return;
  }
  const interval = step * (rule.unit === 'year' ? 12 : 1);
  const anchor = start.slice(0, 7) + '-01';
  const delta = (+lower.slice(0, 4) - +start.slice(0, 4)) * 12 + +lower.slice(5, 7) - +start.slice(5, 7);
  let seen = 0;
  for (let n = rule.count ? 0 : Math.floor(delta / interval); ; n++) {
    if (+anchor.slice(0, 4) + Math.floor((+anchor.slice(5, 7) - 1 + n * interval) / 12) > +to.slice(0, 4))
      break;
    const month = shiftMonth(anchor, n * interval);
    if (month > to) break;
    const last = monthLength(month);
    let dates;
    if (rule.ordinal) {
      const first = 1 + ((rule.weekday - weekday(month) + 7) % 7);
      dates = [
        rule.ordinal === -1 ? first + 7 * Math.floor((last - first) / 7) : first + (rule.ordinal - 1) * 7,
      ];
    } else dates = rule.monthdays?.length ? rule.monthdays : [+start.slice(-2)];
    const normalized = dates.map((d) =>
      d === -1 ? last : !rule.ordinal && rule.missing === 'last' ? Math.min(d, last) : d,
    );
    for (const d of [...new Set(normalized)].sort((a, b) => a - b)) {
      if (d > last) continue;
      const day = addDays(month, d - 1);
      if (day < start) continue;
      if (rule.count && ++seen > rule.count) return;
      if (day >= lower && day <= to) yield day;
    }
  }
}
// An occurrence keeps its nominal date as identity even when two dates move to the same business day.
export function occurrences(...args) {
  return Array.from(iterateOccurrences(...args));
}
export function businessDate(day, policy, holidays) {
  if (!policy || policy === 'keep') return day;
  const direction = policy === 'before' ? -1 : 1;
  while ([0, 6].includes(weekday(day)) || holidays.has(day)) day = addDays(day, direction);
  return day;
}
export function* iterateOccurrences(series, from, to, exceptions = [], holidays = new Set()) {
  const p = series.payload,
    rule = p.rule;
  const byDate = new Map(exceptions.map((e) => [e.original, e]));
  const length = daysBetween(p.date, p.endDate || p.date);
  function put(original, effective, exception) {
    if (exception?.cancelled) return;
    const item = exception?.payload || { ...p, date: effective, endDate: addDays(effective, length) };
    if (item.date <= to && (item.endDate || item.date) >= from)
      return {
        ...item,
        rule,
        seriesId: series.id,
        original,
        completedAt: exception?.completed_at || null,
      };
  }
  // Include exceptions moved into the window from outside the series bounds.
  for (const e of exceptions)
    if (e.payload) {
      const item = put(e.original, e.effective_date, e);
      if (item) yield item;
    }
  const adjusted = rule?.business && rule.business !== 'keep';
  const padding = adjusted ? 31 : 0;
  const first = [p.date, addDays(from, -length - padding)].sort()[1];
  const last = [addDays(to, padding), series.stops, rule?.until, rule ? null : p.date]
    .filter(Boolean)
    .sort()[0];
  for (const day of nominalDates(p.date, first, last, rule)) {
    const e = byDate.get(day);
    if (e?.payload || e?.cancelled) continue;
    const item = put(day, businessDate(day, rule?.business, holidays), e);
    if (item) yield item;
  }
}
export const weekdays = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export function describeRule(r) {
  if (!r) return 'Não repetir';
  const units = {
    day: ['dia', 'dias'],
    week: ['semana', 'semanas'],
    month: ['mês', 'meses'],
    year: ['ano', 'anos'],
  };
  let label = 'A cada ' + r.interval + ' ' + units[r.unit][r.interval === 1 ? 0 : 1];
  if (r.unit === 'week' && r.weekdays?.length) label += ' · ' + r.weekdays.map((i) => weekdays[i]).join(', ');
  if (r.ordinal) label += ' · ' + (r.ordinal === -1 ? 'última' : r.ordinal + 'ª') + ' ' + weekdays[r.weekday];
  else if (r.monthdays?.length)
    label += ' · ' + r.monthdays.map((n) => (n === -1 ? 'último dia' : 'dia ' + n)).join(', ');
  return (
    label +
    (r.until
      ? ' · até ' + r.until.split('-').reverse().join('/')
      : r.count
        ? ' · ' + r.count + ' ocorrências'
        : ' · sem término')
  );
}
