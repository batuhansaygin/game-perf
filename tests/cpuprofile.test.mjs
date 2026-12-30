import assert from 'node:assert/strict';
import test from 'node:test';
import { profileLines, summarizeProfile } from '../skills/game-perf/scripts/lib/cpuprofile.mjs';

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
