// A small PNG reader and writer. Pixels are always 8-bit RGBA on the outside.
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const MAX_PIXELS = 1 << 26; // 8192 x 8192: a larger header is a broken or hostile file

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function fail(message) {
  throw new Error(`PNG: ${message}`);
}

function readChunks(buffer) {
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) fail('not a PNG file');
  const chunks = [];
  let at = 8;
  while (at + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(at);
    const end = at + 8 + length;
    if (end + 4 > buffer.length) fail('truncated file');
    const type = buffer.toString('latin1', at + 4, at + 8);
    if (crc32(buffer.subarray(at + 4, end)) !== buffer.readUInt32BE(end)) fail(`bad CRC in ${type} chunk`);
    chunks.push({ type, data: buffer.subarray(at + 8, end) });
    if (type === 'IEND') return chunks;
    at = end + 4;
  }
  return fail('truncated file: no IEND chunk');
}

function paeth(left, up, upLeft) {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) return left;
  return pb <= pc ? up : upLeft;
}

/** Undoes the row filter in place. `previous` is the unfiltered row above, or zeros. */
function unfilter(filter, row, previous, bpp) {
  const n = row.length;
  if (filter === 0) return;
  if (filter === 1) {
    for (let i = bpp; i < n; i++) row[i] = (row[i] + row[i - bpp]) & 0xff;
  } else if (filter === 2) {
    for (let i = 0; i < n; i++) row[i] = (row[i] + previous[i]) & 0xff;
  } else if (filter === 3) {
    for (let i = 0; i < n; i++) row[i] = (row[i] + (((i < bpp ? 0 : row[i - bpp]) + previous[i]) >> 1)) & 0xff;
  } else if (filter === 4) {
    for (let i = 0; i < n; i++) {
      const left = i < bpp ? 0 : row[i - bpp];
      const upLeft = i < bpp ? 0 : previous[i - bpp];
      row[i] = (row[i] + paeth(left, previous[i], upLeft)) & 0xff;
    }
  } else fail(`unknown filter type ${filter}`);
}

export function decode(buffer) {
  const chunks = readChunks(buffer);
  const header = chunks[0];
  if (header?.type !== 'IHDR' || header.data.length !== 13) fail('missing IHDR chunk');
  const width = header.data.readUInt32BE(0);
  const height = header.data.readUInt32BE(4);
  const [depth, colour, compression, filtering, interlace] = header.data.subarray(8);
  if (!width || !height || width * height > MAX_PIXELS) fail(`unsupported size ${width}x${height}`);
  if (!DEPTHS[colour]?.includes(depth)) fail(`unsupported colour type ${colour} with bit depth ${depth}`);
  if (compression !== 0 || filtering !== 0) fail('unknown compression or filter method');
  if (interlace !== 0) fail('interlaced files are not supported: save the picture without interlacing');

  const palette = chunks.find((c) => c.type === 'PLTE')?.data;
  const transparency = chunks.find((c) => c.type === 'tRNS')?.data;
  if (colour === 3 && !palette) fail('palette picture without a PLTE chunk');

  const channels = CHANNELS[colour];
  const rowBytes = Math.ceil((width * channels * depth) / 8);
  const bpp = Math.max(1, Math.ceil((channels * depth) / 8));
  const expected = (rowBytes + 1) * height;
  const idat = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  const raw = inflateSync(idat, { maxOutputLength: expected });
  if (raw.length !== expected) fail('image data does not match the size in the header');

  // The transparent colour of greyscale and RGB pictures, in samples of the file's depth.
  const key = transparency && (colour === 0 || colour === 2)
    ? Array.from({ length: channels }, (_, c) => transparency.readUInt16BE(c * 2))
    : null;
  const scale = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
  const data = new Uint8Array(width * height * 4);
  const samples = new Array(channels);
  let previous = new Uint8Array(rowBytes);

  for (let y = 0; y < height; y++) {
    const start = y * (rowBytes + 1);
    const row = raw.subarray(start + 1, start + 1 + rowBytes);
    unfilter(raw[start], row, previous, bpp);
    previous = row;
    let out = y * width * 4;
    if (depth === 8 && colour === 6) {
      data.set(row, out);
      continue;
    }
    for (let x = 0; x < width; x++, out += 4) {
      for (let c = 0; c < channels; c++) {
        const i = x * channels + c;
        if (depth === 8) samples[c] = row[i];
        else if (depth === 16) samples[c] = (row[i * 2] << 8) | row[i * 2 + 1];
        else samples[c] = (row[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1);
      }
      const byte = (s) => (depth === 16 ? s >> 8 : s * scale);
      let alpha = 255;
      if (colour === 3) {
        const index = samples[0];
        if (index * 3 + 2 >= palette.length) fail('palette index out of range');
        data[out] = palette[index * 3];
        data[out + 1] = palette[index * 3 + 1];
        data[out + 2] = palette[index * 3 + 2];
        if (transparency && index < transparency.length) alpha = transparency[index];
      } else if (colour === 0 || colour === 4) {
        data[out] = data[out + 1] = data[out + 2] = byte(samples[0]);
        if (colour === 4) alpha = byte(samples[1]);
        else if (key && samples[0] === key[0]) alpha = 0;
      } else {
        data[out] = byte(samples[0]);
        data[out + 1] = byte(samples[1]);
        data[out + 2] = byte(samples[2]);
        if (colour === 6) alpha = byte(samples[3]);
        else if (key && samples.every((s, c) => s === key[c])) alpha = 0;
      }
      data[out + 3] = alpha;
    }
  }
  return { width, height, data };
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encode({ width, height, data }) {
  if (!(width > 0 && height > 0) || data.length !== width * height * 4) fail('data does not match width x height x 4');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rowBytes = width * 4;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const out = y * (rowBytes + 1);
    raw[out] = 2; // "up" filter: cheap, and screenshots compress well with it
    for (let i = 0; i < rowBytes; i++) {
      const at = y * rowBytes + i;
      raw[out + 1 + i] = data[at] - (y ? data[at - rowBytes] : 0);
    }
  }
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
