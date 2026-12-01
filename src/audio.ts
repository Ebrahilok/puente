// PCM helpers: Discord gives 48 kHz stereo s16le; Whisper wants 16 kHz mono.

/** 48 kHz stereo s16le -> 16 kHz mono s16le (average L/R, then average each group of 3 samples). */
export function toWhisperPcm(stereo48k: Buffer): Int16Array {
  const frames = Math.floor(stereo48k.length / 4);
  const outLen = Math.floor(frames / 3);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const off = (i * 3 + k) * 4;
      sum += stereo48k.readInt16LE(off) + stereo48k.readInt16LE(off + 2);
    }
    out[i] = Math.round(sum / 6);
  }
  return out;
}

/** Root-mean-square level, 0..1. Used to drop segments that are only noise. */
export function rms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let acc = 0;
  for (let i = 0; i < pcm.length; i++) acc += pcm[i] * pcm[i];
  return Math.sqrt(acc / pcm.length) / 32768;
}

/** Wraps mono s16le samples in a WAV container. */
export function wav(pcm: Int16Array, sampleRate = 16000): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); // fmt chunk size
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28); // byte rate
  h.writeUInt16LE(2, 32); // block align
  h.writeUInt16LE(16, 34); // bits per sample
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Bytes of 48 kHz stereo s16le per second. */
export const BYTES_PER_SECOND_48K_STEREO = 48000 * 2 * 2;
