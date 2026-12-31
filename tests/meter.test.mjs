import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meterStats, meterWarning } from '../skills/game-perf/scripts/lib/stats.mjs';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const repeat = (value, count) => new Array(count).fill(value);

test('with a fine timer every loop is judged on its own', () => {
  const s = meterStats({ ms: [...repeat(0.2, 18), 0.3, 0.3], stepMs: 0.005, iterations: 60000 });
  assert.equal(s.loopsPerBlock, 1);
  assert.equal(s.count, 20);
  close(s.p05, 200);
  close(s.p50, 200);
  close(s.p95, 300);
  close(s.max, 300);
  close(s.spread, 1.5);
  close(s.timerStepUs, 5);
  assert.equal(s.iterations, 60000);
});

test('with a coarse timer blocks of loops are judged, so the steps of the clock are no spread', () => {
  // A steady 0.25 ms loop read through a 0.1 ms timer. Mean 0.25: (0.058 / 0.0125)^2 = 21.5, so 22 loops a block.
  const ms = Array.from({ length: 220 }, (_, i) => (i % 2 ? 0.3 : 0.2));
  const s = meterStats({ ms, stepMs: 0.1 });
  assert.equal(s.loopsPerBlock, 22);
  assert.equal(s.count, 220);
  close(s.p05, 250);
  close(s.p95, 250);
  close(s.max, 300);
  close(s.spread, 1);
  assert.equal(meterWarning(s), null);
});

test('a thread that slows down shows, one interruption does not', () => {
  const half = (low, high) => Array.from({ length: 220 }, (_, i) => (i % 2 ? high : low));
  const drift = meterStats({ ms: [...half(0.2, 0.3), ...half(0.3, 0.4)], stepMs: 0.1 });
  assert.ok(drift.spread > 1.3, String(drift.spread));
  assert.match(meterWarning(drift), /not reliable: the thread's own speed moved by a factor of 1\.\d\d /);

  const hit = half(0.2, 0.3);
  hit[50] = 12;
  const interrupted = meterStats({ ms: hit, stepMs: 0.1 });
  assert.ok(interrupted.spread < 1.05, String(interrupted.spread));
  close(interrupted.max, 12000);
});

test('too few loops give no spread, none give no figures', () => {
  const few = meterStats({ ms: repeat(0.25, 60), stepMs: 0.1 });
  assert.equal(few.spread, null);
  assert.equal(meterWarning(few), null);
  const none = meterStats({ ms: [], stepMs: null });
  assert.deepEqual([none.count, none.p50, none.max, none.spread, none.timerStepUs], [0, null, null, null, null]);
});

test('the warning starts above 1.25', () => {
  assert.equal(meterWarning({ spread: 1.25 }), null);
  assert.equal(meterWarning({ spread: null }), null);
  assert.equal(meterWarning(undefined), null);
  assert.match(meterWarning({ spread: 1.26 }), /1\.26/);
});
