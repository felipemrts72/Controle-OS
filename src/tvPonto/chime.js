import { mediaChime } from './mediaChime.js';
export const audioStates = {
  ready: 'Áudio disponível',
  off: 'Áudio desativado',
  blocked: 'Áudio bloqueado pelo navegador',
  error: 'Falha na reprodução',
};

// A fixed two-note chord with three separate envelopes. The same voice serves tests and scheduled calls.
export function playChime(ctx, volume, duration, remaining = duration) {
  const start = ctx.currentTime,
    end = start + Math.min(duration, remaining);
  const bus = ctx.createGain();
  bus.gain.value = volume / 100;
  bus.connect(ctx.destination);
  const nodes = [];
  for (let pulse = 0; pulse < 3; pulse++) {
    const at = start + (pulse * duration) / 3,
      stop = Math.min(at + duration * 0.23, end);
    if (stop - at < 0.025) continue;
    for (const [frequency, level] of [
      [392, 0.24],
      [493.88, 0.13],
    ]) {
      const oscillator = ctx.createOscillator(),
        envelope = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(level, at + Math.min(0.045, (stop - at) / 3));
      envelope.gain.exponentialRampToValueAtTime(0.001, stop);
      oscillator.connect(envelope);
      envelope.connect(bus);
      oscillator.start(at);
      oscillator.stop(stop);
      nodes.push([oscillator, envelope]);
    }
  }
  let released = false;
  function stop() {
    if (released) return;
    released = true;
    for (const [osc, env] of nodes) {
      osc.onended = null;
      try {
        osc.stop();
      } catch {}
      osc.disconnect();
      env.disconnect();
    }
    bus.disconnect();
  }
  if (nodes.length) nodes.at(-1)[0].onended = stop;
  else stop();
  return { stop };
}
export function makeAudio(report) {
  if (!(window.AudioContext || window.webkitAudioContext)) return mediaChime(report, audioStates);
  let ctx = null,
    voice = null,
    disposed = false,
    failed = false;
  let generation = 0,
    cached = null,
    controller = null;
  const status = () => {
    if (!disposed)
      report(failed ? audioStates.error : ctx?.state === 'running' ? audioStates.ready : audioStates.blocked);
  };
  function stop() {
    generation++;
    controller?.abort();
    controller = null;
    voice?.stop();
    voice = null;
  }
  function initialize(gesture) {
    if (disposed) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error();
      if (!ctx || ctx.state === 'closed') {
        ctx = new Audio();
        ctx.onstatechange = status;
      }
      failed = false;
      let generation = 0,
        cached = null,
        controller = null;
      status();
      if (gesture && ctx.state !== 'running')
        ctx.resume().then(status, () => {
          if (!disposed) report(audioStates.blocked);
        });
    } catch {
      failed = true;
      status();
    }
  }
  async function start(options, done) {
    stop();
    const gen = generation;
    if (!ctx || ctx.state !== 'running') {
      status();
      done();
      return;
    }
    for (const url of options.sources) {
      try {
        if (!url) {
          const remaining = (options.deadline - performance.now()) / 1000;
          if (remaining <= 0) break;
          const length = Math.min(3, options.limit || 3, remaining);
          const chime = playChime(ctx, options.volume, 3, length);
          const timer = setTimeout(done, length * 1000);
          voice = {
            stop() {
              clearTimeout(timer);
              chime.stop();
            },
          };
          return;
        }
        if (!cached || cached.url !== url) {
          controller = new AbortController();
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) throw new Error();
          const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
          if (gen !== generation) return;
          cached = { url, buffer };
        }
        if (gen !== generation) return;
        const length = Math.min(
          cached.buffer.duration,
          options.limit || Infinity,
          (options.deadline - performance.now()) / 1000,
        );
        if (length <= 0) break;
        const node = ctx.createBufferSource(),
          gain = ctx.createGain();
        node.buffer = cached.buffer;
        gain.gain.value = options.volume / 100;
        node.connect(gain);
        gain.connect(ctx.destination);
        const cleanup = () => {
          node.onended = null;
          node.disconnect();
          gain.disconnect();
        };
        voice = {
          stop() {
            cleanup();
            try {
              node.stop();
            } catch {}
          },
        };
        node.onended = () => {
          cleanup();
          done();
        };
        node.start(0, 0, length);
        return;
      } catch {
        if (gen !== generation) return;
        options.onFallback?.();
      }
    }
    if (gen === generation) done();
  }
  function dispose() {
    disposed = true;
    stop();
    if (ctx) {
      ctx.onstatechange = null;
      ctx.close().catch(() => {});
    }
  }
  return { initialize, stop, start, dispose };
}
