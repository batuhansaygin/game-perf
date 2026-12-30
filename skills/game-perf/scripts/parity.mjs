#!/usr/bin/env node
// Proves that a picture did not change, measured against the noise of the unchanged build.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { decode, encode } from './lib/png.mjs';

const HELP = `Usage:
  node parity.mjs diff   <a.png> <b.png> [--mask <mask.png>] [--heat <out.png>] [--ignore x,y,w,h]
  node parity.mjs check  --a <dir> --a2 <dir...> --b <dir> [--report <dir>]
  node parity.mjs mutate <in.png> --out <out.png> [--kind patch|shift|dim]

Three figures describe a difference:
  diffPpm     pixels whose |dR| + |dG| + |dB| is greater than --step, per million
  window.max  the most such pixels inside any --window square (a small local change)
  tone.max    the largest shift of the mean colour of any --block square, in levels
              of one channel (a faint change over an area)

Flags:
  --step <n>          difference a pixel must exceed (default 24)
  --alpha             count the alpha channel too
  --allow-blank       diff, check: accept a picture of one single colour (else exit 3: it is
                      usually a capture that failed, and two of those look identical)
  --window <n>        side of the sliding square (default 6)
  --block <n>         side of the tone square, even (default 16)
  --mask <png>        diff: non-black pixels of this picture are ignored
  --ignore x,y,w,h    diff: ignore a rectangle (repeatable)
  --heat <png>        diff: write a heat map
  --a, --a2 <dir>     check: captures of the unchanged build, taken twice or more
  --b <dir>           check: captures of the changed build
  --report <dir>      check: one JSON and heat map per scene, and index.md
  --ppm-slack <n>     check: differing pixels allowed per million (default 5)
  --window-max <n>    check: most differing pixels allowed in one window (default 6)
  --tone-slack <n>    check: tone shift a block may have above its own in the unchanged build
                      (default 1.0)
  --mask-max <pct>    check: noise mask above this share makes a scene unproven (default 5)
  --kind <name>       mutate: patch (default), shift or dim
  --out <file>        mutate: the changed picture; diff and check: JSON goes there
  --help

Exit codes: 0 done, 1 a scene changed or could not be read, 2 usage error, unreadable
input or a picture that cannot carry the mutation, 3 nothing changed but the proof does not
hold: a blank picture, a scene that is unproven, or one in --a2 or --b and not in --a.`;

const OPTIONS = {
  step: { type: 'string' },
  alpha: { type: 'boolean' },
  'allow-blank': { type: 'boolean' },
  window: { type: 'string' },
  block: { type: 'string' },
  mask: { type: 'string' },
  ignore: { type: 'string', multiple: true },
  heat: { type: 'string' },
  a: { type: 'string' },
  a2: { type: 'string', multiple: true },
  b: { type: 'string' },
  report: { type: 'string' },
  'ppm-slack': { type: 'string' },
  'window-max': { type: 'string' },
  'tone-slack': { type: 'string' },
  'mask-max': { type: 'string' },
  kind: { type: 'string' },
  out: { type: 'string' },
  help: { type: 'boolean' },
};

const COMMAND_FLAGS = {
  diff: ['step', 'alpha', 'window', 'block', 'mask', 'ignore', 'heat', 'out', 'allow-blank'],
  check: ['step', 'alpha', 'window', 'block', 'a', 'a2', 'b', 'report', 'ppm-slack', 'window-max', 'tone-slack', 'mask-max', 'out', 'allow-blank'],
  mutate: ['kind', 'out'],
};

const DEFAULT_STEP = 24;
const NOISE_STEP = 8;
const DILATE_PX = 2;
const DIM_SIZE = 128;
const DIM_MIN_MEAN = 64;
const LIVELY_REASON = 'too lively to prove anything: freeze the scene better';

const say = (line) => process.stderr.write(`${line}\n`);

function readPng(file) {
  try {
    return decode(readFileSync(file));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
}

/** A capture that failed: every pixel has one and the same value. */
class BlankPicture extends Error {}

function refuseBlank(picture, file) {
  const { data } = picture;
  for (let i = 4; i < data.length; i++) if (data[i] !== data[i & 3]) return picture;
  throw new BlankPicture(`blank picture: ${file} is one single colour (--allow-blank if that is what the scene shows)`);
}

function numberFlag(values, name, fallback, minimum = 0) {
  if (values[name] === undefined) return fallback;
  const number = Number(values[name]);
  if (values[name].trim() === '' || !Number.isFinite(number) || number < minimum) {
    throw new Error(`--${name} needs a number of ${minimum} or more, got "${values[name]}"`);
  }
  return number;
}

function sameSize(a, b, nameA, nameB) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`different sizes: ${nameA} is ${a.width}x${a.height}, ${nameB} is ${b.width}x${b.height}`);
  }
}

/** Largest count of set pixels inside any size x size square, by a summed-area table. */
function busiestWindow(hits, width, height, size) {
  const stride = width + 1;
  const table = new Int32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += hits[y * width + x];
      table[(y + 1) * stride + x + 1] = table[y * stride + x + 1] + row;
    }
  }
  const w = Math.min(size, width);
  const h = Math.min(size, height);
  let max = 0;
  let at = null;
  for (let y = 0; y + h <= height; y++) {
    for (let x = 0; x + w <= width; x++) {
      const count = table[(y + h) * stride + x + w] - table[y * stride + x + w]
        - table[(y + h) * stride + x] + table[y * stride + x];
      if (count > max) {
        max = count;
        at = { x, y };
      }
    }
  }
  return { size, max, at };
}

/**
 * The largest shift of the mean colour over any block x block square, placed at half-block
 * steps. `sums` holds, per half-block cell, the signed R, G, B differences and the pixel count.
 */
function busiestTone(sums, across, down, width, height, block) {
  const cell = block / 2;
  let max = 0;
  let at = null;
  const shifts = new Float64Array(across * down); // by the block's place
  for (let cy = 0; cy < Math.max(1, down - 1); cy++) {
    for (let cx = 0; cx < Math.max(1, across - 1); cx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let y = cy; y < Math.min(down, cy + 2); y++) {
        for (let i = (y * across + cx) * 4; i < (y * across + Math.min(across, cx + 2)) * 4; i += 4) {
          r += sums[i];
          g += sums[i + 1];
          b += sums[i + 2];
          count += sums[i + 3];
        }
      }
      const area = Math.min(block, width - cx * cell) * Math.min(block, height - cy * cell);
      if (count === 0 || count * 4 < area) continue;
      const shift = Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) / count;
      shifts[cy * across + cx] = shift;
      if (shift > max) {
        max = shift;
        at = { x: cx * cell, y: cy * cell };
      }
    }
  }
  return { block, max, at, shifts, across };
}

/** The block whose shift lies furthest above what the same block does between unchanged captures. */
function toneExcess(change, noise) {
  const cell = change.block / 2;
  let worst = { max: 0, at: null, change: 0, noise: 0 };
  for (let i = 0; i < change.shifts.length; i++) {
    const excess = change.shifts[i] - noise[i];
    if (excess <= worst.max) continue;
    const at = { x: (i % change.across) * cell, y: Math.floor(i / change.across) * cell };
    worst = { max: excess, at, change: change.shifts[i], noise: noise[i] };
  }
  return worst;
}

/** Compares two pictures of one size. `ignored` marks pixels that are left out. */
function compare(a, b, { step, alpha, windowSize, block, ignored }) {
  const { width, height } = a;
  const cell = block / 2;
  const across = Math.ceil(width / cell);
  const down = Math.ceil(height / cell);
  const sums = new Float64Array(across * down * 4);
  const hits = new Uint8Array(width * height);
  let diffPixels = 0;
  let compared = 0;
  let maxDelta = 0;
  let deltaSum = 0;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let p = 0, i = 0; p < hits.length; p++, i += 4) {
    if (ignored?.[p]) continue;
    compared++;
    const x = p % width;
    const y = (p - x) / width;
    const s = (Math.floor(y / cell) * across + Math.floor(x / cell)) * 4;
    sums[s] += b.data[i] - a.data[i];
    sums[s + 1] += b.data[i + 1] - a.data[i + 1];
    sums[s + 2] += b.data[i + 2] - a.data[i + 2];
    sums[s + 3]++;
    let delta = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    if (alpha) delta += Math.abs(a.data[i + 3] - b.data[i + 3]);
    deltaSum += delta;
    if (delta > maxDelta) maxDelta = delta;
    if (delta <= step) continue;
    hits[p] = 1;
    diffPixels++;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  const { shifts, across: places, ...tone } = busiestTone(sums, across, down, width, height, block);
  const result = {
    width,
    height,
    diffPixels,
    diffPpm: compared ? (diffPixels / compared) * 1e6 : 0,
    maxDelta,
    meanDelta: compared ? deltaSum / compared : 0,
    bbox: diffPixels ? { x: left, y: top, w: right - left + 1, h: bottom - top + 1 } : null,
    window: busiestWindow(hits, width, height, windowSize),
    tone,
  };
  return { result, hits, blocks: { block, shifts, across: places } };
}

/** The picture dimmed, ignored pixels tinted blue, differing pixels in magenta. */
function heatMap(picture, hits, ignored) {
  const data = new Uint8Array(picture.data.length);
  for (let p = 0, i = 0; p < hits.length; p++, i += 4) {
    const grey = (picture.data[i] * 77 + picture.data[i + 1] * 150 + picture.data[i + 2] * 29) >> 10;
    if (hits[p]) data.set([255, 0, 255, 255], i);
    else data.set([grey, grey, ignored?.[p] ? grey + 96 : grey, 255], i);
  }
  return { width: picture.width, height: picture.height, data };
}

function parseRectangle(text) {
  const parts = text.split(',').map((part) => (part.trim() === '' ? NaN : Number(part)));
  if (parts.length !== 4 || !parts.every(Number.isInteger) || parts[2] < 1 || parts[3] < 1) {
    throw new Error(`--ignore needs x,y,w,h in pixels, got "${text}"`);
  }
  return parts;
}

function ignoredPixels(picture, maskFile, rectangles) {
  if (maskFile === undefined && rectangles.length === 0) return null;
  const { width, height } = picture;
  const ignored = new Uint8Array(width * height);
  if (maskFile !== undefined) {
    const mask = readPng(maskFile);
    sameSize(picture, mask, 'the picture', maskFile);
    for (let p = 0, i = 0; p < ignored.length; p++, i += 4) {
      if (mask.data[i] || mask.data[i + 1] || mask.data[i + 2]) ignored[p] = 1;
    }
  }
  for (const [x, y, w, h] of rectangles) {
    for (let row = Math.max(0, y); row < Math.min(height, y + h); row++) {
      ignored.fill(1, row * width + Math.max(0, x), row * width + Math.max(0, Math.min(width, x + w)));
    }
  }
  return ignored;
}

/** Grows every set pixel into a square that reaches `reach` pixels each way. */
function dilate(mask, width, height, reach) {
  const wide = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) wide.fill(1, y * width + Math.max(0, x - reach), y * width + Math.min(width, x + reach + 1));
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!wide[y * width + x]) continue;
      for (let row = Math.max(0, y - reach); row <= Math.min(height - 1, y + reach); row++) out[row * width + x] = 1;
    }
  }
  return out;
}

function settings(values) {
  const block = numberFlag(values, 'block', 16, 2);
  if (block % 2 !== 0) throw new Error(`--block needs an even number, got "${values.block}"`);
  return {
    block,
    step: numberFlag(values, 'step', DEFAULT_STEP),
    alpha: Boolean(values.alpha),
    windowSize: Math.floor(numberFlag(values, 'window', 6, 1)),
  };
}

function diff(files, values) {
  if (files.length !== 2) throw new Error('diff needs two pictures: <a.png> <b.png>');
  const options = settings(values);
  const rectangles = (values.ignore ?? []).map(parseRectangle);
  const [a, b] = files.map(readPng);
  sameSize(a, b, files[0], files[1]);
  if (!values['allow-blank']) {
    try {
      refuseBlank(a, files[0]);
      refuseBlank(b, files[1]);
    } catch (error) {
      say(`error: ${error.message}`);
      return { code: 3, json: { command: 'diff', error: error.message } };
    }
  }
  const ignored = ignoredPixels(a, values.mask, rectangles);
  const { result, hits } = compare(a, b, { ...options, ignored });
  if (values.heat !== undefined) writeFileSync(values.heat, encode(heatMap(a, hits, ignored)));
  say(`${result.diffPixels} pixels differ (${result.diffPpm.toFixed(1)} ppm), max delta ${result.maxDelta}, `
    + `${result.window.max} in the busiest ${options.windowSize}x${options.windowSize} window, `
    + `tone shift ${result.tone.max.toFixed(2)}`);
  return { code: 0, json: result };
}

function pngNames(dir) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`not a directory: ${dir}`);
  return readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.png')).sort();
}

function checkScene(name, dirs, options) {
  const load = (dir) => {
    const file = join(dir, name);
    if (!statSync(file, { throwIfNoEntry: false })) throw new Error(`${name} is missing in ${dir}`);
    const picture = readPng(file);
    return options.allowBlank ? picture : refuseBlank(picture, file);
  };
  const a = load(dirs.a);
  const mask = new Uint8Array(a.width * a.height);
  let noise = null;
  const unchanged = dirs.a2.map((dir) => {
    const again = load(dir);
    sameSize(a, again, join(dirs.a, name), join(dir, name));
    const { hits } = compare(a, again, { ...options, step: Math.min(NOISE_STEP, options.step) });
    for (let p = 0; p < mask.length; p++) mask[p] |= hits[p];
    const { result } = compare(a, again, options);
    const worse = !noise || result.diffPixels > noise.diffPixels
      || (result.diffPixels === noise.diffPixels && result.window.max > noise.window.max);
    if (worse) noise = result;
    return again;
  });
  const b = load(dirs.b);
  sameSize(a, b, join(dirs.a, name), join(dirs.b, name));
  const ignored = dilate(mask, a.width, a.height, DILATE_PX);
  // The tone of the unchanged build is only comparable under the same, final mask.
  const same = unchanged.map((again) => compare(a, again, { ...options, ignored }));
  noise.tone = same.map((c) => c.result.tone).reduce((worst, tone) => (tone.max > worst.max ? tone : worst));
  const { result: change, hits, blocks } = compare(a, b, { ...options, ignored });
  // Each block against its own noise: a lively corner must not loosen the limit elsewhere.
  const noiseShifts = same.map((c) => c.blocks.shifts)
    .reduce((worst, shifts) => worst.map((v, i) => Math.max(v, shifts[i])));
  const excess = toneExcess(blocks, noiseShifts);
  const maskCoveragePct = (ignored.reduce((total, v) => total + v, 0) / ignored.length) * 100;
  const bytes = ({ data }) => Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const exceeded = change.diffPpm > options.ppmSlack
    || change.window.max > options.windowMax
    || excess.max > options.toneSlack;
  let verdict = 'within-noise';
  if (bytes(a).equals(bytes(b))) verdict = 'identical';
  else if (exceeded) verdict = 'changed';
  else if (maskCoveragePct > options.maskMax) verdict = 'unproven';
  const scene = { name, verdict, maskCoveragePct, noise, change, toneExcess: excess };
  if (verdict === 'unproven') scene.reason = LIVELY_REASON;
  return { scene, heat: () => heatMap(a, hits, ignored) };
}

function reportIndex(scenes) {
  const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
  const rows = scenes.map((s) => `| ${[
    s.name,
    s.verdict,
    s.change ? s.change.diffPpm.toFixed(1) : '-',
    s.change ? s.change.window.max : '-',
    s.change ? s.change.tone.max.toFixed(2) : '-',
    s.maskCoveragePct === undefined ? '-' : s.maskCoveragePct.toFixed(2),
    s.error ?? s.reason ?? '',
  ].map(cell).join(' | ')} |`);
  return [
    '# Parity report',
    '',
    '| Scene | Verdict | Changed ppm | Busiest window | Tone | Mask % | Note |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

function check(files, values) {
  if (files.length) throw new Error(`unexpected argument "${files[0]}"`);
  if (!values.a || !values.a2 || !values.b) throw new Error('check needs --a <dir>, --a2 <dir...> and --b <dir>');
  const options = {
    ...settings(values),
    ppmSlack: numberFlag(values, 'ppm-slack', 5),
    windowMax: numberFlag(values, 'window-max', 6),
    toneSlack: numberFlag(values, 'tone-slack', 1),
    maskMax: numberFlag(values, 'mask-max', 5),
    allowBlank: Boolean(values['allow-blank']),
  };
  const dirs = { a: values.a, a2: values.a2, b: values.b };
  const names = pngNames(dirs.a);
  if (names.length === 0) throw new Error(`no PNG files in ${dirs.a}`);
  const unchecked = [...new Set([...dirs.a2, dirs.b].flatMap(pngNames))].filter((name) => !names.includes(name));
  if (values.report !== undefined) mkdirSync(values.report, { recursive: true });

  const scenes = names.map((name) => {
    let outcome;
    try {
      outcome = checkScene(name, dirs, options);
    } catch (error) {
      outcome = { scene: { name, verdict: error instanceof BlankPicture ? 'blank' : 'error', error: error.message } };
    }
    const { scene, heat } = outcome;
    if (values.report !== undefined) {
      const stem = join(values.report, name.slice(0, -4));
      writeFileSync(`${stem}.json`, `${JSON.stringify(scene, null, 2)}\n`);
      if (heat) writeFileSync(`${stem}.heat.png`, encode(heat()));
    }
    say(`${scene.verdict.padEnd(12)} ${name}${scene.error ? `: ${scene.error}` : ''}${scene.reason ? `: ${scene.reason}` : ''}`);
    return scene;
  });
  if (unchecked.length) say(`error: not checked because they are not in ${dirs.a}: ${unchecked.join(', ')}`);
  if (values.report !== undefined) writeFileSync(join(values.report, 'index.md'), reportIndex(scenes));

  const has = (...verdicts) => scenes.some((s) => verdicts.includes(s.verdict));
  const code = has('changed', 'error') ? 1 : has('unproven', 'blank') || unchecked.length ? 3 : 0;
  const passed = code === 0;
  return { code, json: { command: 'check', passed, scenes, unchecked } };
}

/** 40 up on every colour channel, or down where up would leave the range. */
function patch(picture) {
  const { width, height, data } = picture;
  const w = Math.min(6, width);
  const h = Math.min(6, height);
  const x = (width - w) >> 1;
  const y = (height - h) >> 1;
  for (let row = y; row < y + h; row++) {
    for (let i = (row * width + x) * 4; i < (row * width + x + w) * 4; i += 4) {
      for (let c = 0; c < 3; c++) data[i + c] += data[i + c] <= 215 ? 40 : -40;
    }
  }
  return { x, y, w, h };
}

function shiftRegion(source, target, { x, y, w, h }) {
  for (let row = y; row < y + h; row++) {
    const from = (row * source.width + x) * 4;
    target.data.set(source.data.subarray(from, from + w * 4), from + 4);
  }
}

/** Moves a region one pixel right: the one nearest the centre where that is visible. */
function shift(picture) {
  const { width, height } = picture;
  if (width < 2) throw new Error('the picture is too narrow to shift');
  const w = Math.min(64, width - 1);
  const h = Math.min(64, height);
  const centre = { x: (width - w - 1) >> 1, y: (height - h) >> 1 };
  const starts = (limit, size, middle) => {
    const list = [middle];
    for (let at = 0; at <= limit; at += Math.max(1, size >> 1)) list.push(at);
    return list;
  };
  const candidates = starts(height - h, h, centre.y)
    .flatMap((y) => starts(width - w - 1, w, centre.x).map((x) => ({ x, y, w, h })))
    .sort((p, q) => Math.hypot(p.x - centre.x, p.y - centre.y) - Math.hypot(q.x - centre.x, q.y - centre.y));
  const source = { width, height, data: picture.data.slice() };
  // Visible means at least as many changed pixels as one straight edge across the region.
  const visible = ({ x, y }) => {
    const d = source.data;
    let count = 0;
    for (let row = y; row < y + h && count < h; row++) {
      for (let i = (row * width + x) * 4; i < (row * width + x + w) * 4; i += 4) {
        if (Math.abs(d[i] - d[i + 4]) + Math.abs(d[i + 1] - d[i + 5]) + Math.abs(d[i + 2] - d[i + 6]) > DEFAULT_STEP) count++;
      }
    }
    return count >= h;
  };
  const region = candidates.find(visible);
  if (!region) throw new Error('shift cannot change this picture: it has no visible edge; use --kind patch');
  shiftRegion(source, picture, region);
  return region;
}

/** Makes the brightest region 2 % darker: under the pixel step, visible to the tone limit. */
function dim(picture) {
  const { width, height, data } = picture;
  const w = Math.min(DIM_SIZE, width);
  const h = Math.min(DIM_SIZE, height);
  // Half-region steps, plus the position flush with the far edge.
  const positions = (limit, size) => {
    const list = [limit];
    for (let at = 0; at < limit; at += Math.max(1, size >> 1)) list.push(at);
    return list;
  };
  let best = null;
  for (const y of positions(height - h, h)) {
    for (const x of positions(width - w, w)) {
      let total = 0;
      for (let row = y; row < y + h; row++) {
        for (let i = (row * width + x) * 4; i < (row * width + x + w) * 4; i += 4) total += data[i] + data[i + 1] + data[i + 2];
      }
      const mean = total / (w * h * 3);
      if (!best || mean > best.mean) best = { x, y, w, h, mean };
    }
  }
  if (best.mean < DIM_MIN_MEAN) {
    throw new Error(`dim cannot be seen on this picture: its brightest region has a mean of ${best.mean.toFixed(1)}, `
      + `below ${DIM_MIN_MEAN}; use --kind patch or shift`);
  }
  for (let row = best.y; row < best.y + h; row++) {
    for (let i = (row * width + best.x) * 4; i < (row * width + best.x + w) * 4; i += 4) {
      // Rounded down, so that every level from 51 up loses at least 2 % (and at least 2 levels).
      for (let c = 0; c < 3; c++) data[i + c] = Math.floor((data[i + c] * 98) / 100);
    }
  }
  return best;
}

const MUTATIONS = { patch, shift, dim };

function mutate(files, values) {
  if (files.length !== 1) throw new Error('mutate needs one input picture');
  if (values.out === undefined) throw new Error('mutate needs --out <out.png>');
  const kind = values.kind ?? 'patch';
  if (!Object.hasOwn(MUTATIONS, kind)) throw new Error('--kind is patch, shift or dim');
  const original = readPng(files[0]);
  const picture = { ...original, data: original.data.slice() };
  const { mean, ...region } = MUTATIONS[kind](picture);
  const { result } = compare(original, picture, { step: DEFAULT_STEP, alpha: false, windowSize: 6, block: 16 });
  writeFileSync(values.out, encode(picture));
  const dimmed = mean === undefined ? ''
    : `, region mean ${mean.toFixed(1)}, expected tone shift ${result.tone.max.toFixed(2)} levels`;
  say(`${kind}: changed the ${region.w}x${region.h} region at ${region.x},${region.y}: `
    + `max delta ${result.maxDelta}, ${result.diffPixels} pixels over step ${DEFAULT_STEP}${dimmed}`);
  return {
    code: 0,
    json: {
      command: 'mutate', kind, ...region, maxDelta: result.maxDelta, diffPixels: result.diffPixels,
      toneMax: result.tone.max, out: values.out,
    },
  };
}

function main() {
  const { values, tokens } = parseArgs({ options: OPTIONS, allowPositionals: true, tokens: true });
  if (values.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  // "--a2 x y z" gives every following directory to --a2, until the next flag.
  const positionals = [];
  const more = [];
  let open = false;
  for (const token of tokens) {
    if (token.kind === 'option') open = token.name === 'a2';
    else if (token.kind === 'positional') (open ? more : positionals).push(token.value);
    else open = false;
  }
  if (more.length) values.a2 = [...values.a2, ...more];

  const [command, ...files] = positionals;
  if (!Object.hasOwn(COMMAND_FLAGS, command ?? '')) throw new Error('first argument: diff, check or mutate (see --help)');
  const stray = Object.keys(values).find((flag) => !COMMAND_FLAGS[command].includes(flag));
  if (stray) throw new Error(`--${stray} does not apply to ${command}`);

  const { code, json } = { diff, check, mutate }[command](files, values);
  const text = `${JSON.stringify(json, null, 2)}\n`;
  // For mutate, --out names the picture; its JSON always goes to stdout.
  if (values.out !== undefined && command !== 'mutate') writeFileSync(values.out, text);
  else process.stdout.write(text);
  return code;
}

try {
  process.exitCode = main();
} catch (error) {
  say(`error: ${error.message}`);
  process.exitCode = 2;
}
