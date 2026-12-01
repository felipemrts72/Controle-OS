// PCM fallback for television browsers offering HTML audio without Web Audio.
export function wave(duration, volume, limit = duration, silent = false) {
  const rate = 22050,
    length = Math.max(1, Math.round(rate * Math.min(duration, limit)));
  const bytes = new ArrayBuffer(44 + length * 2),
    v = new DataView(bytes);
  const tag = (at, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  tag(0, 'RIFF');
  v.setUint32(4, 36 + length * 2, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, length * 2, true);
  if (!silent) {
    const pulse = duration * 0.23,
      attack = Math.min(0.045, pulse / 3);
    for (let i = 0; i < length; i++) {
      const t = i / rate,
        local = t % (duration / 3);
      if (local >= pulse) continue;
      const envelope = local < attack ? local / attack : Math.exp((-6 * (local - attack)) / (pulse - attack));
      const chord =
        0.24 * Math.sin(2 * Math.PI * 392 * local) + 0.13 * Math.sin(2 * Math.PI * 493.88 * local);
      const fade = Math.min(1, (length - i) / (rate * 0.02));
      v.setInt16(44 + 2 * i, Math.round(((32767 * volume) / 100) * envelope * chord * fade), true);
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
