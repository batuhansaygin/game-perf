import assert from 'node:assert/strict';
import test from 'node:test';
import { powerChange } from '../skills/game-perf/scripts/lib/system.mjs';

const reading = (source, lowPowerMode) => ({ source, lowPowerMode });
const warning = (sides) => `the power source or mode changed during the run (${sides}): its frame times mix two machines`;

test('a changed power source is reported', () => {
  assert.equal(powerChange(reading('battery', false), reading('ac', false)), warning('battery -> ac'));
});

test('a changed low-power mode is reported', () => {
  assert.equal(powerChange(reading('battery', true), reading('battery', false)), warning('battery, low-power mode -> battery'));
});

test('a reading that failed at the end is no change', () => {
  assert.equal(powerChange(reading('ac', false), reading('unknown', null)), null);
  assert.equal(powerChange(reading('ac', false), reading('ac', null)), null);
});

test('a mode change is reported where the source is unknown in both readings', () => {
  assert.equal(powerChange(reading('unknown', false), reading('unknown', true)), warning('unknown -> unknown, low-power mode'));
});

test('two identical readings are no change', () => {
  assert.equal(powerChange(reading('ac', false), reading('ac', false)), null);
});
