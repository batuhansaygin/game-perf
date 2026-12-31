// The trace analysis on small made-up traces (times in microseconds), without a browser.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeTrace, formatWaits, MissingPiece } from '../skills/game-perf/scripts/lib/waits.mjs';

const SCRIPT = fileURLToPath(new URL('../skills/game-perf/scripts/waits.mjs', import.meta.url));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

const meta = (name, pid, tid, value) => ({ ph: 'M', name, pid, tid, args: { name: value } });
const names = [
  meta('process_name', 1, 0, 'Renderer'), meta('thread_name', 1, 10, 'CrRendererMain'),
  meta('process_name', 2, 0, 'GPU Process'), meta('thread_name', 2, 20, 'CrGpuMain'), meta('thread_name', 2, 21, 'VizCompositorThread'),
];
const x = (pid, tid, name, cat, ts, dur, tdur) => ({ ph: 'X', pid, tid, name, cat, ts, dur, tdur });
const page = (...args) => x(1, 10, ...args);
const gpu = (...args) => x(2, 20, ...args);
const raf = (ts, dur, tdur) => page('FireAnimationFrame', 'devtools.timeline', ts, dur, tdur);

/**
 * Three frames 16 ms apart, each of two callbacks (1 ms of computing, then 8, 9, 10 ms of which 4 ms run).
 * `threadOfSecond` is the thread time of the second callback from its wall time.
 */
function trace(threadOfSecond = () => 4000) {
  const events = [...names];
  for (const k of [0, 1, 2]) {
    const t = 100000 + k * 16000;
    const long = 8000 + k * 1000;
    events.push(
      page('PageAnimator::serviceScriptedAnimations', 'blink', t - 100, 12000, 7000), // holds the callbacks
      raf(t, 1000, 1000),
      page('UpdateLayer', 'cc', t + 100, 500, 500),
      raf(t + 1500, long, threadOfSecond(long)),
      page('FunctionCall', 'devtools.timeline', t + 1600, 7000, 3000),
      page('Finish', 'gpu', t + 2000, 3500, 500),
      page('Paint', 'cc', t + 13000, 2000, 1500),
      gpu('Scheduler::RunTask', 'gpu', t + 9000, 3000, 2500),
      gpu('WebGL', 'gpu', t + 9100, 2000, 1800),
      x(2, 21, 'Display::DrawAndSwap', 'viz', t + 14000, 1000, 400),
    );
  }
  return events;
}

test('callbacks less than 2 ms apart are one frame: wall, thread and time off the processor', () => {
  const { frames, thresholds } = analyzeTrace(trace());
  assert.deepEqual(thresholds, { frameGapMs: 2, offCpuShare: 0.1 });
  assert.equal(frames.count, 3);
  assert.equal(frames.callbacks, 6);
  assert.equal(frames.withThreadTime, 3);
  close(frames.fps, 62.5);
  close(frames.wallMs.median, 10);
  close(frames.wallMs.mean, 10);
  close(frames.wallMs.p95, 10.9);
  close(frames.threadMs.median, 5);
  close(frames.threadMs.p95, 5);
  close(frames.offCpuMs.median, 5);
  close(frames.offCpuMs.mean, 5);
  close(frames.offCpuMs.p95, 5.9);
  close(frames.offCpuShare, 0.5);
});

test('the tables: inside and outside the callbacks, without wrappers', () => {
  const { inside, outside } = analyzeTrace(trace());
  assert.deepEqual(inside.byOffCpu.map((r) => [r.name, r.category]), [['Finish', 'gpu'], ['UpdateLayer', 'cc']]);
  const [finish, layer] = inside.byOffCpu;
  close(finish.wallMs, 3.5);
  close(finish.threadMs, 0.5);
  close(finish.offCpuMs, 3);
  close(finish.callsPerFrame, 1);
  close(finish.longestMs, 3.5);
  close(layer.offCpuMs, 0);
  assert.deepEqual(inside.byWall.map((r) => r.name), ['Finish', 'UpdateLayer']);
  assert.deepEqual(outside.byOffCpu.map((r) => r.name), ['Paint']);
  close(outside.byOffCpu[0].offCpuMs, 0.5);
  assert.equal(analyzeTrace(trace(), { top: 1 }).inside.byOffCpu.length, 1);
});

test('the GPU process: tables by thread time and time off the processor, and the headline numbers', () => {
  const { gpu: found } = analyzeTrace(trace());
  close(found.task.threadMs, 2.5);
  close(found.task.wallMs, 3);
  assert.deepEqual(Object.keys(found.commands), ['WebGL']);
  close(found.commands.WebGL.threadMs, 1.8);
  assert.deepEqual(found.threads.CrGpuMain.byThread.map((r) => r.name), ['Scheduler::RunTask', 'WebGL']);
  assert.deepEqual(found.threads.CrGpuMain.byOffCpu.map((r) => r.name), ['Scheduler::RunTask', 'WebGL']);
  close(found.threads.VizCompositorThread.byOffCpu[0].offCpuMs, 0.6);
});

const offFor = (ms, share) => `The main thread was off the processor for ${ms} ms of every frame (${share} % of the callbacks' wall time): `
  + 'it waited inside a call, or the machine pushed it aside. If a few named slices above hold that time, it is a wait in those calls; '
  + 'if it is spread over every slice in proportion, it is the machine: check with probe.mjs --meter and repeat on a calm machine.';

test('a main thread off the processor and a computing one are told apart at 10 %', () => {
  const waiting = analyzeTrace(trace());
  assert.deepEqual(waiting.verdict, [
    offFor('5.00', 50),
    "The GPU process's main thread ran for 2.50 ms a frame, beside 10.00 ms of the page's frame callbacks; "
      + 'that time grows with the number of commands (draws, uniform calls, binds, uploads), not with the number of pixels, '
      + 'and is not the time the graphics chip needs to draw them.',
  ]);
  // 800 of 8000, 9000, 10000 us off the processor in the second callback: 2400 of 30000 us, 8 %.
  const computing = analyzeTrace(trace((long) => long - 800));
  close(computing.frames.offCpuShare, 0.08);
  assert.equal(computing.verdict[0], 'The main thread computes for the whole callback.');
  assert.equal(analyzeTrace(trace((long) => long - 1000)).verdict[0], offFor('1.00', 10));
});

test('a trace without thread times gives no verdict and no zeros', () => {
  const bare = trace().map(({ tdur, ...event }) => event);
  const result = analyzeTrace(bare);
  assert.equal(result.frames.threadMs, null);
  assert.equal(result.frames.offCpuMs, null);
  assert.equal(result.frames.offCpuShare, null);
  close(result.frames.wallMs.median, 10);
  assert.equal(result.inside.byWall[0].offCpuMs, null);
  assert.deepEqual(result.verdict, ['No thread times (tdur) in the callbacks of this trace: time on the processor cannot be told from time off it, so there is no verdict.']);
  const text = formatWaits(result);
  assert.match(text, /off the processor\s+median -, mean -, p95 - ms/);
  assert.doesNotMatch(text, / 0\.00 /);
});

test('B / E pairs are slices, with the thread time from tts', () => {
  const events = trace().filter((e) => e.name !== 'Finish');
  const half = (ph, ts, tts) => ({ ph, pid: 1, tid: 10, name: 'Finish', cat: 'gpu', ts, tts });
  for (const k of [0, 1, 2]) {
    const t = 100000 + k * 16000;
    events.push(half('B', t + 2000, 700), half('E', t + 5500, 1200));
  }
  const [finish] = analyzeTrace(events).inside.byOffCpu;
  close(finish.wallMs, 3.5);
  close(finish.threadMs, 0.5);
  close(finish.offCpuMs, 3);
});

// A page slower than the display: the next frame's callback starts right after the last one's.
test('the frame marks of the browser split callbacks that run back to back', () => {
  const events = [...names, gpu('Scheduler::RunTask', 'gpu', 1000, 100, 100)];
  for (let k = 0; k < 4; k++) {
    const t = 100000 + k * 20000;
    events.push({ ph: 'I', pid: 1, tid: 10, name: 'BeginMainThreadFrame', cat: 'disabled-by-default-devtools.timeline.frame', ts: t });
    events.push(raf(t + 10, 100, 100), raf(t + 3000 + 110, 16800, 16800));
  }
  const marked = analyzeTrace(events);
  assert.equal(marked.frames.count, 4);
  assert.equal(marked.frames.splitBy, 'BeginMainThreadFrame');
  close(marked.frames.fps, 50);
  close(marked.frames.wallMs.median, 16.9);
  assert.match(formatWaits(marked), /between two BeginMainThreadFrame marks/);

  // Without them only the gap is left: here it splits each frame in two and joins the neighbours.
  const bare = analyzeTrace(events.filter((e) => e.name !== 'BeginMainThreadFrame'));
  assert.equal(bare.frames.splitBy, 'gap');
  assert.equal(bare.frames.count, 5);
});

test('a missing piece is named', () => {
  const without = (test_) => () => analyzeTrace(trace().filter(test_));
  assert.throws(without((e) => e.name !== 'FireAnimationFrame'), { constructor: MissingPiece, message: /no animation-frame callbacks/ });
  assert.throws(without((e) => e.pid !== 2), { constructor: MissingPiece, message: /no GPU process/ });
  assert.throws(without((e) => e.pid !== 2 || e.ph === 'M'), { constructor: MissingPiece, message: /CrGpuMain/ });
});

test('the command line: both file forms, text on stderr, JSON on stdout or in a file, exit codes', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gpwaits-'));
  const run = (...args) => new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
  });
  const file = async (name, content) => {
    await writeFile(path.join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
    return path.join(dir, name);
  };
  try {
    const bare = await file('bare.json', trace());
    const wrapped = await file('wrapped.json', { traceEvents: trace() });
    const plain = await run(bare);
    assert.equal(plain.code, 0, plain.stderr);
    assert.match(plain.stderr, /frames 3 \(6 callbacks\), 62\.5 a second/);
    assert.match(plain.stderr, /off the processor\s+median 5\.00, mean 5\.00, p95 5\.90 ms/);
    assert.match(plain.stderr, /averages over the whole trace, so the trace should cover the steady scene only/);
    assert.match(plain.stderr, /from 10 % of the callbacks' wall time \(here 50 %\)/);
    assert.match(plain.stderr, /off the processor for 5\.00 ms of every frame/);
    assert.doesNotMatch(plain.stderr, /blocked/i);
    assert.equal(JSON.parse(plain.stdout).tool, 'waits');

    const out = path.join(dir, 'out.json');
    const written = await run(wrapped, '--out', out, '--top', '1');
    assert.equal(written.code, 0, written.stderr);
    assert.equal(written.stdout, '');
    assert.match(written.stderr, /verdict:/);
    assert.equal(JSON.parse(await readFile(out, 'utf8')).inside.byOffCpu.length, 1);

    const untimed = await run(await file('untimed.json', trace().map(({ tdur, ...event }) => event)));
    assert.equal(untimed.code, 0, untimed.stderr);
    assert.match(untimed.stderr, /there is no verdict/);

    const lacking = [
      ['nogpu.json', trace().filter((e) => e.pid !== 2), /no GPU process/],
      ['noframes.json', trace().filter((e) => e.name !== 'FireAnimationFrame'), /no animation-frame callbacks/],
      ['nogpumain.json', trace().filter((e) => e.pid !== 2 || e.ph === 'M'), /CrGpuMain/],
    ];
    for (const [name, events, message] of lacking) {
      const result = await run(await file(name, events));
      assert.equal(result.code, 3, name);
      assert.equal(result.stdout, '', name);
      assert.match(result.stderr, message);
    }
    for (const args of [[], [bare, '--top', '0'], [bare, '--json'], [path.join(dir, 'missing.json')],
      [await file('broken.json', '{"traceEvents":[')], [await file('other.json', { a: 1 })]]) {
      assert.equal((await run(...args)).code, 2, args.join(' '));
    }
    assert.match((await run('--help')).stdout, /Usage/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
