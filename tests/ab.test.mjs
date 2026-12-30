import assert from 'node:assert/strict';
import test from 'node:test';
import { isCapped, partCost, runRounds, summarize, summarizeRound } from '../skills/game-perf/scripts/lib/ab.mjs';

// The first interval of a slice spans the start of the recording and is left out.
const slice = (ms, drawCalls, triangles = drawCalls * 2) => ({
  frames: [1, 2, 3, 4],
  intervals: [500, ms, ms, ms],
  drawCalls: [drawCalls, drawCalls, drawCalls, drawCalls],
  triangles: [triangles, triangles, triangles, triangles],
  cbMs: [1, 1, 1, 1],
  totals: { programsLinked: 0 },
});

test('a round holds the medians of each state', () => {
  const round = summarizeRound({ off: [slice(20, 10), slice(22, 10)], on: [slice(10, 4), slice(10, 4)] });
  assert.deepEqual([round.offMs, round.onMs], [21, 10]);
  assert.deepEqual(round.off, { frames: 8, drawCalls: 10, triangles: 20, scriptMs: 1, programsLinked: 0 });
});

test('rounds run off, on, on, off and on - off is the difference', async () => {
  const seen = [];
  const rounds = await runRounds(async (which) => {
    seen.push(which);
    return which === 'off' ? slice(30, 100) : slice(20, 60);
  }, 4);
  assert.deepEqual(seen.slice(0, 4), ['off', 'on', 'on', 'off']);
  assert.equal(seen.length, 16);
  const figures = summarize(rounds, { refreshMs: 1000 / 120 });
  assert.deepEqual([figures.offMedian, figures.onMedian, figures.medianDiffMs, figures.wins, figures.losses], [30, 20, -10, 4, 0]);
  assert.equal(figures.capped, false);
  // With off = hidden and on = shown, the part costs what showing it adds.
  const part = partCost('crowd', rounds.map((r) => ({ offMs: r.onMs, onMs: r.offMs, off: r.on, on: r.off })));
  assert.deepEqual([part.name, part.costMs, part.drawCalls, part.triangles, part.rounds.length], ['crowd', 10, 40, 80, 4]);
});

test('capped means the same number of refreshes per frame', () => {
  const refresh = 1000 / 60;
  assert.equal(isCapped(16.7, 16.6, refresh), true);
  assert.equal(isCapped(33.3, 33.4, refresh), true);
  assert.equal(isCapped(33.3, 16.7, refresh), false);
  assert.equal(isCapped(20, 20, refresh), false);
  assert.equal(isCapped(8.3, 8.4, null), true); // 120 Hz among the common rates
  assert.equal(isCapped(25, 25, null), false);
  assert.equal(isCapped(null, 16.7, refresh), false);
  assert.equal(summarize([{ offMs: 16.7, onMs: 16.7 }], { refreshMs: refresh, uncapped: true }).capped, false);
});

test('without the refresh rate, capped is not told', () => {
  const rounds = [{ offMs: 16.7, onMs: 16.7 }];
  assert.equal(summarize(rounds, { refreshUnknown: true }).capped, null);
  assert.equal(partCost('p', [{ offMs: 16.7, onMs: 16.7, off: {}, on: {} }], { refreshUnknown: true }).capped, null);
});
