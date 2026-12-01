import { useEffect, useRef, useState } from 'react';
import { resolvePeriod, testWindow, soundActive } from '../../shared/tvPontoDefaults.js';
import { SignalFace } from './SignalFace.jsx';
import { usePlayback } from './usePlayback.js';
import { NumberField } from './Editors.jsx';
export function Preview({ s, patch, sounds, company, zone, tools = true, global = false }) {
  const [selected, select] = useState(s.periods[0].id),
    [run, setRun] = useState(null),
    [tick, setTick] = useState(() => performance.now()),
    [anim, animate] = useState(true),
    [large, enlarge] = useState(false);
  const root = useRef(null),
    frozen = useRef(Date.now());
  useEffect(() => {
    const update = () => {
      if (!document.fullscreenElement) enlarge(false);
    };
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  const p = s.periods.find((p) => p.id === selected) || s.periods[0],
    o = resolvePeriod(s, global ? { ...p, individual: false } : p);
  const windowOfTest = run && testWindow(p.id, run.start, s);
  const until = windowOfTest?.end || 0,
    inside = run && tick < until;
  const audible = inside && (run.kind === 'audio' || soundActive(windowOfTest, tick)) && o.audible;
  const player = usePlayback({
    key: audible ? 'preview:' + run.start : '',
    deadline: until,
    options: o,
    sounds: Object.fromEntries(sounds.map((x) => [x.id, x.url])),
    defaultId: s.soundId,
    tick,
    enabled: s.audio,
  });
  useEffect(() => {
    const t = setInterval(() => setTick(performance.now()), 200);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (run && !inside) setRun(null);
  }, [run, inside]);
  useEffect(() => {
    function esc(e) {
      if (e.key === 'Escape') {
        setRun(null);
        enlarge(false);
      }
    }
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  function start(kind) {
    player.initialize();
    const t = performance.now();
    setTick(t);
    setRun({ kind, start: t });
    animate(true);
  }
  return (
    <div className="ponto-preview-tools">
      <label>
        Aviso para prévia
        <select
          value={p.id}
          onChange={(e) => {
            setRun(null);
            select(e.target.value);
          }}
        >
          {s.periods.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div ref={root} className={'ponto-preview-shell ' + (large ? 'expanded' : '')}>
        {inside && run.kind === 'full' && !o.visual ? (
          <p>Imagem desativada para este aviso.</p>
        ) : (
          <SignalFace
            options={o}
            period={p}
            company={company}
            zone={zone}
            running={anim}
            now={anim ? Date.now() : frozen.current}
            preview
          />
        )}
        {large && (
          <button
            type="button"
            onClick={() => {
              enlarge(false);
              if (document.fullscreenElement) document.exitFullscreen();
            }}
          >
            Fechar prévia
          </button>
        )}
      </div>
      <div className="ponto-options">
        <button
          type="button"
          onClick={() => {
            frozen.current = Date.now();
            animate(!anim);
            if (anim) setRun(null);
          }}
        >
          {anim ? 'Parar prévia' : 'Iniciar prévia'}
        </button>
        <button
          type="button"
          onClick={() => {
            enlarge(true);
            root.current?.requestFullscreen?.().catch(() => {});
          }}
        >
          Simular em tela cheia
        </button>
        <button type="button" disabled={!s.audio} onClick={() => start('audio')}>
          Testar áudio
        </button>
        <button
          type="button"
          onClick={() => {
            player.stop();
            setRun(null);
          }}
        >
          Parar áudio
        </button>
      </div>
      {tools && (
        <>
          <div className="ponto-fields">
            <NumberField
              label="Duração total do teste (s)"
              value={s.testDuration}
              min={5}
              max={300}
              set={(v) => patch({ testDuration: v })}
            />
            <NumberField
              label="Somente visual (s)"
              value={s.lead}
              min={0}
              max={s.testDuration - 1}
              set={(v) => patch({ lead: v })}
            />
            <NumberField
              label="Visual e sonoro (s)"
              value={s.testDuration - s.lead}
              min={1}
              max={s.testDuration}
              set={(v) => patch({ lead: s.testDuration - v })}
            />
          </div>
          <button type="button" onClick={() => (inside ? setRun(null) : start('full'))}>
            {inside ? 'Encerrar teste' : 'Testar sinalização'}
          </button>
        </>
      )}
      {inside && (
        <p role="status">
          {audible ? player.status : 'Fase exclusivamente visual'} · {Math.ceil((until - tick) / 1000)} s
        </p>
      )}
      {player.warning && <small>{player.warning}</small>}
    </div>
  );
}
