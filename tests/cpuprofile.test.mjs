import assert from 'node:assert/strict';
import test from 'node:test';
import { LIBRARY_URL, profileLines, summarizeProfile } from '../skills/game-perf/scripts/lib/cpuprofile.mjs';

const node = (id, functionName, children = [], url = '', lineNumber = -1, columnNumber = -1) => ({
  id, children, callFrame: { functionName, url, lineNumber, columnNumber, scriptId: '1' },
});

// main calls recurse, which calls itself. 200 us per sample: two in the inner recurse, one each in
// main, idle, program and the garbage collector.
const profile = () => ({
  nodes: [
    node(1, '(root)', [2, 5, 6, 7]),
    node(2, 'main', [3], 'http://x/app.js', 0, 0),
    node(3, 'recurse', [4], 'http://x/app.js', 10, 4),
    node(4, 'recurse', [], 'http://x/app.js', 10, 4),
    node(5, '(idle)'),
    node(6, '(program)'),
    node(7, '(garbage collector)'),
  ],
  startTime: 0,
  samples: [4, 4, 2, 5, 6, 7],
  timeDeltas: [100, 200, 200, 200, 200, 200],
  endTime: 1300,
});

test('self and total time, with recursion counted once', () => {
  const result = summarizeProfile(profile(), { frames: 4 });
  assert.deepEqual(
    [result.totalMs, result.idleMs, result.programMs, result.gcMs, result.frames],
    [1.2, 0.2, 0.2, 0.2, 4],
  );
  assert.deepEqual(result.topSelf.map((f) => [f.function, f.selfMs]), [['recurse', 0.4], ['main', 0.2]]);
  assert.deepEqual(result.topTotal.map((f) => [f.function, f.totalMs]), [['main', 0.6], ['recurse', 0.4]]);
  assert.deepEqual(result.topSelf[0], {
    function: 'recurse', url: 'http://x/app.js', line: 11, column: 5, selfMs: 0.4, pct: 40, msPerFrame: 0.1,
  });
  assert.deepEqual(result.byScript, [{ url: 'http://x/app.js', selfMs: 0.6, pct: 60, msPerFrame: 0.15 }]);
});

test('anonymous functions are told apart by where they are, and no frames gives no per-frame figure', () => {
  const result = summarizeProfile({
    nodes: [
      node(1, '(root)', [2, 3]),
      node(2, '', [], 'http://x/min.js', 0, 10),
      node(3, '', [], 'http://x/min.js', 0, 99),
    ],
    startTime: 0,
    samples: [2, 3],
    timeDeltas: [0, 500],
    endTime: 700,
  });
  assert.deepEqual(result.topSelf.map((f) => [f.function, f.column, f.selfMs]), [['(anonymous)', 11, 0.5], ['(anonymous)', 100, 0.2]]);
  assert.equal(result.topSelf[0].msPerFrame, null);
});

test('samples out of order are put back in order', () => {
  const result = summarizeProfile({
    nodes: [node(1, '(root)', [2, 3]), node(2, 'a'), node(3, 'b')],
    startTime: 0,
    samples: [2, 3, 2],
    timeDeltas: [100, 300, -200],
    endTime: 500,
  });
  // Times 100 (a), 400 (b), 200 (a): a from 100 to 400, b from 400 to 500.
  assert.deepEqual(result.topSelf.map((f) => [f.function, f.selfMs]), [['a', 0.3], ['b', 0.1]]);
});

test('the summary lines name the functions', () => {
  const lines = profileLines({ file: 'main.cpuprofile', ...summarizeProfile(profile(), { frames: 4 }) }).join('\n');
  assert.match(lines, /main\.cpuprofile/);
  assert.match(lines, /recurse {2}app\.js:11:5/);
});

// draw (app) -> render (library) -> update (library) and onBefore (app, called by the library) -> a
// library function. One 100 us sample per entry of `samples`.
const callers = (samples) => ({
  nodes: [
    node(1, '(root)', [2, 7, 8, 9, 10]),
    node(2, 'draw', [3], 'http://x/app.js', 0, 0),
    node(3, 'render', [4, 5], 'http://x/node_modules/lib/lib.js', 1, 0),
    node(4, 'update', [], 'http://x/node_modules/lib/lib.js', 2, 0),
    node(5, 'onBefore', [6], 'http://x/mygame/hud.js', 3, 0),
    node(6, 'toString', [], 'http://x/node_modules/lib/lib.js', 4, 0),
    node(7, 'tick', [], 'http://x/assets/three.module.js?v=1', 0, 0),
    node(8, '(program)'),
    node(9, '(garbage collector)'),
    node(10, '(idle)'),
  ],
  startTime: 0,
  samples,
  timeDeltas: samples.map((_, i) => (i ? 100 : 0)),
  endTime: samples.length * 100,
});
const charged = (result) => result.byCaller.map((f) => [f.function, f.ms, f.libraryMs]);

test('library time is charged to the application function that asked for it', () => {
  const result = summarizeProfile(callers([2, 3, 4, 4, 10]), { frames: 2 });
  assert.deepEqual(result.byCaller, [{
    function: 'draw', url: 'http://x/app.js', line: 1, column: 1, ms: 0.4, pct: 100, msPerFrame: 0.2, libraryMs: 0.3,
  }]);
});

test('an application callback called by a library keeps its own time and what it asks for', () => {
  const result = summarizeProfile(callers([3, 5, 6, 6]));
  assert.deepEqual(charged(result), [['onBefore', 0.3, 0.2], ['draw', 0.1, 0.1]]);
});

test('samples with no application function above them, and the sum over all entries', () => {
  const result = summarizeProfile(callers([7, 7, 7, 8, 8, 9, 2, 10]));
  assert.deepEqual(charged(result), [
    ['(no application function above)', 0.3, 0.3], ['(program)', 0.2, 0], ['(garbage collector)', 0.1, 0], ['draw', 0.1, 0],
  ]);
  assert.equal(result.byCaller.reduce((sum, f) => sum + f.ms, 0).toFixed(3), (result.totalMs - result.idleMs).toFixed(3));
  assert.deepEqual(result.topSelf.map((f) => f.function), ['tick', 'draw']);
});

test('the sampler\'s own entries are no library time', () => {
  const lines = profileLines({ file: 'main.cpuprofile', ...summarizeProfile(callers([7, 8, 9, 2])) });
  const block = lines.slice(lines.findIndex((l) => l.includes('by calling application function')) + 1);
  assert.equal(block.length, 4);
  assert.deepEqual(block.filter((l) => l.includes('(libraries')).map((l) => l.includes('(no application function above)')), [true]);
});

test('appPattern makes only the matching URLs application code, with or without the g flag', () => {
  for (const appPattern of [/mygame/, /mygame/g]) {
    const result = summarizeProfile(callers([2, 5, 6, 6]), { appPattern });
    assert.deepEqual(charged(result), [['onBefore', 0.3, 0.2], ['(no application function above)', 0.1, 0.1]]);
  }
});

test('the scripts that count as libraries', () => {
  for (const url of ['http://x/three.js', 'http://x/.vite/deps/a.js', 'http://x/chunk-AB12.mjs', 'http://x/pixi.min.js?v=2',
    'chrome-extension://id/a.js', 'node:events', 'game-perf-hooks.js']) assert.match(url, LIBRARY_URL);
  for (const url of ['http://x/app.js', 'http://x/threejs-level.js', 'http://x/chunks/a.js', 'game-perf-init-1.js']) {
    assert.doesNotMatch(url, LIBRARY_URL);
  }
});

test('the summary lines add the callers after the two old tables', () => {
  const summary = { file: 'main.cpuprofile', ...summarizeProfile(callers([2, 3])) };
  const lines = profileLines(summary);
  assert.deepEqual(lines.slice(1), [
    '  top by total time (with what they call); % of the time the thread was not idle',
    '          0.2 ms 100.0 %  draw  app.js:1:1',
    '          0.1 ms  50.0 %  render  lib.js:2:1',
    '  top by self time',
    '          0.1 ms  50.0 %  draw  app.js:1:1',
    '          0.1 ms  50.0 %  render  lib.js:2:1',
    '  by calling application function (library time is charged to the code that asked for it)',
    '          0.2 ms 100.0 %  draw  app.js:1:1 (libraries 0.1 ms)',
  ]);
});
