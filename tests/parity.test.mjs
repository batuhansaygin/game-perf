import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decode, encode } from '../skills/game-perf/scripts/lib/png.mjs';

const script = fileURLToPath(new URL('../skills/game-perf/scripts/parity.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'parity-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { code: result.status, json: result.stdout.startsWith('{') ? JSON.parse(result.stdout) : null, err: result.stderr, out: result.stdout };
}

/** A picture with blocks of different colours, so that it has edges. */
function picture(width = 320, height = 200) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const block = ((x >> 3) + (y >> 3)) % 2;
      data.set([block ? 200 : 60, (x * 255) / width, 120, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function change(base, x, y, w, h, amount) {
  const copy = { ...base, data: base.data.slice() };
  for (let row = y; row < y + h; row++) {
    for (let i = (row * base.width + x) * 4; i < (row * base.width + x + w) * 4; i += 4) {
      for (let c = 0; c < 3; c++) copy.data[i + c] += copy.data[i + c] + amount > 255 ? -amount : amount;
    }
  }
  return copy;
}

function save(name, content) {
  const path = join(root, name);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, encode(content));
  return path;
}

test('identical pictures', () => {
  const a = save('same/a.png', picture());
  const r = run('diff', a, a);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.diffPixels, 0);
  assert.equal(r.json.maxDelta, 0);
  assert.equal(r.json.bbox, null);
  assert.equal(r.json.window.max, 0);
  save('same-set/a/s.png', picture());
  const dir = join(root, 'same-set/a');
  const checked = run('check', '--a', dir, '--a2', dir, '--b', dir);
  assert.equal(checked.code, 0, checked.err);
  assert.equal(checked.json.scenes[0].verdict, 'identical');
});

test('one level on every channel is not a difference at the default step', () => {
  const base = picture();
  const a = save('level/a.png', base);
  const b = save('level/b.png', change(base, 0, 0, base.width, base.height, 1));
  const r = run('diff', a, b);
  assert.equal(r.json.diffPixels, 0);
  assert.equal(r.json.maxDelta, 3);
  assert.equal(r.json.meanDelta, 3);
  assert.equal(run('diff', a, b, '--step', '2').json.diffPixels, base.width * base.height);
});

test('a 6x6 patch on a large picture is caught by the window figure', () => {
  const base = picture(1920, 1080);
  const a = save('large/a/s.png', base);
  const b = save('large/b/s.png', change(base, 900, 500, 6, 6, 40));
  const r = run('diff', a, b);
  assert.equal(r.json.diffPixels, 36);
  assert.ok(r.json.diffPpm < 20);
  assert.deepEqual(r.json.window, { size: 6, max: 36, at: { x: 900, y: 500 } });
  assert.deepEqual(r.json.bbox, { x: 900, y: 500, w: 6, h: 6 });
  // Even with the share of the frame forgiven, the window still fails it.
  const checked = run('check', '--a', join(root, 'large/a'), '--a2', join(root, 'large/a'), '--b', join(root, 'large/b'), '--ppm-slack', '1000');
  assert.equal(checked.code, 1);
  assert.equal(checked.json.scenes[0].verdict, 'changed');
});

test('mask, ignore, alpha and heat map', () => {
  const base = picture();
  const changed = change(base, 10, 20, 8, 8, 40);
  changed.data[3] = 0;
  const a = save('opts/a.png', base);
  const b = save('opts/b.png', changed);
  assert.equal(run('diff', a, b).json.diffPixels, 64);
  assert.equal(run('diff', a, b, '--alpha').json.diffPixels, 65);
  assert.equal(run('diff', a, b, '--ignore', '10,20,8,4', '--ignore', '10,24,4,4').json.diffPixels, 16);
  const mask = { width: base.width, height: base.height, data: new Uint8Array(base.data.length) };
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) mask.data.set([255, 255, 255, 255], (y * base.width + x) * 4);
  assert.equal(run('diff', a, b, '--mask', save('opts/mask.png', mask)).json.diffPixels, 0);
  const heat = join(root, 'opts/heat.png');
  run('diff', a, b, '--heat', heat);
  const map = decode(readFileSync(heat));
  assert.deepEqual([...map.data.subarray((20 * base.width + 10) * 4, (20 * base.width + 10) * 4 + 4)], [255, 0, 255, 255]);
});

test('check catches every kind of mutate', () => {
  const base = picture();
  save('mutants/a/scene.png', base);
  const a = join(root, 'mutants/a');
  for (const kind of ['patch', 'shift', 'dim']) {
    const b = join(root, `mutants/${kind}`);
    mkdirSync(b, { recursive: true });
    const made = run('mutate', join(a, 'scene.png'), '--out', join(b, 'scene.png'), '--kind', kind);
    assert.equal(made.code, 0, made.err);
    assert.equal(made.json.kind, kind);
    assert.match(made.err, new RegExp(`${kind}: changed the \\d+x\\d+ region at \\d+,\\d+`));
    const checked = run('check', '--a', a, '--a2', a, '--b', b);
    assert.equal(checked.code, 1, `${kind}: ${checked.err}`);
    assert.equal(checked.json.scenes[0].verdict, 'changed', kind);
  }
});

test('mutate on flat pictures: patch and dim work on white, shift cannot', () => {
  const white = { width: 200, height: 200, data: new Uint8Array(200 * 200 * 4).fill(255) };
  const input = save('flat/white.png', white);
  const out = join(root, 'flat/out.png');
  const patched = run('mutate', input, '--out', out);
  assert.equal(patched.json.diffPixels, 36);
  assert.equal(patched.json.maxDelta, 120);
  const dimmed = run('mutate', input, '--out', out, '--kind', 'dim');
  assert.equal(dimmed.json.maxDelta, 18);
  assert.equal(dimmed.json.diffPixels, 0);
  assert.equal(dimmed.json.toneMax, 6);
  assert.match(dimmed.err, /region mean 255\.0, expected tone shift 6\.00 levels/);
  const shifted = run('mutate', input, '--out', out, '--kind', 'shift');
  assert.equal(shifted.code, 2);
  assert.match(shifted.err, /no visible edge/);
});

/** One grey level everywhere. */
const flat = (level, width = 320, height = 200) => ({
  width,
  height,
  data: Uint8Array.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : level)),
});

test('dim refuses a dark picture and darkens the brightest region of another', () => {
  const dark = save('dim/dark.png', flat(40));
  const refused = run('mutate', dark, '--out', join(root, 'dim/no.png'), '--kind', 'dim');
  assert.equal(refused.code, 2);
  assert.match(refused.err, /patch or shift/);
  assert.ok(!existsSync(join(root, 'dim/no.png')));

  // Bright only in the bottom right corner; 70 is where rounding to nearest would lose just 1 level.
  for (const level of [70, 180]) {
    const base = change(flat(20), 192, 72, 128, 128, level - 20);
    const input = save(`dim-${level}/a/s.png`, base);
    mkdirSync(join(root, `dim-${level}/b`), { recursive: true });
    const made = run('mutate', input, '--out', join(root, `dim-${level}/b/s.png`), '--kind', 'dim');
    assert.equal(made.code, 0, made.err);
    assert.deepEqual([made.json.x, made.json.y, made.json.w, made.json.h], [192, 72, 128, 128]);
    const a = join(root, `dim-${level}/a`);
    const checked = run('check', '--a', a, '--a2', a, '--b', join(root, `dim-${level}/b`));
    assert.equal(checked.code, 1, checked.err);
    assert.equal(checked.json.scenes[0].verdict, 'changed');
  }
});

test('a 2 % dim of a bright region is caught by the tone limit alone', () => {
  const base = flat(180);
  save('tone/a/s.png', base);
  save('tone/b/s.png', change(base, 100, 50, 100, 80, -4));
  const a = join(root, 'tone/a');
  const r = run('check', '--allow-blank', '--a', a, '--a2', a, '--b', join(root, 'tone/b'), '--report', join(root, 'tone/report'));
  assert.equal(r.code, 1, r.err);
  const [scene] = r.json.scenes;
  assert.equal(scene.verdict, 'changed');
  assert.equal(scene.change.diffPixels, 0);
  assert.equal(scene.change.window.max, 0);
  assert.equal(scene.change.tone.max, 4);
  assert.equal(scene.noise.tone.max, 0);
  assert.match(readFileSync(join(root, 'tone/report/index.md'), 'utf8'), /\| changed \| 0\.0 \| 0 \| 4\.00 \|/);
  const d = run('diff', '--allow-blank', join(a, 's.png'), join(root, 'tone/b/s.png'));
  assert.deepEqual([d.json.tone.block, d.json.tone.max], [16, 4]);
  assert.equal(run('check', '--allow-blank', '--a', a, '--a2', a, '--b', join(root, 'tone/b'), '--tone-slack', '4').code, 0);
});

/** Every channel of every pixel moved up or down by 2 levels, at random. */
function grain(base, seed) {
  const copy = { ...base, data: base.data.slice() };
  let state = seed;
  for (let i = 0; i < copy.data.length; i++) {
    if (i % 4 === 3) continue;
    state = (state * 48271) % 2147483647;
    copy.data[i] += state & 1024 ? 2 : -2;
  }
  return copy;
}

test('zero-mean noise on every pixel stays within noise', () => {
  const base = flat(180);
  save('grain/a/s.png', base);
  save('grain/a2/s.png', grain(base, 5));
  save('grain/b/s.png', grain(base, 99));
  const d = (name) => join(root, 'grain', name);
  const r = run('check', '--allow-blank', '--a', d('a'), '--a2', d('a2'), '--b', d('b'));
  assert.equal(r.code, 0, r.err);
  const [scene] = r.json.scenes;
  assert.equal(scene.verdict, 'within-noise');
  assert.ok(scene.change.tone.max > 0 && scene.change.tone.max < 1);
});

test('a faint 10 x 10 patch across block borders is still caught', () => {
  const base = flat(180);
  save('border/a/s.png', base);
  save('border/b/s.png', change(base, 7 + 16 * 5, 7 + 16 * 3, 10, 10, -5));
  const a = join(root, 'border/a');
  const r = run('check', '--allow-blank', '--a', a, '--a2', a, '--b', join(root, 'border/b'));
  assert.equal(r.code, 1, r.err);
  assert.equal(r.json.scenes[0].change.diffPixels, 0);
  assert.equal(r.json.scenes[0].change.tone.max, (81 * 5) / 256);
});

test('a tone block mostly under the mask is skipped, and --block must be even', () => {
  const a = save('skip/a.png', flat(180, 16, 16));
  const b = save('skip/b.png', flat(170, 16, 16));
  assert.equal(run('diff', '--allow-blank', a, b, '--ignore', '0,0,16,12').json.tone.max, 10);
  const skipped = run('diff', '--allow-blank', a, b, '--ignore', '0,0,16,13').json.tone;
  assert.deepEqual(skipped, { block: 16, max: 0, at: null });
  assert.equal(run('diff', a, b, '--block', '7').code, 2);
});

/** Random flicker in the 20 x 20 square at the top left. */
function flicker(base, seed) {
  const copy = { ...base, data: base.data.slice() };
  let state = seed;
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      state = (state * 48271) % 2147483647;
      // Every capture differs from the others at every pixel of the square.
      const level = (seed * 60 + (state % 30)) & 0xff;
      copy.data.set([level, level, level, 255], (y * base.width + x) * 4);
    }
  }
  return copy;
}

test('a noise mask lets the same flicker pass and still sees a patch elsewhere', () => {
  const base = picture();
  save('noise/a/s.png', flicker(base, 1));
  save('noise/a2/s.png', flicker(base, 2));
  save('noise/a3/s.png', flicker(base, 3));
  save('noise/same/s.png', flicker(base, 4));
  save('noise/patched/s.png', change(flicker(base, 4), 200, 100, 6, 6, 40));
  const d = (name) => join(root, 'noise', name);

  const quiet = run('check', '--a', d('a'), '--a2', d('a2'), d('a3'), '--b', d('same'), '--report', d('report'));
  assert.equal(quiet.code, 0, quiet.err);
  const [scene] = quiet.json.scenes;
  assert.equal(scene.verdict, 'within-noise');
  assert.ok(scene.noise.diffPixels >= 390);
  // 20 x 20 grown by 2 px on the two sides that are inside the picture.
  assert.ok(Math.abs(scene.maskCoveragePct - (22 * 22 * 100) / (320 * 200)) < 1e-9);
  assert.equal(scene.reason, undefined);
  assert.ok(existsSync(d('report/s.json')) && existsSync(d('report/s.heat.png')));
  assert.match(readFileSync(d('report/index.md'), 'utf8'), /\| s\.png \| within-noise \|/);

  const caught = run('check', '--a', d('a'), '--a2', d('a2'), '--b', d('patched'));
  assert.equal(caught.code, 1);
  assert.equal(caught.json.scenes[0].verdict, 'changed');
  assert.equal(caught.json.scenes[0].change.diffPixels, 36);
});

test('a lively scene is unproven, and still fails on a real change', () => {
  const base = picture(80, 80);
  save('lively/a/s.png', flicker(base, 1));
  save('lively/a2/s.png', flicker(base, 2));
  save('lively/patched/s.png', change(flicker(base, 2), 60, 60, 8, 8, 40));
  const d = (name) => join(root, 'lively', name);
  const r = run('check', '--a', d('a'), '--a2', d('a2'), '--b', d('a2'), '--report', d('report'));
  assert.equal(r.code, 3, r.err);
  assert.equal(r.json.passed, false);
  const [scene] = r.json.scenes;
  assert.equal(scene.verdict, 'unproven');
  assert.ok(scene.maskCoveragePct > 5);
  assert.match(scene.reason, /too lively/);
  assert.match(r.err, /too lively/);
  assert.match(readFileSync(d('report/index.md'), 'utf8'), /\| unproven \|.*too lively/);
  assert.equal(run('check', '--a', d('a'), '--a2', d('a2'), '--b', d('a2'), '--mask-max', '10').code, 0);

  const changed = run('check', '--a', d('a'), '--a2', d('a2'), '--b', d('patched'));
  assert.equal(changed.code, 1, changed.err);
  assert.equal(changed.json.scenes[0].verdict, 'changed');
});

test('missing names and size mismatches', () => {
  const small = save('size/a/s.png', picture(20, 20));
  const big = save('size/b/s.png', picture(30, 20));
  const r = run('diff', small, big);
  assert.equal(r.code, 2);
  assert.match(r.err, /20x20.*30x20/);
  const a = join(root, 'size/a');
  const checked = run('check', '--a', a, '--a2', a, '--b', join(root, 'size/b'));
  assert.equal(checked.code, 1);
  assert.equal(checked.json.scenes[0].verdict, 'error');
  assert.match(checked.json.scenes[0].error, /different sizes/);
  save('size/c/other.png', picture(20, 20));
  const missing = run('check', '--a', a, '--a2', a, '--b', join(root, 'size/c'));
  assert.equal(missing.code, 1);
  assert.match(missing.json.scenes[0].error, /missing/);
  assert.deepEqual(missing.json.unchecked, ['other.png']);
});

test('a picture of one colour is refused unless it is allowed', () => {
  save('blank/a/s.png', flat(0, 40, 40));
  const a = join(root, 'blank/a');
  const checked = run('check', '--a', a, '--a2', a, '--b', a);
  assert.equal(checked.code, 3, checked.err);
  assert.equal(checked.json.scenes[0].verdict, 'blank');
  assert.match(checked.json.scenes[0].error, /blank picture/);
  const diffed = run('diff', join(a, 's.png'), join(a, 's.png'));
  assert.equal(diffed.code, 3);
  assert.match(diffed.err, /blank picture/);
  assert.equal(run('check', '--allow-blank', '--a', a, '--a2', a, '--b', a).code, 0);
});

test('noise in one corner does not loosen the tone limit in another', () => {
  // A grey frame with one dark edge, so that it is not blank.
  const base = change(flat(180), 0, 190, 320, 10, -100);
  save('corner/a/s.png', base);
  // Unchanged build: the top left corner wanders by 2 levels, under the step of the mask.
  save('corner/a2/s.png', change(base, 0, 0, 64, 64, -2));
  // Changed build: the same corner as before, and the bottom right one 2 levels darker.
  save('corner/b/s.png', change(base, 224, 112, 64, 64, -2));
  const d = (name) => join(root, 'corner', name);
  const r = run('check', '--a', d('a'), '--a2', d('a2'), '--b', d('b'));
  assert.equal(r.code, 1, r.err);
  const [scene] = r.json.scenes;
  assert.equal(scene.verdict, 'changed');
  // The picture-wide figures are level: only the block's own noise tells them apart.
  assert.equal(scene.change.tone.max, scene.noise.tone.max);
  assert.equal(scene.toneExcess.max, 2);
  assert.ok(scene.toneExcess.at.x >= 208 && scene.toneExcess.at.y >= 96, JSON.stringify(scene.toneExcess));
  assert.equal(run('check', '--a', d('a'), '--a2', d('a2'), '--b', d('a2')).code, 0);
});

test('a scene that is only in --b or --a2 fails the check', () => {
  save('extra/a/s.png', picture(20, 20));
  save('extra/b/s.png', picture(20, 20));
  save('extra/b/new.png', picture(20, 20));
  const d = (name) => join(root, 'extra', name);
  const inB = run('check', '--a', d('a'), '--a2', d('a'), '--b', d('b'));
  assert.equal(inB.code, 3, inB.err);
  assert.equal(inB.json.passed, false);
  assert.deepEqual(inB.json.unchecked, ['new.png']);
  assert.equal(run('check', '--a', d('a'), '--a2', d('b'), '--b', d('a')).code, 3);
});

test('usage errors, --out and --help', () => {
  assert.equal(run('--help').code, 0);
  assert.match(run('--help').out, /mutate/);
  assert.equal(run().code, 2);
  assert.equal(run('diff', 'one.png').code, 2);
  assert.equal(run('check', '--a', root).code, 2);
  const a = save('use/a.png', picture(20, 20));
  assert.equal(run('diff', a, a, '--ignore', '1,2,3').code, 2);
  assert.equal(run('diff', a, a, '--step', 'x').code, 2);
  assert.equal(run('diff', a, join(root, 'use/none.png')).code, 2);
  assert.equal(run('mutate', a).code, 2);
  const out = join(root, 'use/out.json');
  assert.equal(run('diff', a, a, '--out', out).out, '');
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).diffPixels, 0);
});
