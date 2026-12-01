export const builtInIds = ['entry', 'lunch', 'return', 'exit'];
export const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export function settingsError(s) {
  if (!s || !['enabled', 'holidays', 'audio', 'alternate'].every((k) => typeof s[k] === 'boolean'))
    return 'Opções de sinalização inválidas.';
  for (const [key, label, min, max] of [
    ['volume', 'Volume', 0, 100],
    ['interval', 'Intervalo sonoro', 5, 3600],
    ['duration', 'Duração do sinal', 1, 15],
    ['testDuration', 'Duração do teste', 5, 300],
  ]) {
    if (!Number.isInteger(s[key]) || s[key] < min || s[key] > max)
      return label + ' deve estar entre ' + min + ' e ' + max + '.';
  }
  if (s.duration >= s.interval) return 'A duração do som deve ser menor que o intervalo entre chamadas.';
  if (!Array.isArray(s.periods) || s.periods.length > 64) return 'Use até 64 horários.';
  const ids = new Set(),
    slots = [];
  for (const p of s.periods) {
    if (!p || typeof p.id !== 'string' || !/^[\w-]{1,64}$/.test(p.id) || ids.has(p.id))
      return 'Identificador de horário inválido.';
    ids.add(p.id);
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80)
      return 'Informe um nome de até 80 caracteres para cada aviso.';
    if (typeof p.message !== 'string' || p.message.length > 160 || typeof p.enabled !== 'boolean')
      return 'Confira a mensagem e a ativação de ' + p.name + '.';
    if (
      ![p.start, p.end].every((t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
      p.start >= p.end
    )
      return 'Em ' + p.name + ', o término deve ser posterior ao início no mesmo dia.';
    if (
      !Array.isArray(p.days) ||
      !p.days.length ||
      new Set(p.days).size !== p.days.length ||
      !p.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    )
      return 'Selecione os dias de ' + p.name + '.';
    if (p.enabled) {
      const other = slots.find(
        (q) => p.start < q.end && q.start < p.end && p.days.some((d) => q.days.includes(d)),
      );
      if (other) return 'Sobreposição entre ' + p.name + ' e ' + other.name + '.';
      slots.push(p);
    }
  }
  if (builtInIds.some((id) => !ids.has(id))) return 'Os quatro horários iniciais podem ser desativados.';
  return '';
}
export const activeWindow = (windows, now) => windows.find((w) => w.start <= now && now < w.end);
