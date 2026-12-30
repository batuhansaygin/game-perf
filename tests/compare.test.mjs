import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/game-perf/scripts/compare.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'compare-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function file(name, content) {
  const path = join(dir, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
}

function run(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { code: result.status, json: result.stdout.startsWith('{') ? JSON.parse(result.stdout) : null, err: result.stderr, out: result.stdout };
}

/** 200 frames around `base` ms, with a little fixed jitter. */
const series = (base, jitter = 0) => Array.from({ length: 200 }, (_, i) => base + jitter + (i % 5) * 0.1);

const probeRun = (intervals, extra = {}) => ({
  validity: { timing: 'ok', warnings: [] },
  phases: [
    { name: 'loading', frames: { count: 0 } },
    {
      name: 'level',
      frames: { count: intervals?.length ?? 200, p50: 16, ...(intervals ? { intervals } : {}) },
      gl: { perFrame: { drawCalls: { p50: 100, max: 140 }, triangles: { p50: 0, max: 3 } }, totals: { programsLinked: 12, linkedDuringDraw: 0, textureUploadBytes: 1000 } },
      stalls: { over100: { count: 0, totalMs: 0 }, longestMs: 0 },
    },
  ],
  ...extra,
});

test('stats reads a text file, in other units too', () => {
  const ms = run('stats', file('frames.txt', '# frame times\n10\n20\n30\n\n'));
  assert.equal(ms.code, 0, ms.err);
  assert.equal(ms.json.runs[0].source, 'text');
  assert.equal(ms.json.runs[0].frames.count, 3);
  assert.equal(ms.json.runs[0].frames.p50, 20);
  assert.match(ms.err, /frames\.txt/);
  const us = run('stats', file('us.txt', '16000\n17000\n18000\n'), '--unit', 'us');
  assert.equal(us.json.runs[0].frames.p50, 17);
  const bad = run('stats', file('bad.txt', '10\nabc\n'));
  assert.equal(bad.code, 2);
  assert.match(bad.err, /line 2/);
});

test('stats reads a CSV column', () => {
  const csv = file('profile.csv', 'Frame,"Main Thread, ms",GPU\n1,"10.5",4\n2,12.5,5\n3,14.5,6\ntotal,,\n');
  const named = run('stats', csv, '--column', 'Main Thread, ms');
  assert.equal(named.code, 0, named.err);
  assert.equal(named.json.runs[0].source, 'csv');
  assert.equal(named.json.runs[0].frames.p50, 12.5);
  assert.match(named.err, /1 rows without a number/);
  const missing = run('stats', csv);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /--column/);
  assert.equal(run('stats', csv, '--column', 'nope').code, 2);
  const semicolon = run('stats', file('semi.csv', 'n;time\n1;0,010\n2;0,030\n'), '--column', 'time', '--unit', 's');
  assert.equal(semicolon.json.runs[0].frames.max, 30);
});

test('stats reads an Android framestats dump', () => {
  const header = 'Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,OldestInputEvent,NewestInputEvent,HandleInputStart,AnimationStart,PerformTraversalsStart,DrawStart,SyncQueued,SyncStart,IssueDrawCommandsStart,SwapBuffers,FrameCompleted,DequeueBufferDuration,QueueBufferDuration,';
  const row = (flags, start, ms) => [flags, 7, start, start, 0, 0, start, start, start, start, start, start, start, start, start + ms * 1e6, 200000, 300000, ''].join(',');
  const dump = [
    'Applications Graphics Acceleration Info:',
    'Total frames rendered: 4',
    '50th percentile: 9ms',
    '---PROFILEDATA---',
    header,
    row(0, 10158314881426, 8),
    row(1, 10158331547918, 400),
    row(0, 10158348214410, 12),
    '---PROFILEDATA---',
    'Window: second',
    '---PROFILEDATA---',
    header,
    row(0, 10158364880902, 100),
    '---PROFILEDATA---',
  ].join('\r\n');
  const path = file('gfxinfo.txt', dump);
  for (const extra of [['--format', 'gfxinfo'], []]) {
    const r = run('stats', path, ...extra);
    assert.equal(r.code, 0, r.err);
    const [first] = r.json.runs;
    assert.equal(first.source, 'gfxinfo');
    assert.equal(first.frames.count, 3);
    assert.ok(Math.abs(first.frames.p50 - 12) < 1e-6);
    assert.equal(first.stalls.over50.count, 1);
    assert.match(r.err, /1 rows skipped/);
  }
  assert.equal(run('stats', file('empty-gfx.txt', 'no data here\n'), '--format', 'gfxinfo').code, 2);
});

test('stats reads probe runs and hooks captures', () => {
  const stored = run('stats', file('stored.json', probeRun(null)));
  assert.equal(stored.code, 0, stored.err);
  assert.equal(stored.json.runs[0].phase, 'level');
  assert.equal(stored.json.runs[0].frames.p50, 16);
  const hooks = run('stats', file('capture.json', { intervals: [16, 17, 18], marks: [] }));
  assert.equal(hooks.json.runs[0].source, 'hooks');
  assert.equal(hooks.json.runs[0].frames.p50, 17);
  const wrong = run('stats', file('stored2.json', probeRun(null)), '--phase', 'menu');
  assert.equal(wrong.code, 2);
  assert.match(wrong.err, /loading, level/);
});

test('ab on separate runs', () => {
  const four = (name, base) => [0, 0.1, 0.2, 0.3].map((jitter, i) => file(`${name}${i}.json`, probeRun(series(base, jitter))));
  const a = four('a', 20);
  const b = four('b', 14);
  const better = run('ab', '--a', ...a, '--b', ...b);
  assert.equal(better.code, 0, better.err);
  assert.equal(better.json.a.length, 4);
  assert.deepEqual([better.json.verdicts.p50.n, better.json.verdicts.p50.wins, better.json.verdicts.p50.minEffect], [8, 16, 2]);
  assert.equal(better.json.counts.drawCalls.change, 'same');
  for (const name of ['p50', 'p95', 'p99', 'low1pct']) assert.equal(better.json.verdicts[name].verdict, 'improved', name);
  assert.equal(better.json.verdicts.frozenMs.verdict, 'within-noise');
  const worse = run('ab', '--a', ...b, '--b', ...a);
  assert.equal(worse.code, 1);
  assert.equal(worse.json.verdicts.p50.verdict, 'regressed');
  const same = run('ab', '--a', ...a, '--b', ...a);
  assert.equal(same.code, 0);
  assert.equal(same.json.verdicts.p50.verdict, 'within-noise');
  const single = run('ab', '--a', a[0], '--b', b[0]);
  assert.equal(single.code, 0);
  assert.equal(single.json.verdicts.p50.verdict, 'too-few-runs');
  const three = run('ab', '--a', ...a.slice(0, 3), '--b', ...b.slice(0, 3));
  assert.equal(three.json.verdicts.p50.verdict, 'too-few-runs');
  // Four runs of one build that lie far apart: the same change no longer counts.
  const spread = [file('s1.json', probeRun(series(20))), file('s2.json', probeRun(series(30)))];
  const loose = run('ab', '--a', ...a, '--b', ...b, '--same', ...spread);
  assert.equal(loose.json.verdicts.p50.verdict, 'within-noise', loose.err);
  assert.ok(loose.json.verdicts.p50.minEffect > 35);
});

test('ab refuses a probe run without intervals, and marks counts-only runs', () => {
  const stored = file('no-raw.json', probeRun(null));
  const refused = run('ab', '--a', stored, '--b', stored);
  assert.equal(refused.code, 2);
  assert.match(refused.err, /--raw/);
  const soft = file('soft.json', probeRun(series(20), { validity: { timing: 'counts-only', warnings: [] } }));
  assert.equal(run('ab', '--a', soft, soft, '--b', soft, soft).code, 3);
  assert.equal(run('ab').code, 2);
});

test('ab on separate runs marked interleaved-only is not a verdict', () => {
  const busy = { validity: { timing: 'interleaved-only', warnings: [] } };
  const slow = [file('i1.json', probeRun(series(20), busy)), file('i2.json', probeRun(series(20, 0.2), busy))];
  const fast = [file('i3.json', probeRun(series(14))), file('i4.json', probeRun(series(14, 0.2)))];
  // Both directions: neither an improvement nor a regression may pass or fail on such runs.
  for (const [a, b] of [[slow, fast], [fast, slow]]) {
    const r = run('ab', '--a', ...a, '--b', ...b);
    assert.equal(r.code, 3, r.err);
    assert.equal(r.json.valid, false);
    assert.match(r.json.reason, /interleaved-only/);
    assert.match(r.err, /p50: /);
    assert.match(r.err, /not valid/);
  }
  assert.equal(run('ab', '--a', ...fast, '--b', ...fast).json.valid, true);
  // Interleaved rounds are exactly what such a machine can still measure.
  const rounds = Array.from({ length: 6 }, () => ({ offMs: 20, onMs: 16 }));
  const paired = run('ab', '--run', file('i5.json', { ...busy, phases: [], ab: { rounds } }));
  assert.equal(paired.code, 0, paired.err);
  assert.equal(paired.json.valid, true);
  const soft = run('ab', '--run', file('i6.json', { validity: { timing: 'counts-only' }, phases: [], ab: { rounds } }));
  assert.equal(soft.code, 3);
  assert.equal(soft.json.valid, false);
});

test('ab on counts-only runs refuses the timing verdict and still compares counts', () => {
  const soft = { validity: { timing: 'counts-only', warnings: [] } };
  const withDraws = (name, draws) => [0, 1].map((i) => {
    const content = probeRun(series(20, i / 10), soft);
    content.phases[1].gl.perFrame.drawCalls.p50 = draws + i;
    return file(`${name}${i}.json`, content);
  });
  const r = run('ab', '--a', ...withDraws('c', 100), '--b', ...withDraws('d', 60));
  assert.equal(r.code, 3, r.err);
  assert.equal(r.json.verdicts.p50.verdict, 'not-valid');
  assert.equal(r.json.counts.drawCalls.change, 'lower');
  assert.equal(r.json.counts.programsLinked.change, 'same');
  assert.match(r.err, /count drawCalls: 101 -> 61 lower/);
});

test('budget and stats read a hooks capture by its timestamps', () => {
  // Frames at 0..32 ms, an idle gap of 2 s, then a 300 ms stall.
  const capture = {
    format: 'game-perf-capture', glMode: 'light', name: 'main', startTime: 0, endTime: 2364,
    frames: [0, 16, 32, 2032, 2048, 2064, 2364], cbMs: [1, 1, 1, 1, 1, 1, 1],
    intervals: [16, 16, 16, 16, 300], intervalStarts: [0, 16, 2032, 2048, 2064], idle: { count: 1, totalMs: 2000 },
    drawCalls: [2, 2, 2, 2, 2, 2, 2], triangles: [4, 4, 4, 4, 4, 4, 4], instances: [0, 0, 0, 0, 0, 0, 0],
    totals: { programsLinked: 0 }, contexts: [], events: [], longTasks: [], longFrames: [], heap: [], warnings: [],
  };
  const path_ = file('timed.json', capture);
  const stats = run('stats', path_);
  assert.equal(stats.code, 0, stats.err);
  assert.equal(stats.json.runs[0].stalls.list[0].atMs, 2064);
  assert.equal(stats.json.runs[0].frames.idle.totalMs, 2000);
  const budget = run('budget', '--run', path_, '--budget', file('capture-budget.json', {
    phases: { main: { 'frames.count': { min: 5 }, 'stalls.over250.count': { max: 1 }, 'gl.perFrame.drawCalls.p50': { max: 2 } } },
  }));
  assert.equal(budget.code, 0, budget.err);
  assert.equal(budget.json.checked, 3);
});

test('a CSV row with more cells than the header is refused with its line', () => {
  const r = run('stats', file('comma.csv', 'frame,time\n1,16\n2,16,7\n'), '--column', 'time');
  assert.equal(r.code, 2);
  assert.match(r.err, /line 3 has 3 cells, the header has 2/);
  assert.equal(run('stats', file('trailing.csv', 'frame,time\n1,16,\n2,17,\n'), '--column', 'time').code, 0);
});

test('ab on interleaved rounds', () => {
  const rounds = (off, on) => Array.from({ length: 6 }, (_, i) => ({ offMs: off + i * 0.1, onMs: on + i * 0.1 }));
  const better = run('ab', '--run', file('rounds.json', { phases: [], ab: { rounds: rounds(20, 16), capped: false } }));
  assert.equal(better.code, 0, better.err);
  assert.equal(better.json.verdict, 'improved');
  assert.equal(better.json.wins, 6);
  const worse = run('ab', '--run', file('rounds2.json', { phases: [], ab: { rounds: rounds(16, 20) } }));
  assert.equal(worse.code, 1);
  assert.equal(worse.json.verdict, 'regressed');
  assert.equal(run('ab', '--run', file('rounds3.json', { phases: [] })).code, 2);
});

test('budget passes, breaches and refuses to check nothing', () => {
  const runFile = file('run.json', probeRun(null));
  const pass = run('budget', '--run', runFile, '--budget', file('ok.json', {
    phases: { level: { 'gl.perFrame.drawCalls.p50': { max: 100 }, 'frames.count': { min: 100 } } },
  }));
  assert.equal(pass.code, 0, pass.err);
  assert.equal(pass.json.checked, 2);

  const breach = run('budget', '--run', runFile, '--budget', file('tight.json', {
    phases: {
      '*': { 'stalls.over100.count': { max: 0 } },
      level: { 'gl.perFrame.drawCalls.p50': { max: 99 }, 'gl.totals.programsLinked': { min: 13 } },
      boss: { 'frames.p95': { max: 20 } },
    },
  }));
  assert.equal(breach.code, 1);
  const found = breach.json.breaches.map((b) => `${b.phase} ${b.path}`);
  assert.deepEqual(found.sort(), [
    'boss null',
    'level gl.perFrame.drawCalls.p50',
    'level gl.totals.programsLinked',
    // The "*" limit also applies to the phase that has no such field.
    'loading stalls.over100.count',
  ]);
  assert.match(breach.err, /breach: level gl\.perFrame\.drawCalls\.p50: above max \(100, max 99\)/);

  assert.equal(run('budget', '--run', runFile, '--budget', file('none.json', { phases: {} })).code, 2);
  const typo = file('typo.json', { phases: { level: { 'frames.count': { mx: 1 } } } });
  assert.equal(run('budget', '--run', runFile, '--budget', typo).code, 2);
});

test('budget --write makes a budget of counts that the run passes', () => {
  const runFile = file('baseline.json', probeRun(null));
  const out = join(dir, 'budget.json');
  const written = run('budget', '--run', runFile, '--write', out);
  assert.equal(written.code, 0, written.err);
  const budget = JSON.parse(readFileSync(out, 'utf8'));
  assert.match(budget.comment, /no millisecond/);
  assert.deepEqual(budget.phases.level['gl.perFrame.drawCalls.p50'], { max: 105 });
  assert.deepEqual(budget.phases.level['gl.perFrame.drawCalls.max'], { max: 147 });
  assert.deepEqual(budget.phases.level['gl.perFrame.triangles.p50'], { max: 0 });
  assert.deepEqual(budget.phases.level['gl.totals.textureUploadBytes'], { max: 1050 });
  assert.ok(Object.keys(budget.phases.level).every((path) => path.startsWith('gl.')));
  assert.equal(run('budget', '--run', runFile, '--budget', out).code, 0);
  run('budget', '--run', runFile, '--write', out, '--headroom', '0');
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')).phases.level['gl.perFrame.drawCalls.p50'], { max: 100 });
});

test('usage errors and --help', () => {
  assert.equal(run('--help').code, 0);
  assert.match(run('--help').out, /budget/);
  assert.equal(run().code, 2);
  assert.equal(run('frobnicate').code, 2);
  assert.equal(run('stats', '--bogus').code, 2);
  assert.equal(run('stats').code, 2);
  assert.equal(run('stats', join(dir, 'missing.txt')).code, 2);
  const out = join(dir, 'out.json');
  const written = run('stats', file('o.txt', '1\n2\n'), '--out', out);
  assert.equal(written.out, '');
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).runs[0].frames.count, 2);
});
