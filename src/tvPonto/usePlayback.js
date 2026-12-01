import { useEffect, useRef, useState } from 'react';
import { audioStates, makeAudio } from './chime.js';
export function usePlayback({ key, deadline, options, sounds, defaultId, tick, enabled, auto = false }) {
  const engine = useRef(null),
    state = useRef(null);
  const [status, report] = useState(audioStates.blocked),
    [warning, warn] = useState('');
  useEffect(() => {
    const instance = makeAudio(report);
    engine.current = instance;
    if (auto) instance.initialize(false);
    return () => {
      instance.dispose();
      engine.current = null;
    };
  }, []);
  useEffect(() => {
    if (!key || !enabled) return;
    const timer = setTimeout(
      () => {
        engine.current?.stop();
      },
      Math.max(0, deadline - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [key, deadline, enabled]);
  const signature = key
    ? JSON.stringify([key, options.soundId, options.volume, options.mode, options.interval, options.limit])
    : '';
  useEffect(() => {
    const audio = engine.current;
    if (!audio) return;
    if (!key || !enabled || status !== audioStates.ready || performance.now() >= deadline) {
      audio.stop();
      state.current = null;
      return;
    }
    if (state.current?.signature !== signature) {
      audio.stop();
      state.current = { signature, last: -Infinity, busy: false };
      warn('');
    }
    const run = state.current;
    if (
      run.busy ||
      (run.last !== -Infinity &&
        (options.mode === 'once' ||
          (options.mode === 'interval' && tick - run.last < options.interval * 1000)))
    )
      return;
    run.busy = true;
    run.last = tick;
    const ids = [...new Set([options.soundId, defaultId, 'original'])];
    const sources = [];
    for (const id of ids) {
      if (id === 'original') {
        sources.push(null);
        break;
      }
      if (sounds?.[id]) sources.push(sounds[id]);
    }
    audio.start(
      { ...options, sources, deadline, onFallback: () => warn('Som indisponível. Tentando o som padrão.') },
      () => {
        run.busy = false;
      },
    );
  }, [key, enabled, status, tick, deadline, signature, sounds, defaultId]);
  return {
    status: enabled ? status : audioStates.off,
    warning,
    initialize: () => engine.current?.initialize(true),
    stop: () => {
      engine.current?.stop();
      state.current = null;
    },
  };
}
