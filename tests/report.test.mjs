import assert from 'node:assert/strict';
import test from 'node:test';
import { isSoftwareRenderer, referenceDrift } from '../skills/game-perf/scripts/lib/reference.mjs';
import { buildPhase, runEvents, topSites } from '../skills/game-perf/scripts/lib/report.mjs';
import { validateScenario } from '../skills/game-perf/scripts/lib/scenario.mjs';
import { parsePmset, parseProcesses, verdict } from '../skills/game-perf/scripts/lib/system.mjs';

const MB = 1024 * 1024;

// Frames of 16 ms, an idle gap of 2 s, then a 300 ms stall starting at page time 3064.
const capture = () => ({
  glMode: 'light',
  name: 'main',
  startTime: 1000,
  endTime: 3500,
  frames: [1000, 1016, 1032, 3032, 3048, 3064, 3364],
  cbMs: [1, 1, 1, 1, 1, 290, 1],
  intervals: [16, 16, 16, 16, 300],
  intervalStarts: [1000, 1016, 3032, 3048, 3064],
  idle: { count: 1, totalMs: 2000 },
  drawCalls: [2, 2, 2, 2, 2, 2, 2],
  triangles: [4, 4, 4, 4, 4, 4, 4],
  instances: [0, 0, 0, 0, 0, 0, 0],
  totals: { programsLinked: 1 },
  contexts: [],
  events: [
    { type: 'link', at: 3100, drawsBefore: 2 },
    { type: 'block', at: 3101, ms: 40 },
    { type: 'tex', at: 3102, bytes: 100 },
    { type: 'link', at: 1001, drawsBefore: 0 },
    { type: 'mark', at: 1500, name: 'go' },
  ],
  longTasks: [{ startTime: 3065, duration: 295 }],
  longFrames: [{
    startTime: 3064,
    duration: 298,
    blockingDuration: 240,
    scripts: [{ sourceURL: 'game.js', sourceFunctionName: 'loop', invoker: 'FrameRequestCallback', duration: 290 }],
  }],
  heap: [[1000, 50 * MB], [3000, 80 * MB], [3400, 40 * MB]],
  warnings: [],
  truncated: false,
});

test('a stall is placed at its real time, not at the sum of the intervals', () => {
  const phase = buildPhase(capture());
  const [stall] = phase.stalls.list;
  assert.equal(stall.atMs, 2064);
  assert.equal(stall.ms, 300);
  assert.equal(phase.stalls.smoothAfterMs, 2364);
  assert.deepEqual(stall.causes.map((c) => c.kind), ['programsLinked', 'blockingQueries', 'uploads', 'longAnimationFrame', 'gcSuspected']);
  assert.deepEqual(stall.causes[0], { kind: 'programsLinked', count: 1, duringDraw: 1 });
  assert.equal(stall.causes[3].scripts[0].function, 'loop');
  assert.equal(stall.causes[4].droppedBytes, 40 * MB);
});

test('the phase has the output shape', () => {
  const phase = buildPhase(capture());
  assert.equal(phase.durationMs, 2500);
  assert.equal(phase.frames.count, 5);
  assert.deepEqual(Object.keys(phase.frames.scriptMs), ['p50', 'p95', 'max']);
  assert.equal(phase.frames.scriptMs.p50, 1);
  assert.equal(phase.frames.scriptMs.max, 290);
  assert.deepEqual(phase.frames.idle, { count: 1, totalMs: 2000 });
  assert.equal(phase.frames.intervals, undefined);
  assert.deepEqual(buildPhase(capture(), { raw: true }).frames.intervals, [16, 16, 16, 16, 300]);
  assert.deepEqual(phase.gl.perFrame.drawCalls, { p50: 2, max: 2 });
  assert.equal(phase.gl.perFrame.over, 'all');
  assert.equal(phase.frames.idleShare, 0.8);
  assert.equal(phase.long.animationFrames[0].atMs, 2064);
  assert.equal(phase.heap.peak, 80 * MB);
  assert.equal(buildPhase({ ...capture(), glMode: 'off' }).gl.perFrame, undefined);
});

test('a phase without frames has no figures and no failure', () => {
  const empty = { ...capture(), frames: [], cbMs: [], intervals: [], intervalStarts: [], drawCalls: [], triangles: [], instances: [], heap: [] };
  const phase = buildPhase(empty);
  assert.equal(phase.frames.count, 0);
  assert.equal(phase.frames.fps, null);
  assert.equal(phase.stalls.over50.count, 0);
  assert.equal(phase.heap, null);
});

test('heap growth is the slope per minute', () => {
  const heap = [[0, 10 * MB], [1000, 11 * MB], [2000, 12 * MB]];
  assert.equal(buildPhase({ ...capture(), heap }).heap.growthPerMin, 60 * MB);
});

test('events carry their phase and whether a draw preceded the link', () => {
  const { programs, marks } = runEvents(capture(), 'main');
  assert.deepEqual(programs.map((p) => [p.atMs, p.duringDraw, p.phase]), [[2100, true, 'main'], [1, false, 'main']]);
  assert.deepEqual(marks, [{ atMs: 500, phase: 'main', name: 'go' }]);
});

test('the verdict follows load, renderer and power', () => {
  assert.equal(verdict({ busy: 0.1 }).timing, 'ok');
  assert.equal(verdict({ busy: 0.15 }).timing, 'ok');
  assert.equal(verdict({ busy: 0.3 }).timing, 'interleaved-only');
  assert.equal(verdict({ busy: 0.41 }).timing, 'counts-only');
  assert.equal(verdict({ software: true, busy: 0 }).timing, 'counts-only');
  for (const power of [{ source: 'battery' }, { lowPowerMode: true }, { thermalLimited: true }]) {
    assert.equal(verdict({ busy: 0, power }).timing, 'interleaved-only');
    assert.equal(verdict({ busy: 0.9, power }).timing, 'counts-only');
  }
});

test('an unknown renderer is never "ok"', () => {
  assert.equal(verdict({ software: null, busy: 0 }).timing, 'interleaved-only');
  assert.match(verdict({ software: null, busy: 0 }).reasons[0], /renderer is unknown/);
  assert.equal(verdict({ software: null, busy: 0.9 }).timing, 'counts-only');
});

test('software renderers are recognised', () => {
  for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)', 'D3D11 WARP']) assert.equal(isSoftwareRenderer(name), true, name);
  for (const name of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max)', 'NVIDIA GeForce RTX 3060', null]) {
    assert.equal(isSoftwareRenderer(name), false, String(name));
  }
});

test('a moved reference workload warns', () => {
  assert.deepEqual(referenceDrift({ fillMs: 10, drawMs: 1 }, { fillMs: 10.5, drawMs: 1.05 }), []);
  assert.equal(referenceDrift({ fillMs: 10, drawMs: 1 }, { fillMs: 12, drawMs: 1 }).length, 1);
  assert.deepEqual(referenceDrift(null, null), []);
});

test('pmset output', () => {
  const state = parsePmset({
    batt: "Now drawing from 'Battery Power'", general: ' powermode            1\n', therm: 'CPU_Speed_Limit \t= 70\n',
  });
  assert.deepEqual(state, { source: 'battery', lowPowerMode: true, thermalLimited: true, cpuSpeedLimit: 70 });
  const calm = parsePmset({ batt: "Now drawing from 'AC Power'", general: ' powermode 2\n', therm: 'Note: No thermal warning level' });
  assert.deepEqual(calm, { source: 'ac', lowPowerMode: false, thermalLimited: false, cpuSpeedLimit: null });
  assert.equal(parsePmset({ batt: null, general: null, therm: null }).thermalLimited, null);
});

test('competing processes are names and shares only', () => {
  const text = '  10  95.0 /Applications/Some App.app/Contents/MacOS/Some App\n  11   5.0 /usr/bin/quiet\n'
    + '  12  50.0 /bin/ps\n  13  80.0 me\n';
  assert.deepEqual(parseProcesses(text, [13]), [{ name: 'Some App', cpuPct: 95 }]);
});

test('scenarios are checked', () => {
  const ok = validateScenario({ url: 'u', steps: [{ recordS: 1 }, { name: 'b', shot: 's', shotCanvas: true }] });
  assert.deepEqual(ok.steps.map((s) => s.name), ['step1', 'b']);
  assert.throws(() => validateScenario({ steps: [] }), /at least one step/);
  assert.throws(() => validateScenario({ steps: [{ recrodS: 1 }] }), /unknown field "recrodS"/);
  assert.throws(() => validateScenario({ steps: [{ recordS: '1' }] }), /must be a number/);
  assert.throws(() => validateScenario({ stpes: [] }), /unknown field "stpes"/);
  assert.throws(() => validateScenario({ size: { width: 1 }, steps: [{}] }), /width and a height/);
});

test('contexts are split, 2D canvases summed by size', () => {
  const { contexts } = buildPhase({
    ...capture(),
    contexts: [{ type: 'webgl2', width: 800, height: 600 }, { type: 'webgpu', width: 4, height: 4 }],
    canvas2d: { alive: [[10, 10, 80], [512, 512, 1]], createdCount: 7000, created: [[10, 10, 2]] },
  }).gl;
  assert.deepEqual(contexts.webgl.map((c) => c.type), ['webgl2']);
  assert.deepEqual(contexts.other.map((c) => c.type), ['webgpu']);
  assert.deepEqual(contexts.canvas2d, {
    count: 81,
    pixels: 8000 + 262144,
    bySize: [{ width: 512, height: 512, count: 1 }, { width: 10, height: 10, count: 80 }],
    created: { count: 7000, pixels: 200, bySize: [{ width: 10, height: 10, count: 2 }] },
  });
});

test('call sites: the ten largest of each kind, per frame', () => {
  const site = (kind, i, bytes) => ({ kind, fn: 'f', count: 14, bytes, ms: i, stack: [`s${i}`] });
  const { sites, capped } = topSites({
    frames: [1, 2, 3, 4, 5, 6, 7],
    sites: [...Array.from({ length: 12 }, (_, i) => site('textureUpload', i, 100 - i)), site('blocking', 1, null), site('blocking', 5, null)],
    sitesCapped: ['blocking'],
  });
  assert.deepEqual(capped, ['blocking']);
  assert.deepEqual(sites.filter((s) => s.kind === 'blocking').map((s) => s.ms), [5, 1]);
  const uploads = sites.filter((s) => s.kind === 'textureUpload');
  assert.deepEqual([uploads.length, uploads[0].bytes, uploads[9].bytes, uploads[0].perFrame], [10, 100, 91, 2]);
  assert.equal(buildPhase(capture()).stacks, undefined);
});

test('a scenario may name init scripts', () => {
  const steps = [{ recordS: 1 }];
  assert.deepEqual(validateScenario({ steps }).init, []);
  assert.deepEqual(validateScenario({ init: 'a()', steps }).init, ['a()']);
  assert.deepEqual(validateScenario({ init: ['a()', 'b()'], steps }).init, ['a()', 'b()']);
  assert.throws(() => validateScenario({ init: [1], steps }), /"init" must be/);
});

test('per-frame counts are taken over the frames that drew, when the page skips renders', () => {
  const skipping = {
    ...capture(),
    drew: [1, 0, 0, 1, 0, 0, 0],
    drawCalls: [8, 0, 0, 6, 0, 0, 0],
    triangles: [16, 0, 0, 12, 0, 0, 0],
  };
  const phase = buildPhase(skipping);
  assert.equal(phase.frames.drawing.count, 2);
  assert.equal(phase.frames.drawing.share, 2 / 7);
  assert.ok(Math.abs(phase.frames.drawing.fps - (phase.frames.fps * 2) / 7) < 1e-9);
  assert.equal(phase.gl.perFrame.over, 'drawing');
  assert.deepEqual(phase.gl.perFrame.drawCalls, { p50: 7, max: 8 });
  assert.equal(buildPhase({ ...skipping, glMode: 'off' }).frames.drawing, undefined);
  assert.equal(buildPhase({ ...capture(), drew: [0, 0, 0, 0, 0, 0, 0] }).frames.drawing, undefined);
});

test('the interval cut at the start is kept apart, and one still open at the end is a stall', () => {
  const phase = buildPhase({
    ...capture(),
    cutAtStart: { start: 700, ms: 320 },
    carried: { events: [{ type: 'link', at: 710, drawsBefore: 0 }], longTasks: [], longFrames: [] },
  }, { openAtEnd: { start: 3364, ms: 5000 } });
  assert.equal(phase.frames.cutAtStart.ms, 320);
  assert.deepEqual(phase.frames.cutAtStart.causes[0], { kind: 'programsLinked', count: 2, duringDraw: 0 });
  assert.deepEqual(phase.frames.openAtEnd, { ms: 5000 });
  assert.equal(phase.frames.count, 5, 'neither is a frame of the phase');
  assert.equal(phase.stalls.over250.count, 2);
  assert.equal(phase.stalls.longestMs, 5000);
  assert.equal(phase.stalls.frozenMs, 300 - 16 + 5000 - 16);
  const open = phase.stalls.list.find((s) => s.open);
  assert.deepEqual([open.atMs, open.ms], [2364, 5000]);
  assert.equal(phase.stalls.smoothAfterMs, 2364 + 5000);
});
