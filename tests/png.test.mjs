import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { decode, encode } from '../skills/game-perf/scripts/lib/png.mjs';

/** A seeded generator, so that a failure can be repeated. */
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return (state >> 16) & 0xff;
  };
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Writes a PNG of any colour type, with one forced filter type, from packed rows. */
function writePng({ width, height, depth = 8, colour, rows, filter = 0, bpp, palette, transparency, interlace = 0, idatParts = 1 }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, colour, 0, 0, interlace], 8);
  const filtered = [];
  let previous = new Array(rows[0].length).fill(0);
  for (const row of rows) {
    filtered.push(filter);
    for (let i = 0; i < row.length; i++) {
      const left = i < bpp ? 0 : row[i - bpp];
      const upLeft = i < bpp ? 0 : previous[i - bpp];
      const guess = [0, left, previous[i], (left + previous[i]) >> 1, paeth(left, previous[i], upLeft)][filter];
      filtered.push((row[i] - guess) & 0xff);
    }
    previous = row;
  }
  const packed = deflateSync(Buffer.from(filtered));
  const size = Math.ceil(packed.length / idatParts);
  const idat = Array.from({ length: idatParts }, (_, i) => chunk('IDAT', packed.subarray(i * size, (i + 1) * size)));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    ...(palette ? [chunk('PLTE', Buffer.from(palette))] : []),
    ...(transparency ? [chunk('tRNS', Buffer.from(transparency))] : []),
    ...idat,
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('encode and decode round trip on random pictures', () => {
  const next = random(7);
  for (const [width, height] of [[1, 1], [3, 5], [64, 33], [101, 2]]) {
    const data = Uint8Array.from({ length: width * height * 4 }, next);
    const back = decode(encode({ width, height, data }));
    assert.equal(back.width, width);
    assert.equal(back.height, height);
    assert.deepEqual(back.data, data);
  }
});

test('decodes each of the five filter types', () => {
  const next = random(11);
  const width = 9;
  const height = 7;
  for (const [colour, bpp] of [[6, 4], [2, 3]]) {
    const rows = Array.from({ length: height }, () => Array.from({ length: width * bpp }, next));
    const expected = rows.flatMap((row) => Array.from({ length: width }, (_, x) => {
      const pixel = row.slice(x * bpp, (x + 1) * bpp);
      return colour === 6 ? pixel : [...pixel, 255];
    }).flat());
    for (let filter = 0; filter <= 4; filter++) {
      const picture = decode(writePng({ width, height, colour, rows, filter, bpp, idatParts: 3 }));
      assert.deepEqual([...picture.data], expected, `colour type ${colour}, filter ${filter}`);
    }
  }
});

test('decodes greyscale at every depth, with tRNS', () => {
  const eight = decode(writePng({ width: 3, height: 1, colour: 0, bpp: 1, rows: [[0, 128, 255]], transparency: [0, 128] }));
  assert.deepEqual([...eight.data], [0, 0, 0, 255, 128, 128, 128, 0, 255, 255, 255, 255]);
  const one = decode(writePng({ width: 9, height: 1, depth: 1, colour: 0, bpp: 1, rows: [[0b10100000, 0b10000000]] }));
  assert.deepEqual([...one.data].filter((_, i) => i % 4 === 0), [255, 0, 255, 0, 0, 0, 0, 0, 255]);
  const two = decode(writePng({ width: 4, height: 1, depth: 2, colour: 0, bpp: 1, rows: [[0b00011011]] }));
  assert.deepEqual([...two.data].filter((_, i) => i % 4 === 0), [0, 85, 170, 255]);
  const four = decode(writePng({ width: 3, height: 1, depth: 4, colour: 0, bpp: 1, rows: [[0x0f, 0x50]] }));
  assert.deepEqual([...four.data].filter((_, i) => i % 4 === 0), [0, 255, 85]);
  const withAlpha = decode(writePng({ width: 2, height: 1, colour: 4, bpp: 2, rows: [[10, 20, 30, 40]] }));
  assert.deepEqual([...withAlpha.data], [10, 10, 10, 20, 30, 30, 30, 40]);
});

test('decodes palette pictures at 8 and 4 bits', () => {
  const palette = [255, 0, 0, 0, 255, 0, 0, 0, 255];
  const eight = decode(writePng({ width: 3, height: 1, colour: 3, bpp: 1, rows: [[2, 0, 1]], palette, transparency: [50] }));
  assert.deepEqual([...eight.data], [0, 0, 255, 255, 255, 0, 0, 50, 0, 255, 0, 255]);
  const four = decode(writePng({ width: 3, height: 1, depth: 4, colour: 3, bpp: 1, rows: [[0x21, 0x00]], palette }));
  assert.deepEqual([...four.data], [0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255]);
});

test('reads 16-bit pictures by their high byte', () => {
  const rows = [[0x12, 0x34, 0xab, 0xcd, 0xff, 0x00], [0x00, 0xff, 0x80, 0x01, 0x40, 0x40]];
  const picture = decode(writePng({ width: 1, height: 2, depth: 16, colour: 2, bpp: 6, rows, filter: 4 }));
  assert.deepEqual([...picture.data], [0x12, 0xab, 0xff, 255, 0x00, 0x80, 0x40, 255]);
  // The transparent colour is matched on all 16 bits.
  const grey = decode(writePng({ width: 2, height: 1, depth: 16, colour: 0, bpp: 2, rows: [[9, 1, 9, 2]], transparency: [9, 2] }));
  assert.deepEqual([...grey.data], [9, 9, 9, 255, 9, 9, 9, 0]);
});

test('refuses a corrupted CRC', () => {
  const file = encode({ width: 2, height: 2, data: new Uint8Array(16) });
  file[file.indexOf('IDAT') + 4] ^= 1;
  assert.throws(() => decode(file), /bad CRC in IDAT/);
});

test('refuses interlaced, truncated and foreign files', () => {
  const rows = [[0, 0, 0]];
  assert.throws(() => decode(writePng({ width: 1, height: 1, colour: 2, bpp: 3, rows, interlace: 1 })), /interlaced/);
  assert.throws(() => decode(writePng({ width: 1, height: 1, colour: 2, bpp: 3, rows }).subarray(0, 40)), /truncated/);
  assert.throws(() => decode(Buffer.from('not a picture')), /not a PNG/);
  assert.throws(() => decode(writePng({ width: 1, height: 1, depth: 4, colour: 2, bpp: 3, rows })), /bit depth/);
  assert.throws(() => decode(writePng({ width: 4, height: 4, colour: 2, bpp: 3, rows })), /does not match/);
});
