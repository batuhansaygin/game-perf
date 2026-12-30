const STEPS = Array.from({ length: 89 }, (_, i) => Math.round(7 * 1.1 ** i));
const INDEX_SHIFT = [-1, -1, -1, -1, 2, 4, 6, 8];

// IMA ADPCM, one channel. Header: sample rate (u32), sample count (u32).
export function decodeAdpcm(bytes) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, 8);
  const rate = header.getUint32(0, true);
  const count = header.getUint32(4, true);
  const samples = new Float32Array(count);
  let predictor = 0;
  let index = 0;
  for (let i = 0; i < count; i++) {
    const byte = bytes[8 + (i >> 1)];
    const code = i & 1 ? byte >> 4 : byte & 15;
    const step = STEPS[index];
    let delta = step >> 3;
    if (code & 4) delta += step;
    if (code & 2) delta += step >> 1;
    if (code & 1) delta += step >> 2;
    predictor += code & 8 ? -delta : delta;
    predictor = Math.max(-32768, Math.min(32767, predictor));
    index = Math.max(0, Math.min(88, index + INDEX_SHIFT[code & 7]));
    samples[i] = predictor / 32768;
  }
  return { samples, rate };
}
