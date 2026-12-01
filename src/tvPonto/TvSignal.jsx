import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BellRing, Volume2, X } from 'lucide-react';
import { api } from '../services/api.js';
import { activeWindow, builtInIds } from '../../shared/tvPonto.js';
import { resolvePeriod, testWindow, soundActive } from '../../shared/tvPontoDefaults.js';
import { usePlayback } from './usePlayback.js';
import { SignalFace } from './SignalFace.jsx';
import { audioStates } from './chime.js';
import './signal.css';

function readPreference() {
  try {
    return localStorage.getItem('olimen-tv-ponto-audio') !== 'off';
  } catch {
    return true;
  }
}
class SignalBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
export function TvSignal() {
  return (
    <SignalBoundary>
      <Signal />
    </SignalBoundary>
  );
}
function Signal() {
  const [config, setConfig] = useState(null),
    [tick, setTick] = useState(() => performance.now()),
    [open, menu] = useState(false),
    [selected, select] = useState('entry'),
    [test, testing] = useState(null),
    [sample, sampling] = useState(null),
    [wanted, want] = useState(readPreference),
    [offline, connection] = useState(false);
  const button = useRef(null);
  useEffect(() => {
    let alive = true,
      pending = false;
    const controller = new AbortController();
    async function sync() {
      if (pending || !alive) return;
      pending = true;
      const before = performance.now();
      try {
        const { data } = await api.get('/tv-ponto/display?version=2', {
          signal: controller.signal,
          timeout: 10000,
        });
        if (!alive) return;
        const received = performance.now();
        if (!Number.isFinite(data.serverTime) || !Array.isArray(data.windows) || !data.periods?.length)
          throw new Error();
        setConfig({ ...data, anchor: received, serverTime: data.serverTime + (received - before) / 2 });
        setTick(received);
        connection(false);
      } catch {
        if (alive) connection(true);
      } finally {
        pending = false;
      }
    }
    sync();
    const syncTimer = setInterval(sync, 60000),
      clockTimer = setInterval(() => setTick(performance.now()), 250);
    window.addEventListener('online', sync);
    const onVisible = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', sync);
    return () => {
      alive = false;
      controller.abort();
      clearInterval(syncTimer);
      clearInterval(clockTimer);
      window.removeEventListener('online', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  const now = config ? config.serverTime + tick - config.anchor : 0;
  const real = config && activeWindow(config.windows, now);
  const manual = !real && test && tick < test.end ? test : null;
  const active = real || manual;
  const period = active && config?.periods.find((p) => p.id === active.id);
  const selectedPeriod = config?.periods.find((p) => p.id === selected);
  const options = resolvePeriod(config || {}, period || selectedPeriod || {});
  const sounding = real
    ? soundActive(real, now)
    : manual
      ? soundActive(manual, tick)
      : sample && tick < sample.end;
  const key =
    sounding && (active ? options.audible : true)
      ? real
        ? 'real:' + real.start
        : manual
          ? 'test:' + manual.start
          : 'sample:' + sample.end
      : '';
  const deadline = real ? config.anchor + real.soundEnd - config.serverTime : manual?.end || sample?.end || 0;
  const player = usePlayback({
    key,
    deadline,
    options,
    sounds: config?.sounds,
    defaultId: config?.soundId,
    tick,
    enabled: config?.audio && wanted,
    auto: readPreference(),
  });
  const effective = player.status;
  useEffect(() => {
    if (real || (test && tick >= test.end)) testing(null);
    if (sample && (active || tick >= sample.end)) sampling(null);
  }, [real, test, sample, active, tick]);
  function preference(value) {
    want(value);
    try {
      localStorage.setItem('olimen-tv-ponto-audio', value ? 'on' : 'off');
    } catch {}
    if (value) player.initialize();
    else player.stop();
  }
  function startTest() {
    if (!config) return;
    if (config.audio && wanted) player.initialize();
    if (real || manual) return;
    const time = performance.now();
    setTick(time);
    sampling(null);
    testing(testWindow(selected, time, config));
    menu(false);
  }
  function endTest() {
    if (!real) {
      player.stop();
      testing(null);
      sampling(null);
    }
    menu(false);
    button.current?.focus();
  }
  useEffect(() => {
    function shortcut(e) {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        e.target?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return;
      if (e.key === 'F8') {
        e.preventDefault();
        if (!e.repeat) startTest();
      } else if (e.key === 'Escape' && (manual || open || sample)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (manual || sample) endTest();
        else {
          menu(false);
          button.current?.focus();
        }
      }
    }
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, [config, selected, Boolean(real), Boolean(manual), open, wanted, Boolean(sample)]);
  useEffect(() => {
    const panel = button.current?.closest('main');
    if (!panel || !active || !options.visual) return;
    const previous = panel.inert;
    panel.inert = true;
    return () => {
      panel.inert = previous;
    };
  }, [Boolean(active), options.visual]);
  const controls = (
    <section className="ponto-controls" aria-label="Controles desta TV">
      <header>
        <strong>Sinalização de ponto</strong>
        <button
          aria-label="Fechar controles"
          onClick={() => {
            menu(false);
            button.current?.focus();
          }}
        >
          <X size={18} />
        </button>
      </header>
      <p role="status">{effective}</p>
      {effective === audioStates.blocked && (
        <small>Use Ativar áudio nesta sessão. O navegador pode pedir nova ativação após recarregar.</small>
      )}
      {player.warning && <small>{player.warning}</small>}
      {offline && (
        <small>
          {config
            ? 'Sem conexão. Usando a última programação recebida.'
            : 'Aguardando a programação do servidor.'}
        </small>
      )}
      <div>
        <button disabled={!config?.audio} onClick={() => preference(effective !== audioStates.ready)}>
          <Volume2 size={16} />
          {effective === audioStates.ready ? 'Desativar áudio' : 'Ativar áudio'}
        </button>
        <button
          disabled={!config?.audio || !!active}
          onClick={() => {
            preference(true);
            const t = performance.now();
            setTick(t);
            if (sample) {
              sampling(null);
              player.stop();
            } else sampling({ end: t + config.testDuration * 1000 });
          }}
        >
          {sample ? 'Parar áudio' : 'Testar áudio'}
        </button>
      </div>
      <label>
        Aviso para teste
        <select value={selected} onChange={(e) => select(e.target.value)}>
          {config?.periods
            .filter((p) => builtInIds.includes(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      <button disabled={!config || !!real} onClick={manual ? endTest : startTest}>
        {manual ? 'Encerrar teste' : 'Testar sinalização'}
      </button>
    </section>
  );
  return (
    <>
      <button
        ref={button}
        className="sector-tv-page__theme-button"
        aria-label="Controles de sinalização desta TV"
        aria-expanded={open}
        onClick={() => menu(!open)}
      >
        <BellRing size={21} />
      </button>
      {createPortal(
        <>
          {active && period && options.visual && (
            <SignalFace
              options={options}
              period={period}
              company={config.company}
              now={now}
              zone={config.zone}
            >
              <div className="ponto-overlay-tools">
                {manual && <button onClick={endTest}>Encerrar teste</button>}
                <button aria-label="Abrir controles da sinalização" onClick={() => menu(!open)}>
                  <Volume2 size={20} />
                </button>
              </div>
            </SignalFace>
          )}
          {open && controls}
        </>,
        document.body,
      )}
    </>
  );
}
