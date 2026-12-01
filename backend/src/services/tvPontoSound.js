import ffmpeg from 'ffmpeg-static';
import { spawn } from 'node:child_process';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { httpError } from '../utils/httpError.js';
export const soundFields = 'id,name,filename,format,duration,size,created_at';
const invalid = () =>
  httpError(
    400,
    'Áudio inválido, incompleto ou incompatível. Use MP3, WAV ou OGG de até 10 MB e 10 minutos.',
  );
export async function decodeSound(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16 || buf.length > 10 * 1024 * 1024) throw invalid();
  const tag = buf.toString('ascii', 0, 4);
  const format =
    tag === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE'
      ? 'wav'
      : tag === 'OggS'
        ? 'ogg'
        : buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 255 && (buf[1] & 224) === 224)
          ? 'mp3'
          : null;
  if (!format || (format === 'wav' && buf.readUInt32LE(4) + 8 > buf.length)) throw invalid();
  if (format === 'ogg') {
    let pos = 0,
      lastFlags = 0;
    while (pos < buf.length) {
      if (pos + 27 > buf.length || buf.toString('ascii', pos, pos + 4) !== 'OggS') throw invalid();
      lastFlags = buf[pos + 5];
      const n = buf[pos + 26];
      if (pos + 27 + n > buf.length) throw invalid();
      let bytes = 0;
      for (let i = 0; i < n; i++) bytes += buf[pos + 27 + i];
      pos += 27 + n + bytes;
    }
    if (pos !== buf.length || !(lastFlags & 4)) throw invalid();
  }
  const pcm = await new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpeg,
      [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-err_detect',
        'explode',
        '-protocol_whitelist',
        'pipe',
        '-f',
        format,
        '-i',
        'pipe:0',
        '-map',
        '0:a:0',
        '-vn',
        '-ac',
        '1',
        '-ar',
        '22050',
        '-f',
        's16le',
        'pipe:1',
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    let total = 0;
    const parts = [];
    const timer = setTimeout(() => proc.kill(), 20000);
    proc.stdout.on('data', (b) => {
      total += b.length;
      if (total > 600 * 44100) proc.kill();
      else parts.push(b);
    });
    proc.stdin.on('error', () => {});
    proc.on('error', () => {
      clearTimeout(timer);
      reject(httpError(503, 'Decodificador de áudio indisponível.'));
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code || code === null || !total || total > 600 * 44100) reject(invalid());
      else resolve(Buffer.concat(parts));
    });
    proc.stdin.end(buf);
  });
  const h = Buffer.alloc(44);
  h.write('RIFF');
  h.writeUInt32LE(pcm.length + 36, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(22050, 24);
  h.writeUInt32LE(44100, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return { format, duration: pcm.length / 44100, playable: Buffer.concat([h, pcm]) };
}
const signature = (id, expires) =>
  createHmac('sha256', process.env.JWT_SECRET)
    .update('tv-ponto-media/' + id + '/' + expires)
    .digest('hex');
export function soundUrl(id) {
  const expires = Math.floor(Date.now() / 3600000) * 3600 + 86400;
  return '/api/tv-ponto/media/' + id + '?expires=' + expires + '&sig=' + signature(id, expires);
}
export function allowedMedia(id, { expires, sig }) {
  return (
    /^\d{10}$/.test(expires) &&
    Number(expires) > Date.now() / 1000 &&
    typeof sig === 'string' &&
    /^[a-f0-9]{64}$/.test(sig) &&
    timingSafeEqual(Buffer.from(sig), Buffer.from(signature(id, expires)))
  );
}
