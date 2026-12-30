import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abVerdict, frameStats, median, percentile, rankSumTest, roundsVerdict, signTest, stallStats } from '../skills/game-perf/scripts/lib/stats.mjs';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const repeat = (value, count) => new Array(count).fill(value);

test('percentile interpolates between neighbours', () => {
  const sorted = [10, 20, 30, 40, 50];
  close(percentile(sorted, 0), 10);
  close(percentile(sorted, 50), 30);
  close(percentile(sorted, 90), 46);
  close(percentile(sorted, 100), 50);
  close(median([4, 1, 3, 2]), 2.5);
  assert.equal(percentile([], 50), null);
});

test('frameStats of a known series', () => {
  // 1 to 200 ms, shuffled: the slowest 1 % are 199 and 200, the slowest 0.1 % is 200.
  const series = Array.from({ length: 200 }, (_, i) => ((i * 77) % 200) + 1);
  const s = frameStats(series);
  assert.equal(s.count, 200);
  close(s.mean, 100.5);
  close(s.fps, 1000 / 100.5);
  close(s.p50, 100.5);
  close(s.p90, 180.1);
  close(s.p95, 190.05);
  close(s.p99, 198.01);
  close(s.max, 200);
  close(s.low1pct, 1000 / 199.5);
  close(s.low01pct, 5);
});

test('empty input gives nulls and no throw', () => {
  const s = frameStats([]);
  assert.equal(s.count, 0);
  for (const [key, value] of Object.entries(s)) if (key !== 'count') assert.equal(value, null, key);
  const stalls = stallStats([], 500);
  assert.deepEqual(stalls.over50, { count: 0, totalMs: 0 });
  assert.equal(stalls.longestMs, 0);
  assert.equal(stalls.frozenMs, 0);
  assert.equal(stalls.smoothAfterMs, 500);
  assert.deepEqual(stalls.list, []);
});

test('stallStats of a series with two stalls', () => {
  const series = [...repeat(10, 10), 300, ...repeat(10, 10), 120, ...repeat(10, 10)];
  const s = stallStats(series, 1000);
  assert.deepEqual(s.over50, { count: 2, totalMs: 420 });
  assert.deepEqual(s.over100, { count: 2, totalMs: 420 });
  assert.deepEqual(s.over250, { count: 1, totalMs: 300 });
  assert.equal(s.longestMs, 300);
  assert.equal(s.frozenMs, 290 + 110);
  assert.equal(s.smoothAfterMs, 1400);
  assert.deepEqual(s.list, [{ atMs: 1100, ms: 300 }, { atMs: 1500, ms: 120 }]);
});

test('a 60 ms frame is not a stall when the median is 30 ms', () => {
  const s = stallStats([30, 30, 60, 30, 30]);
  assert.equal(s.over50.count, 0);
  assert.equal(s.frozenMs, 0);
  assert.equal(s.smoothAfterMs, 0);
});

test('the list keeps the 20 longest stalls in time order', () => {
  const series = [];
  for (let i = 0; i < 30; i++) series.push(10, 10, 100 + i);
  const s = stallStats(series);
  assert.equal(s.over50.count, 30);
  assert.equal(s.list.length, 20);
  assert.equal(s.list[0].ms, 110);
  assert.ok(s.list.every((stall, i) => i === 0 || stall.atMs > s.list[i - 1].atMs));
});

test('abVerdict needs a significant and a large enough change', () => {
  const better = abVerdict([20, 21, 22, 23], [15, 16, 17, 18]);
  assert.equal(better.verdict, 'improved');
  assert.equal(better.aMedian, 21.5);
  assert.equal(better.bMedian, 16.5);
  close(better.diffPct, (-5 / 21.5) * 100);
  assert.equal(better.separated, true);
  close(better.p, 2 / 70);
  assert.deepEqual([better.n, better.wins, better.minEffect], [8, 16, 2]);
  assert.equal(abVerdict([15, 16, 17, 18], [20, 21, 22, 23]).verdict, 'regressed');
  assert.equal(abVerdict([15, 16, 17, 18], [20, 21, 22, 23], { lowerIsBetter: false }).verdict, 'improved');

  // One pair the wrong way: p = 4 / 70 with 4 + 4 runs.
  const overlapping = abVerdict([20, 21, 22, 23], [15, 16, 17, 20.5]);
  assert.equal(overlapping.verdict, 'within-noise');
  close(overlapping.p, 4 / 70);

  const tiny = abVerdict([100, 100.1, 100.2, 100.3], [99, 99.1, 99.2, 99.3]);
  assert.equal(tiny.separated, true);
  assert.equal(tiny.verdict, 'within-noise');
});

test('a same-build set raises the smallest effect that counts', () => {
  const a = [20, 20.2, 20.4, 20.6];
  const b = [19, 19.2, 19.4, 19.6];
  assert.equal(abVerdict(a, b).verdict, 'improved');
  const loose = abVerdict(a, b, { same: [20, 19, 21, 20] });
  assert.equal(loose.verdict, 'within-noise');
  close(loose.minEffect, 10);
  const rounds = Array.from({ length: 6 }, () => ({ offMs: 20, onMs: 19 }));
  assert.equal(roundsVerdict(rounds).verdict, 'improved');
  const noisy = roundsVerdict(rounds, { same: [{ offMs: 20, onMs: 21.6 }, { offMs: 20, onMs: 20 }] });
  assert.equal(noisy.verdict, 'within-noise');
  close(noisy.minEffect, 8);
});

test('the exact tests', () => {
  close(signTest(6, 0), 1 / 32);
  close(signTest(5, 1), 14 / 64);
  close(signTest(9, 1), 22 / 1024);
  assert.equal(signTest(0, 0), 1);
  close(rankSumTest([1, 2, 3, 4, 5], [6, 7, 8, 9, 10]), 2 / 252);
  assert.equal(rankSumTest([5, 5, 5, 5], [5, 5, 5, 5]), 1);
});

test('abVerdict from a zero baseline', () => {
  const v = abVerdict([0, 0, 0, 0], [80, 90, 85, 95]);
  assert.equal(v.verdict, 'regressed');
  assert.equal(v.diffPct, null);
  assert.equal(abVerdict([0, 0, 0, 0], [0, 0, 0, 0]).verdict, 'within-noise');
});

test('fewer than 4 + 4 runs never give a verdict', () => {
  const v = abVerdict([20, 21, 22], [10, 11, 12]);
  assert.equal(v.verdict, 'too-few-runs');
  assert.match(v.reason, /at least 4 \+ 4/);
  assert.equal(abVerdict([20], [20.1]).verdict, 'within-noise');
  assert.equal(abVerdict([20, 21, 22, 23, 24], [10, 11, 12]).verdict, 'too-few-runs');
});

test('roundsVerdict', () => {
  const rounds = (...pairs) => pairs.map(([offMs, onMs]) => ({ offMs, onMs }));
  const improved = roundsVerdict(rounds([20, 17], [21, 18], [20, 17], [20, 18], [22, 19], [20, 17]));
  assert.equal(improved.verdict, 'improved');
  assert.deepEqual([improved.wins, improved.n, improved.medianDiffMs], [6, 6, -3]);
  close(improved.p, 1 / 32);
  assert.equal(roundsVerdict(rounds([17, 20], [18, 21], [17, 20], [17, 20], [17, 20], [17, 20])).verdict, 'regressed');
  // One round against, of six.
  assert.equal(roundsVerdict(rounds([20, 17], [20, 17], [20, 21], [20, 17], [20, 17], [20, 17])).verdict, 'within-noise');
  // Wins every round by less than 2 %.
  assert.equal(roundsVerdict(rounds(...Array.from({ length: 6 }, () => [20, 19.9]))).verdict, 'within-noise');
  const few = roundsVerdict(rounds([20, 10], [20, 10], [20, 10], [20, 10], [20, 10]));
  assert.equal(few.verdict, 'within-noise');
  assert.match(few.reason, /at least 6/);
});

test('comparisons of one build with itself stay within noise', () => {
  let state = 12345;
  const random = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  // 20 ms frames with 5 % normal noise.
  const frame = () => 20 * (1 + 0.05 * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random()));
  const share = (verdictOf) => {
    let claimed = 0;
    for (let i = 0; i < 2000; i++) if (['improved', 'regressed'].includes(verdictOf())) claimed++;
    return claimed / 2000;
  };
  for (const count of [6, 8, 10]) {
    const rate = share(() => roundsVerdict(Array.from({ length: count }, () => ({ offMs: frame(), onMs: frame() }))).verdict);
    assert.ok(rate < 0.06, `${count} rounds: ${rate}`);
  }
  for (const count of [4, 5]) {
    const runs = () => Array.from({ length: count }, frame);
    const rate = share(() => abVerdict(runs(), runs()).verdict);
    assert.ok(rate < 0.06, `${count} + ${count} runs: ${rate}`);
  }
});
