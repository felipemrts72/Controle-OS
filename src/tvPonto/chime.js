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
  const status = () => {
    if (!disposed)
      report(failed ? audioStates.error : ctx?.state === 'running' ? audioStates.ready : audioStates.blocked);
  };
  function stop() {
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
  function play(volume, duration, remaining) {
    if (!ctx || ctx.state !== 'running') {
      status();
      return false;
    }
    try {
      stop();
      voice = playChime(ctx, volume, duration, remaining);
      return true;
    } catch {
      failed = true;
      status();
      stop();
      return false;
    }
  }
  function dispose() {
    disposed = true;
    stop();
    if (ctx) {
      ctx.onstatechange = null;
      ctx.close().catch(() => {});
    }
  }
  return { initialize, stop, play, dispose };
}
