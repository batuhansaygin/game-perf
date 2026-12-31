// End-to-end tests with a real browser. They run on SwiftShader so that a machine without a GPU gives
// the same result; they assert counts, not timings. All of them are in this one file, so one browser
// runs at a time.
//
//   GAMEPERF_REQUIRE_BROWSER=1  fail instead of skipping when no browser is found
//   GAMEPERF_HEADED=1           also run the test that opens a real window
//   GAMEPERF_REAL_GPU=1         also run the test on the machine's own GPU
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before, describe } from 'node:test';
import { fileURLToPath } from 'node:url';
import { session } from '../skills/game-perf/scripts/lib/cdp.mjs';
import { findChrome, launch } from '../skills/game-perf/scripts/lib/chrome.mjs';
import { decode } from '../skills/game-perf/scripts/lib/png.mjs';
import { startServer } from './helpers/server.mjs';

const script = (name) => fileURLToPath(new URL(`../skills/game-perf/scripts/${name}`, import.meta.url));
const SOFTWARE = ['--gpu', 'swiftshader', '--allow-software'];
const found = findChrome();
const skip = found ? false : 'no Chromium browser found (set CHROME_PATH)';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (process.env.GAMEPERF_REQUIRE_BROWSER === '1') {
  test('a browser is installed', () => assert.ok(found, 'GAMEPERF_REQUIRE_BROWSER=1 and no browser found'));
}

/** Runs a script and returns its exit code and output. Asynchronous: the test server is in this process. */
function node(args, options = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, args, { timeout: 180000, maxBuffer: 32 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

describe('probe in a browser', { skip }, () => {
  let server;
  let dir;
  before(async () => {
    server = await startServer();
    dir = await mkdtemp(path.join(os.tmpdir(), 'gptest-'));
  });
  after(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });

  const page = (name) => `${server.url}/${name}`;

  async function probe(args, { gpu = SOFTWARE, reference = false, expect = 0 } = {}) {
    const flags = [...gpu, ...(reference ? [] : ['--no-reference']), '--out-dir', dir];
    const { code, stdout, stderr } = await node([script('probe.mjs'), ...args, ...flags]);
    assert.equal(code, expect, stderr);
    return JSON.parse(stdout);
  }

  async function scenario(name, steps) {
    const file = path.join(dir, `${name.split('.')[0]}.mjs`);
    await writeFile(file, `export default ${JSON.stringify({ url: page(name), steps })};\n`);
    return probe(['--scenario', file]);
  }

  test('draw calls and triangles are exact', async () => {
    const run = await probe(['--url', page('draws.html?n=200'), '--warmup', '0.5', '--duration', '2', '--raw'], { reference: true });
    const [phase] = run.phases;
    assert.deepEqual(phase.gl.perFrame.drawCalls, { p50: 200, max: 200 });
    assert.deepEqual(phase.gl.perFrame.triangles, { p50: 400, max: 400 });
    assert.deepEqual(phase.gl.perFrame.instances, { p50: 0, max: 0 });
    assert.equal(phase.name, 'main');
    assert.ok(phase.frames.count > 3);
    assert.equal(phase.frames.intervals.length, phase.frames.count);
    assert.ok(phase.frames.scriptMs.p50 >= 0 && phase.frames.scriptMs.p95 >= phase.frames.scriptMs.p50);
    assert.equal(phase.gl.contexts.webgl[0].type, 'webgl2');
    assert.equal(run.validity.timing, 'counts-only');
    assert.equal(run.env.software, true);
    assert.equal(run.env.webgl2, true);
    assert.deepEqual(run.env.size, { width: 1280, height: 720 });
    assert.ok(run.env.reference.beforeMs.fillMs > 0 && run.env.reference.afterMs.drawMs > 0);
    assert.deepEqual(run.errors, []);

    const file = path.join(dir, 'run.json');
    await writeFile(file, JSON.stringify(run));
    const stats = await node([script('compare.mjs'), 'stats', file]);
    assert.equal(stats.code, 0, stats.stderr);
  });

  test('--gl full and --gl off', async () => {
    const full = await probe(['--url', page('draws.html?n=50'), '--warmup', '0', '--duration', '1', '--gl', 'full']);
    assert.deepEqual(full.phases[0].gl.perFrame.uniformUploads, { p50: 50, max: 50 });
    assert.deepEqual(full.phases[0].gl.perFrame.programSwitches, { p50: 50, max: 50 });
    const off = await probe(['--url', page('draws.html?n=50'), '--warmup', '0', '--duration', '1', '--gl', 'off']);
    assert.equal(off.phases[0].gl.perFrame, undefined);
    assert.ok(off.phases[0].frames.count > 0);
  });

  test('a scenario records the programs linked while drawing, from before the step runs', async () => {
    const run = await scenario('programs.html?n=12&at=60', [
      { name: 'link', untilMark: 'programs-linked' },
      { name: 'after', run: 'window.went = true', waitFor: 'window.went', recordS: 1 },
      { name: 'still', freeze: 'window.went = 2', shot: 'still' },
    ]);
    assert.deepEqual(run.phases.map((p) => p.name), ['link', 'after']);
    const [link, afterwards] = run.phases;
    assert.equal(link.gl.totals.programsLinked, 12);
    assert.equal(link.gl.totals.linkedDuringDraw, 12);
    assert.equal(afterwards.gl.totals.programsLinked, 0);
    const linked = run.events.programs.filter((p) => p.phase === 'link');
    assert.equal(linked.length, 12);
    assert.ok(linked.every((p) => p.duringDraw));
    assert.ok(run.events.marks.some((m) => m.name === 'programs-linked' && m.phase === 'link'));
    assert.deepEqual(run.shots.map((s) => s.name), ['still']);
  });

  test('a stall is found, timed and attributed to the function that caused it', async () => {
    const run = await scenario('stall.html?ms=300&every=40', [{ name: 'stall', untilMark: 'stalled' }]);
    const { stalls } = run.phases[0];
    assert.ok(stalls.over250.count >= 1, JSON.stringify(stalls));
    assert.ok(stalls.longestMs >= 290 && stalls.longestMs < 1500, String(stalls.longestMs));
    assert.ok(stalls.smoothAfterMs > 0 && stalls.frozenMs >= 200);
    const longest = stalls.list.reduce((a, b) => (b.ms > a.ms ? b : a));
    const scripts = longest.causes.flatMap((c) => c.scripts ?? []);
    assert.ok(scripts.some((s) => s.function === 'stallingLoop' && s.url.includes('stall.html')), JSON.stringify(longest.causes));
  });

  test('uploads are counted in bytes', async () => {
    const run = await scenario('uploads.html', [{ name: 'upload', untilMark: 'uploaded' }]);
    const { totals } = run.phases[0].gl;
    assert.ok(totals.textureUploadBytes >= 4 * 1024 * 1024);
    assert.equal(totals.bufferUploadBytes, 32768 * 4);
  });

  test('a CPU profile puts the busy function on top and is saved next to the JSON', async () => {
    const out = path.join(dir, 'profiled', 'run.json');
    const args = [script('probe.mjs'), '--url', page('cpu.html'), ...SOFTWARE, '--no-reference', '--warmup', '0.5', '--duration', '2', '--cpu-profile', '--out', out];
    const { code, stderr } = await node(args, { cwd: dir });
    assert.equal(code, 0, stderr);
    const run = JSON.parse(await readFile(out, 'utf8'));
    const { profile } = run.phases[0];
    assert.equal(profile.file, 'main.cpuprofile');
    assert.ok(JSON.parse(await readFile(path.join(dir, 'profiled', profile.file), 'utf8')).nodes.length > 0);
    assert.equal(profile.samplingIntervalUs, 200);
    assert.equal(profile.topSelf[0].function, 'burnCycles', JSON.stringify(profile.topSelf.slice(0, 5)));
    assert.match(profile.topSelf[0].url, /cpu\.html$/);
    assert.ok(profile.topSelf[0].msPerFrame > 0 && profile.frames > 0);
    assert.equal(profile.topTotal[0].function, 'burnCycles', JSON.stringify(profile.topTotal.slice(0, 5)));
    assert.ok(profile.topTotal[0].totalMs >= profile.topSelf[0].selfMs);
    assert.ok(profile.byScript.some((s) => s.url.endsWith('cpu.html')));
    assert.match(stderr, /burnCycles/);
    assert.ok(run.validity.warnings.some((w) => w.includes('--cpu-profile slows')));
  });

  test('call sites of uploads are named, with their counts and bytes', async () => {
    const file = path.join(dir, 'stacks.mjs');
    await writeFile(file, `export default ${JSON.stringify({ url: page('uploads.html'), steps: [{ name: 'upload', untilMark: 'uploaded' }] })};\n`);
    const run = await probe(['--scenario', file, '--stacks']);
    const { sites } = run.phases[0].stacks ?? { sites: [] };
    // The upload is at frame 30: it falls in the loading or in the phase, by how fast the machine is.
    const all = [...sites, ...(run.loadStacks?.sites ?? [])];
    for (const [kind, bytes] of [['textureUpload', 1024 * 1024 * 4], ['bufferUpload', 32768 * 4]]) {
      const site = all.filter((s) => s.kind === kind);
      assert.deepEqual([site.length, site[0]?.count, site[0]?.bytes], [1, 1, bytes], JSON.stringify(all));
      assert.match(site[0].stack[0], /loop .*uploads\.html:\d+:\d+/);
    }
    assert.ok(all.every((s) => s.stack.every((line) => !line.includes('game-perf-hooks'))));
  });

  test('--init and --init-file run before the page reads its settings', async () => {
    const file = path.join(dir, 'init.js');
    await writeFile(file, 'window.extraQuads = 2;\n');
    const run = await probe(['--url', page('init.html'), '--warmup', '0', '--duration', '1',
      '--init', 'localStorage.setItem("quads", "5")', '--init-file', file]);
    assert.equal(run.phases[0].gl.perFrame.drawCalls.p50, 7);
    assert.equal(run.env.init, 2);
    assert.deepEqual(run.errors, []);
  });

  test('--mock answers a request the server cannot', async () => {
    const file = path.join(dir, 'remote.json');
    await writeFile(file, '{"quads": 4}');
    const run = await probe(['--url', page('mock.html'), '--warmup', '0', '--duration', '1', '--mock', `remote-config.json?build=${'7'}=${file}`]);
    assert.equal(run.phases[0].gl.perFrame.drawCalls.p50, 4);
    assert.deepEqual(run.env.mocks.map((m) => ({ ...m, file: path.resolve(m.file) })), [{ match: 'remote-config.json?build=7', file, hits: 1 }]);
    assert.deepEqual(run.errors, []);
  });

  test('2D canvases are summed, and those made during the phase counted', async () => {
    const run = await scenario('canvas2d.html', [{ name: 'make', run: 'start()', untilMark: 'made' }]);
    const { canvas2d, webgl } = run.phases[0].gl.contexts;
    assert.equal(webgl.length, 1);
    assert.equal(canvas2d.count, 6);
    assert.equal(canvas2d.pixels, 32 * 32 + 5 * 256 * 256);
    assert.deepEqual(canvas2d.created, { count: 5, pixels: 5 * 256 * 256, bySize: [{ width: 256, height: 256, count: 5 }] });
  });

  const SLICES = ['--warmup', '0', '--duration', '0', '--rounds', '4', '--slice-frames', '10'];

  test('two states are compared in interleaved rounds, and compare.mjs reads them', async () => {
    const run = await probe(['--url', page('switch.html'), ...SLICES, '--ab-off', 'window.cheap = false', '--ab-on', 'window.cheap = true']);
    assert.equal(run.ab.rounds.length, 4);
    for (const round of run.ab.rounds) {
      assert.deepEqual([round.off.drawCalls, round.on.drawCalls], [100, 50]);
      assert.equal(round.off.programsLinked + round.on.programsLinked, 0);
      assert.ok(round.offMs > 0 && round.onMs > 0);
    }
    assert.ok(Number.isFinite(run.ab.medianDiffMs));
    assert.equal(typeof run.ab.capped, 'boolean');
    const file = path.join(dir, 'ab.json');
    await writeFile(file, JSON.stringify(run));
    const compared = await node([script('compare.mjs'), 'ab', '--run', file]);
    assert.ok(compared.code !== 2, compared.stderr);
    assert.match(compared.stderr, /verdict:/);
  });

  test('a part is priced by hiding it', async () => {
    const run = await probe(['--url', page('switch.html'), ...SLICES, '--ablate', 'crowd=window.crowd = false::window.crowd = true']);
    const [part] = run.ablation.parts;
    assert.deepEqual([part.name, part.drawCalls, part.triangles], ['crowd', 40, 80]);
    assert.equal(part.rounds.length, 4);
    assert.ok(Number.isFinite(part.costMs));
  });

  test('a page that stops drawing is said to, and the run stands', async () => {
    const run = await probe(['--url', page('switch.html'), ...SLICES, '--ab-off', '__gameperf.pause()', '--ab-on', '__gameperf.resume()']);
    assert.equal(run.ab, undefined);
    assert.ok(run.validity.warnings.some((w) => w.includes('A/B not done')), JSON.stringify(run.validity.warnings));
  });

  test('--three counts what announced itself', async () => {
    const run = await probe(['--url', page('three.html'), '--warmup', '0', '--duration', '1', '--three']);
    const [level] = run.three.scenes;
    assert.deepEqual([level.name, level.meshes, level.geometries.triangles, level.notInstanced[0].meshes], ['level', 3, 12, 3]);
  });

  test('--trace writes a Chrome trace', async () => {
    const trace = path.join(dir, 'trace', 'run.json');
    const run = await probe(['--url', page('draws.html?n=5'), '--warmup', '0', '--duration', '1', '--trace', trace]);
    assert.equal(path.resolve(run.trace), trace);
    const parsed = JSON.parse(await readFile(trace, 'utf8'));
    assert.ok((parsed.traceEvents ?? parsed).length > 100);
  });

  test('waits.mjs reads a trace that probe.mjs wrote', async () => {
    const trace = path.join(dir, 'waits.json');
    const run = await probe(['--url', page('draws.html?n=200'), '--warmup', '0', '--duration', '2', '--trace', trace]);
    const { code, stdout, stderr } = await node([script('waits.mjs'), trace]);
    assert.equal(code, 0, stderr);
    const result = JSON.parse(stdout);
    // Frames are told apart by the browser's own mark, so the three callbacks around one of the page's are one frame.
    assert.equal(result.frames.splitBy, 'BeginMainThreadFrame');
    assert.ok(result.frames.count >= run.phases[0].frames.count, `${result.frames.count} frames`);
    assert.ok(result.frames.callbacks >= 3 * run.phases[0].frames.count);
    assert.equal(result.frames.withThreadTime, result.frames.count);
    assert.ok(result.frames.offCpuMs.median >= 0 && result.frames.threadMs.median > 0);
    assert.ok(result.gpu.task.threadMs > 0, JSON.stringify(result.gpu.task));
    assert.ok(Object.values(result.gpu.commands).some((c) => c.threadMs > 0), JSON.stringify(Object.keys(result.gpu.threads)));
    assert.equal(result.verdict.length, 2);
  });

  // Slowed 20 times, the loop of the meter takes milliseconds: were it counted into the script time of the
  // page, the p95 of a page that does next to nothing would rise by about one loop.
  test('--meter times its loop and leaves the script time alone', async () => {
    const args = ['--url', page('anim.html'), '--warmup', '0.5', '--duration', '6', '--cpu-throttle', '20'];
    const without = await probe(args);
    const metered = await probe([...args, '--meter']);
    assert.equal(without.phases[0].frames.meterUs, undefined);
    const { meterUs: meter, scriptMs, count } = metered.phases[0].frames;
    assert.ok(meter.count >= 5 && meter.count <= Math.ceil(count / 4) + 2, `${meter.count} loops in ${count} frames`);
    assert.ok(meter.p05 > 100 && meter.p05 <= meter.p50 && meter.p50 <= meter.p95 && meter.p50 < 1e6, JSON.stringify(meter));
    assert.ok(meter.max >= meter.p50 && (meter.spread === null || meter.spread >= 1), JSON.stringify(meter));
    assert.ok(meter.timerStepUs > 0 && meter.iterations > 0, JSON.stringify(meter));
    const leak = scriptMs.p95 - without.phases[0].frames.scriptMs.p95;
    assert.ok(leak < meter.p50 / 2000, `script p95 ${without.phases[0].frames.scriptMs.p95} -> ${scriptMs.p95} ms with a ${meter.p50} us loop`);
  });

  test('--cold salts both shader languages and the picture is the same', async () => {
    const args = ['--url', page('glsl.html'), '--warmup', '0', '--duration', '0', '--shot-canvas'];
    const plain = await probe([...args, '--shot', 'plain']);
    const cold = await probe([...args, '--shot', 'salted', '--cold', '--salt-seed', '77']);
    assert.deepEqual(plain.errors, []);
    assert.deepEqual(cold.errors, []);
    assert.equal(cold.env.cold.salted, cold.env.cold.sources);
    assert.equal(cold.env.cold.salted, 4);
    assert.deepEqual(await readFile(cold.shots[0].file), await readFile(plain.shots[0].file));
  });

  test('with a virtual clock two runs draw the same frame', async () => {
    const args = ['--url', page('clock.html'), '--warmup', '0', '--duration', '0', '--virtual-clock', '60', '--freeze', '__gameperf.holdAt(90)'];
    const first = await probe([...args, '--shot', 'first']);
    await wait(700);
    const second = await probe([...args, '--shot', 'second']);
    assert.equal(first.env.virtualClockFps, 60);
    assert.deepEqual(await readFile(first.shots[0].file), await readFile(second.shots[0].file));
  });

  test('rendering on demand is idle time, not stalls', async () => {
    const run = await probe(['--url', page('idle.html'), '--warmup', '0', '--duration', '3']);
    const [phase] = run.phases;
    assert.equal(phase.stalls.over50.count, 0);
    assert.ok(phase.frames.idle.count >= 2, JSON.stringify(phase.frames.idle));
    assert.ok(phase.frames.idle.totalMs >= 900);
  });

  test('screenshots of the page and of the canvas', async () => {
    const args = ['--url', page('anim.html'), '--warmup', '0', '--duration', '0', '--size', '400x300', '--dpr', '2'];
    const whole = await probe([...args, '--shot', 'whole', '--freeze', 'window.paused = true']);
    assert.deepEqual(whole.phases, []);
    assert.deepEqual([whole.shots[0].width, whole.shots[0].height], [800, 600]);
    const png = await readFile(whole.shots[0].file);
    assert.equal(png.subarray(1, 4).toString(), 'PNG');

    const canvas = await probe([...args, '--shot', 'canvas', '--shot-canvas']);
    assert.deepEqual([canvas.shots[0].width, canvas.shots[0].height], [200, 150]);
    assert.equal(canvas.shots[0].via, 'canvas');
    assert.ok(!canvas.validity.warnings.some((w) => w.includes('took the canvas area')));

    // With no more frames from the page, the canvas area of the page is taken instead.
    const frozen = await probe([...args, '--shot', 'frozen', '--shot-canvas', '--freeze', '__gameperf.pause()']);
    assert.deepEqual([frozen.shots[0].width, frozen.shots[0].height], [400, 300]);
    assert.equal(frozen.shots[0].via, 'page');
    assert.ok(frozen.validity.warnings.some((w) => w.includes('no frame of the page drew it')));
  });

  const isBlank = async (file) => {
    const { data } = decode(await readFile(file));
    return data.every((value, i) => value === data[i % 4]);
  };

  test('a canvas is read only after the page drew on it', async () => {
    const args = ['--url', page('skip.html?every=2'), '--warmup', '0', '--duration', '0', '--shot-canvas'];
    const drawing = await probe([...args, '--shot', 'drawn']);
    assert.equal(drawing.shots[0].via, 'canvas');
    assert.equal(await isBlank(drawing.shots[0].file), false);
    // The loop goes on, but draws nothing any more.
    const still = await probe([...args, '--shot', 'still', '--freeze', 'window.still = true']);
    assert.equal(still.shots[0].via, 'page');
    assert.ok(still.validity.warnings.some((w) => w.includes('drew on the canvas within 3 frames')), still.validity.warnings.join('\n'));
  });

  test('a page that skips renders is told apart from its callbacks', async () => {
    const run = await probe(['--url', page('skip.html?every=3'), '--warmup', '0', '--duration', '1']);
    const [{ frames, gl }] = run.phases;
    assert.ok(Math.abs(frames.drawing.share - 1 / 3) < 0.05, String(frames.drawing.share));
    assert.ok(Math.abs(frames.drawing.fps - frames.fps * frames.drawing.share) < 1e-6);
    assert.equal(gl.perFrame.over, 'drawing');
    assert.deepEqual(gl.perFrame.drawCalls, { p50: 1, max: 1 });
    assert.ok(run.validity.warnings.some((w) => w.includes('the page skips renders')));
  });

  const blockFor = (ms, after) => `setTimeout(() => { const end = performance.now() + ${ms}; while (performance.now() < end); }, ${after})`;

  test('a freeze still running when the phase ends is counted', async () => {
    const run = await probe(['--url', page('anim.html'), '--warmup', '0', '--duration', '1.5', '--before', blockFor(4000, 500), '--end-wait', '1']);
    const [phase] = run.phases;
    assert.ok(phase.stalls.longestMs >= 3900, JSON.stringify(phase.stalls));
    // At least the block: a loaded machine can add stalls of its own.
    assert.ok(phase.stalls.over250.count >= 1);
    assert.equal(phase.frames.openAtEnd, undefined, 'the frame came, after the block');
  });

  test('a frame that never comes is a stall of at least the time waited', async () => {
    const run = await probe(['--url', page('anim.html'), '--warmup', '0', '--duration', '1.5',
      '--before', 'setTimeout(() => __gameperf.pause(), 500)', '--end-wait', '1']);
    const [phase] = run.phases;
    assert.ok(phase.frames.openAtEnd.ms >= 1500, JSON.stringify(phase.frames.openAtEnd));
    assert.equal(phase.stalls.longestMs, phase.frames.openAtEnd.ms);
    assert.ok(phase.stalls.frozenMs >= 1400);
    assert.ok(run.validity.warnings.some((w) => w.includes('frames.openAtEnd')));
  });

  test('a paced loop is said to under-report stalls', async () => {
    const run = await probe(['--url', page('idle.html'), '--warmup', '0', '--duration', '2']);
    assert.ok(run.phases[0].frames.idleShare > 0.1);
    assert.ok(run.validity.warnings.some((w) => w.includes('counted as idle')));
  });

  test('the output holds no path of this machine and no user name', async () => {
    const out = path.join(dir, 'clean', 'run.json');
    const mock = path.join(dir, 'clean.json');
    await writeFile(mock, '{"quads": 4}');
    const args = [script('probe.mjs'), '--url', page('mock.html'), ...SOFTWARE, '--warmup', '0', '--duration', '1', '--out', out,
      '--shot', 'whole', '--out-dir', path.join(dir, 'clean'), '--cpu-profile', '--stacks', '--trace', path.join(dir, 'clean', 'trace.json'), '--mock', `remote-config.json=${mock}`];
    const { code, stderr } = await node(args);
    assert.equal(code, 0, stderr);
    const text = await readFile(out, 'utf8');
    for (const secret of [os.homedir(), os.userInfo().username, dir]) assert.ok(!text.includes(secret), secret);
    const run = JSON.parse(text);
    assert.equal(run.trace, 'trace.json');
    assert.equal(run.shots[0].file, 'whole.png');
    assert.equal(run.env.mocks[0].file, path.join('..', 'clean.json'));
    const env = await node([script('env.mjs')]);
    for (const secret of [os.homedir(), os.userInfo().username]) assert.ok(!env.stdout.includes(secret), secret);
    assert.deepEqual(Object.keys(JSON.parse(env.stdout).browser), ['version']);
  });

  test('console errors and exceptions of a page without WebGL', async () => {
    const run = await probe(['--url', page('nogl.html'), '--warmup', '0', '--duration', '1']);
    assert.deepEqual(run.errors.map((e) => e.type).sort(), ['console', 'exception']);
    assert.ok(run.phases[0].frames.count > 0);
    assert.equal(run.phases[0].gl.perFrame.drawCalls.max, 0);
    assert.ok(!run.validity.warnings.some((w) => w.includes('context')));
  });

  test('a page that gets no WebGL context is named, not passed over in silence', async () => {
    const run = await probe(['--url', page('draws.html'), '--warmup', '0', '--duration', '1', '--flag=--disable-3d-apis']);
    const warnings = run.validity.warnings.join('\n');
    assert.match(warnings, /asked for a webgl2 context and got none/);
    assert.match(warnings, /no frames recorded/);
    assert.ok(run.errors.length > 0);
  });

  test('timings on a software renderer are refused', async () => {
    const run = await probe(['--url', page('draws.html'), '--duration', '1'], { gpu: ['--gpu', 'swiftshader'], expect: 3 });
    assert.equal(run.validity.timing, 'counts-only');
    assert.deepEqual(run.phases, []);
  });

  /** A running browser with one tab of the "user" on the page given. */
  async function withUserTab(name, body) {
    const browser = await launch({ gpu: 'swiftshader' });
    try {
      const { targetInfos } = await browser.cdp.send('Target.getTargets');
      const target = targetInfos.find((t) => t.type === 'page');
      const tab = session(browser.cdp, await browser.cdp.attachToTarget(target.targetId));
      await tab.send('Page.enable');
      await tab.send('Page.navigate', { url: page(name) });
      await wait(1000);
      const tabs = async () => (await browser.cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page').map((t) => t.url);
      // Whether the page still draws: its frame callbacks run.
      const draws = () => tab.evaluate('new Promise((r) => { requestAnimationFrame(() => r(true)); setTimeout(() => r(false), 2000); })');
      // The browser is running already, so the flags that set one up are refused: only this one applies.
      await body({ browser, tab, tabs, draws, attach: ['--attach', `http://127.0.0.1:${browser.port}`, '--allow-software'] });
    } finally {
      await browser.close();
    }
  }

  test('an attached browser is used and left running', async () => {
    await withUserTab('anim.html', async ({ browser, tab, attach }) => {
      const common = [...attach, '--target', 'anim', '--warmup', '0', '--duration', '1'];

      const reloaded = await probe(common, { gpu: [] });
      assert.equal(reloaded.env.attached, true);
      assert.deepEqual(reloaded.attach, { newTab: false, reloaded: false });
      assert.equal(reloaded.phases[0].gl.perFrame.drawCalls.p50, 1);

      // The hooks of that run are still in the page.
      const again = await probe([...common, '--no-reload'], { gpu: [] });
      assert.ok(again.validity.warnings.some((w) => w.includes('already had the hooks')));

      await tab.send('Page.reload');
      await wait(1000);
      const kept = await probe([...common, '--no-reload'], { gpu: [] });
      assert.equal(kept.phases[0].gl.perFrame.drawCalls.p50, 1);
      assert.ok(!kept.validity.warnings.some((w) => w.includes('already had the hooks')));
      assert.ok(kept.validity.warnings.some((w) => w.includes('--no-reload')));
      assert.ok((await browser.cdp.send('Browser.getVersion')).product);

      // The capture that hooks.js hands out is readable by compare.mjs.
      const file = path.join(dir, 'capture.json');
      await writeFile(file, JSON.stringify(await tab.evaluate('__gameperf.snapshot()')));
      const stats = await node([script('compare.mjs'), 'stats', file]);
      assert.equal(stats.code, 0, stats.stderr);
    });
  });

  test('--attach --url opens its own tab and leaves the others', async () => {
    await withUserTab('anim.html', async ({ tabs, attach }) => {
      const before = await tabs();
      const run = await probe([...attach, '--url', page('draws.html?n=7'), '--warmup', '0', '--duration', '1'], { gpu: [] });
      assert.equal(run.phases[0].gl.perFrame.drawCalls.p50, 7);
      assert.equal(run.attach.newTab, true);
      assert.deepEqual(await tabs(), before);
    });
  });

  test('on an attached browser the refresh rate is not guessed', async () => {
    await withUserTab('switch.html', async ({ attach }) => {
      const args = [...attach, '--target', 'switch', ...SLICES, '--ab-off', 'window.cheap = false', '--ab-on', 'window.cheap = true'];
      const unknown = await probe(args, { gpu: [] });
      assert.equal(unknown.ab.capped, null);
      assert.equal(unknown.env.gpu, null);
      assert.ok(unknown.validity.warnings.some((w) => w.includes('refresh rate of its display is not known')));
      const told = await probe([...args, '--refresh-hz', '60'], { gpu: [] });
      assert.equal(typeof told.ab.capped, 'boolean');
      assert.equal(told.env.refreshHz, 60);
      assert.ok(!told.validity.warnings.some((w) => w.includes('not known')));
    });
  });

  test('a held page is running again afterwards, and a changed one reloaded', async () => {
    await withUserTab('anim.html', async ({ tab, draws, attach }) => {
      const common = [...attach, '--target', 'anim', '--warmup', '0', '--duration', '0'];
      // An error after the page was held.
      const failed = await node([script('probe.mjs'), ...common, '--no-reference', '--before', '__gameperf.pause(); throw new Error("boom")']);
      assert.equal(failed.code, 2, failed.stderr);
      assert.equal(await draws(), true);

      const held = await probe([...common, '--attach-may-reload', '--freeze', '__gameperf.holdAt(5)', '--shot', 'held'], { gpu: [] });
      assert.equal(held.attach.reloaded, true);
      await wait(1000);
      assert.equal(await tab.evaluate('!!window.__gameperf'), false);
      assert.equal(await draws(), true);
    });
  });

  // Signals can be sent to a child process only on POSIX systems.
  test('Ctrl+C leaves an attached page running', { skip: process.platform === 'win32' }, async () => {
    await withUserTab('anim.html', async ({ tab, draws, attach }) => {
      const args = [script('probe.mjs'), ...attach, '--target', 'anim', '--no-reference', '--warmup', '0', '--duration', '60', '--before', '__gameperf.pause()'];
      const child = spawn(process.execPath, args, { stdio: 'ignore' });
      const exit = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
      for (let i = 0; i < 100 && (await draws()); i++) await wait(100);
      assert.equal(await draws(), false, 'the page is held');
      child.kill('SIGINT');
      assert.equal(await exit, 130);
      assert.equal(await draws(), true);
      assert.ok(await tab.evaluate('location.pathname.endsWith("anim.html")'));
    });
  });

  test('env.mjs reports the browser and a verdict', async () => {
    const { code, stdout, stderr } = await node([script('env.mjs')]);
    assert.equal(code, 0, stderr);
    const report = JSON.parse(stdout);
    assert.match(report.browser.version, /\//);
    assert.ok(['ok', 'interleaved-only', 'counts-only'].includes(report.verdict.timing));
    assert.equal(typeof report.gpu.software, 'boolean');
    if (report.gpu.webgl2) assert.ok(report.reference.fillMs > 0 && report.reference.drawMs > 0);
  });

  // Signals can be sent to a child process only on POSIX systems.
  for (const [signal, expected] of [['SIGINT', 130], ['SIGHUP', 129]]) test(`${signal} closes the browser and removes the profile`, { skip: process.platform === 'win32' }, async () => {
    const own = path.join(dir, signal);
    await mkdir(own);
    const args = [script('probe.mjs'), '--url', page('anim.html'), ...SOFTWARE, '--no-reference', '--duration', '60'];
    const child = spawn(process.execPath, args, { env: { ...process.env, TMPDIR: own }, stdio: 'ignore' });
    const exit = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
    const profiles = async () => (await readdir(own)).filter((name) => name.startsWith('game-perf-'));
    for (let i = 0; i < 200 && (await profiles()).length === 0; i++) await wait(100);
    assert.equal((await profiles()).length, 1);
    await wait(2000);
    child.kill(signal);
    assert.equal(await exit, expected);
    assert.deepEqual(await profiles(), []);
    const running = await new Promise((resolve) => {
      execFile('ps', ['-A', '-o', 'command='], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => resolve(stdout));
    });
    assert.ok(!running.includes(path.join(own, 'game-perf-')), 'no browser process of that profile is left');
  });

  const headedSkip = process.env.GAMEPERF_HEADED !== '1' && 'set GAMEPERF_HEADED=1';
  test('a real window has the requested inner size', { skip: headedSkip }, async () => {
    const run = await probe(['--url', page('draws.html?n=10'), '--headed', '--size', '800x600', '--warmup', '0', '--duration', '1']);
    assert.equal(run.env.headed, true);
    assert.deepEqual(run.env.size, { width: 800, height: 600 });
    assert.equal(run.phases[0].gl.perFrame.drawCalls.p50, 10);
  });

  const gpuSkip = process.env.GAMEPERF_REAL_GPU !== '1' && 'set GAMEPERF_REAL_GPU=1';

  // Timings, so only on request: the same shader, first new, then from the cache, then salted.
  test('--cold is not served from the shader cache', { skip: gpuSkip }, async () => {
    const file = path.join(dir, 'heavy.mjs');
    const url = page(`heavy.html?nonce=${Math.floor(Math.random() * 1e6)}`);
    await writeFile(file, `export default ${JSON.stringify({ url, steps: [{ name: 'link', run: 'compile()', untilMark: 'linked' }] })};\n`);
    const linkMs = async (...extra) => (await probe(['--scenario', file, ...extra], { gpu: [] })).phases[0].gl.totals.blockingQueryMs;
    const first = await linkMs();
    const cached = await linkMs();
    const cold = await linkMs('--cold');
    const figures = `first ${first}, cached ${cached}, cold ${cold} ms`;
    assert.ok(cached < first / 2, `no cache to defeat here: ${figures}`);
    assert.ok(cold > cached * 3 && cold > first / 2, figures);
  });
  test('a run that slows the page is counts-only', { skip: gpuSkip }, async () => {
    for (const extra of [['--cpu-profile'], ['--stacks'], ['--gl', 'full'], ['--trace', path.join(dir, 'gpu-trace.json')], ['--virtual-clock', '60']]) {
      const run = await probe(['--url', page('draws.html?n=10'), '--warmup', '0', '--duration', '1', ...extra], { gpu: [] });
      assert.equal(run.validity.timing, 'counts-only', extra[0]);
      assert.ok(run.validity.warnings.some((w) => w.startsWith(extra[0])), extra[0]);
    }
  });
  test('the real GPU is used by default', { skip: gpuSkip }, async () => {
    const run = await probe(['--url', page('draws.html?n=10'), '--warmup', '0', '--duration', '1'], { gpu: [] });
    assert.equal(run.env.software, false);
    assert.ok(!run.validity.warnings.some((w) => w.includes('software')));
  });
});

describe('command line', () => {
  const run = (name, ...args) => node([script(name), ...args]);

  test('--help', async () => {
    for (const name of ['probe.mjs', 'env.mjs']) {
      const { code, stdout } = await run(name, '--help');
      assert.equal(code, 0);
      assert.match(stdout, /Usage/);
    }
  });

  test('usage errors exit 2', async () => {
    for (const args of [[], ['--nope'], ['--url', 'x', '--size', '10'], ['--url', 'x', '--gpu', 'no'], ['--url', 'x', '--no-reload'],
      ['--url', 'x', '--profile-interval', '100'], ['--url', 'x', '--stacks', '--gl', 'off'], ['--url', 'x', '--mock', 'nothing'],
      ['--url', 'x', '--mock', 'a=/no/such/file'], ['--url', 'x', '--init-file', '/no/such/file'],
      ['--url', 'x', '--ab-off', '1'], ['--url', 'x', '--rounds', '4'], ['--url', 'x', '--ablate', 'a=b'], ['--url', 'x', '--salt-seed', '3'],
      ['--url', 'x', '--cold', '--gl', 'off']]) {
      assert.equal((await run('probe.mjs', ...args)).code, 2, args.join(' '));
    }
    assert.equal((await run('env.mjs', '--nope')).code, 2);
  });

  test('with --attach, flags that cannot be applied or cannot be undone are refused', async () => {
    const attach = ['--attach', 'http://127.0.0.1:1'];
    const refused = [['--uncapped'], ['--gpu', 'metal'], ['--size', '800x600'], ['--dpr', '2'], ['--fullscreen'], ['--chrome', 'x'],
      ['--flag', '--no-sandbox'], ['--profile', 'x'], ['--headed'], ['--keep-automation-flag'], ['--cold'], ['--salt-seed', '3'],
      ['--virtual-clock', '60'], ['--init', '1'], ['--init-file', 'x'], ['--freeze', '1']];
    for (const args of refused) {
      const { code, stderr } = await run('probe.mjs', ...attach, ...args);
      assert.equal(code, 2, args.join(' '));
      assert.ok(stderr.includes(args[0]) && stderr.includes('--attach'), `${args[0]}: ${stderr}`);
    }
    assert.equal((await run('probe.mjs', '--url', 'x', '--attach-may-reload')).code, 2);
    // Allowed, so the run gets as far as the browser that is not there.
    const allowed = await run('probe.mjs', ...attach, '--virtual-clock', '60', '--attach-may-reload');
    assert.match(allowed.stderr, /cannot reach a DevTools endpoint/);
  });

  test('env.mjs without a browser', async () => {
    const { code, stdout } = await run('env.mjs', '--no-browser');
    assert.equal(code, 0);
    const report = JSON.parse(stdout);
    assert.equal(report.browser, undefined);
    assert.ok(report.cpu.cores > 0 && report.verdict.reasons.some((r) => r.includes('no browser')));
    assert.notEqual(report.verdict.timing, 'ok');
  });
});
