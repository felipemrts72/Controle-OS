export const appearance = {
  headline: 'BATA O SEU PONTO',
  subtitle: '',
  company: true,
  clock: true,
  period: true,
  bg: '#ac1423',
  fg: '#ffffff',
  altBg: '#ffffff',
  altFg: '#ac1423',
  messageSize: 100,
  clockSize: 100,
  weight: 900,
  font: 'inherit',
  seconds: 2,
};
export const playback = { soundId: 'original', mode: 'interval', volume: 55, interval: 60, limit: 0 };
export const schedule = {
  entry: ['07:25', '07:30', '07:35'],
  lunch: ['10:55', '11:00', '11:05'],
  return: ['12:55', '13:00', '13:05'],
  exit: ['17:35', '17:40', '17:45'],
};
export function normalize(s) {
  return {
    ...playback,
    lead: Math.min(10, s.testDuration - 1),
    ...s,
    appearance: { ...appearance, ...s.appearance },
    periods: s.periods.map((p) => ({
      soundStart: p.start,
      soundEnd: p.end,
      visual: true,
      audible: true,
      holidays: null,
      individual: false,
      ...p,
    })),
  };
}
export function resolvePeriod(s, p) {
  const override = p.individual ? p.override || {} : {};
  return {
    ...playback,
    ...Object.fromEntries(Object.keys(playback).map((k) => [k, s[k] ?? playback[k]])),
    ...override,
    alternate: override.alternate ?? s.alternate,
    appearance: { ...appearance, ...s.appearance, ...override.appearance },
    visual: p.visual !== false,
    audible: p.audible !== false,
  };
}
export const testWindow = (id, start, s) => ({
  id,
  start,
  end: start + s.testDuration * 1000,
  soundStart: start + s.lead * 1000,
  soundEnd: start + s.testDuration * 1000,
});
export const soundActive = (window, time) =>
  Boolean(window && time >= window.soundStart && time < window.soundEnd);
export const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export function customizationError(s) {
  if (!Number.isInteger(s.lead) || s.lead < 0 || s.lead >= s.testDuration)
    return 'A fase exclusivamente visual deve ser menor que o teste.';
  const check = (v) => {
    const a = v.appearance;
    if (
      !['once', 'interval', 'continuous'].includes(v.mode) ||
      !Number.isInteger(v.interval) ||
      v.interval < 1 ||
      v.interval > 3600 ||
      !Number.isInteger(v.limit) ||
      v.limit < 0 ||
      v.limit > 600 ||
      !Number.isInteger(v.volume) ||
      v.volume < 0 ||
      v.volume > 100 ||
      typeof v.soundId !== 'string' ||
      !(v.soundId === 'original' || /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v.soundId))
    )
      return 'Verifique a configuração de reprodução.';
    if (
      !a ||
      typeof a.headline !== 'string' ||
      !a.headline.trim() ||
      a.headline.length > 100 ||
      typeof a.subtitle !== 'string' ||
      a.subtitle.length > 160 ||
      !['bg', 'fg', 'altBg', 'altFg'].every((k) => /^#[\da-f]{6}$/i.test(a[k])) ||
      !['company', 'clock', 'period'].every((k) => typeof a[k] === 'boolean') ||
      !['inherit', 'Arial', 'Georgia', 'Verdana', 'monospace'].includes(a.font) ||
      ![400, 600, 700, 900].includes(a.weight) ||
      ![a.messageSize, a.clockSize].every((n) => Number.isInteger(n) && n >= 40 && n <= 150) ||
      !Number.isInteger(a.seconds) ||
      a.seconds < 2 ||
      a.seconds > 60
    )
      return 'Verifique as mensagens, cores, tamanhos e alternância (2 a 60 segundos).';
  };
  let error = check(s);
  if (error) return error;
  for (const p of s.periods) {
    if (
      ![p.visual, p.audible, p.individual].every((v) => typeof v === 'boolean') ||
      ![null, true, false].includes(p.holidays)
    )
      return 'Opções inválidas em ' + p.name + '.';
    if (
      ![p.soundStart, p.soundEnd].every(
        (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t),
      ) ||
      p.start > p.soundStart ||
      p.soundStart >= p.soundEnd ||
      p.soundEnd > p.end
    )
      return 'A janela sonora de ' + p.name + ' deve ficar dentro da janela visual.';
    error = check(resolvePeriod(s, p));
    if (error) return p.name + ' — ' + error;
  }
  return '';
}
