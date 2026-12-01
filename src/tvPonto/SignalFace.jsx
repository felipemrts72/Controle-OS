import { useMemo } from 'react';
import './signal.css';
export function SignalFace({
  options,
  period,
  company,
  zone,
  now,
  running = true,
  preview = false,
  children,
}) {
  const a = options.appearance;
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat('pt-BR', {
        timeZone: zone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [zone],
  );
  return (
    <section
      className={
        'ponto-screen ' +
        (preview ? 'ponto-preview ' : '') +
        (options.alternate && running ? 'ponto-alternate' : '')
      }
      aria-label="Sinalização de ponto"
      style={{
        '--base': a.bg,
        '--ink': a.fg,
        '--alt': a.altBg,
        '--alt-ink': a.altFg,
        '--cycle': a.seconds * 2 + 's',
        '--message-scale': a.messageSize / 100,
        '--clock-scale': a.clockSize / 100,
        '--weight': a.weight,
        fontFamily: a.font,
      }}
    >
      <div className="ponto-brand">{a.company ? company : ''}</div>
      <div className="ponto-message">
        {a.period && <div className="ponto-period">{period.name}</div>}
        <h1>{a.headline}</h1>
        <p>{a.subtitle || period.message}</p>
      </div>
      <time className="ponto-clock">{a.clock ? format.format(now) : ''}</time>
      {children}
    </section>
  );
}
