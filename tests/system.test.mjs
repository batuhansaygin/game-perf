import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  linuxPower, parseCpufreqLimit, parsePmset, parseThermalPressure, powerChange, verdict, worsePower,
} from '../skills/game-perf/scripts/lib/system.mjs';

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

const notify = (level) => `com.apple.system.thermalpressurelevel ${level}\n`;
const pressure = (level) => parseThermalPressure(notify(level));

test('each thermal pressure level has its name', () => {
  ['nominal', 'moderate', 'heavy', 'trapping', 'sleeping'].forEach((name, level) => {
    assert.deepEqual(pressure(level), { level, name });
  });
  assert.deepEqual(parseThermalPressure('  \n com.apple.system.thermalpressurelevel   2  \n\n'), { level: 2, name: 'heavy' });
});

test('a thermal pressure that cannot be read is null', () => {
  for (const text of [null, undefined, '', 'notifyutil: not found', 'com.apple.system.thermalpressurelevel', notify(7), notify(-1)]) {
    assert.equal(parseThermalPressure(text), null, String(text));
  }
});

test('either the thermal pressure or the speed limit makes a machine thermally limited', () => {
  const quiet = 'Note: No thermal warning level has been recorded';
  const slowed = 'CPU_Speed_Limit \t= 70\n';
  const limited = (therm, level) => parsePmset({ therm, pressure: level === null ? null : pressure(level) }).thermalLimited;
  assert.equal(limited(quiet, 2), true);
  assert.equal(limited(null, 3), true);
  assert.equal(limited(slowed, 0), true);
  assert.equal(limited(slowed, null), true);
  assert.equal(limited(quiet, 1), false);
  assert.equal(limited(quiet, null), false);
  assert.equal(limited(null, 0), false);
  assert.equal(limited(null, null), null);
  assert.deepEqual(parsePmset({ therm: quiet, pressure: pressure(2) }).thermalPressure, { level: 2, name: 'heavy' });
  assert.equal(parsePmset({ therm: quiet, pressure: null }).thermalPressure, null);
});

test('a capped cpufreq policy is a cap, and an unread one is not "no cap"', () => {
  const policy = (scalingMax, cpuinfoMax) => ({ scalingMax, cpuinfoMax });
  const full = policy('3600000', '3600000');
  assert.equal(parseCpufreqLimit([full, full]), false);
  assert.equal(parseCpufreqLimit([full, policy('2000000', '3600000')]), true);
  assert.equal(parseCpufreqLimit([policy('', ''), policy('2000000', '3600000')]), true);
  assert.equal(parseCpufreqLimit([full, policy('', '3600000')]), null);
  assert.equal(parseCpufreqLimit([policy('3600000', '')]), null);
  assert.equal(parseCpufreqLimit([]), null);
});

test('a changed thermal pressure is reported, alone or with the power', () => {
  const at = (source, level) => ({ source, lowPowerMode: false, thermalPressure: level === null ? null : pressure(level) });
  const heat = 'the thermal pressure changed during the run (moderate -> heavy)';
  const end = ': its frame times mix two machines';
  assert.equal(powerChange(at('ac', 1), at('ac', 2)), `${heat}${end}`);
  assert.equal(powerChange(at('battery', 1), at('ac', 1)), warning('battery -> ac'));
  assert.equal(powerChange(at('battery', 1), at('ac', 2)),
    `the power source or mode changed during the run (battery -> ac) and ${heat}${end}`);
  assert.match(powerChange(at('ac', 0), at('ac', 2)), /\(nominal -> heavy\)/);
  assert.equal(powerChange(at('ac', null), at('ac', 2)), null);
  assert.equal(powerChange(at('ac', 2), at('ac', null)), null);
});

test('heavy thermal pressure lowers the verdict, moderate does not', () => {
  const judged = (thermalLimited, level) => verdict({ busy: 0, power: { thermalLimited, thermalPressure: pressure(level) } });
  const reason = (name) => `thermal pressure is ${name}: the system limits the processor and the GPU`;
  assert.deepEqual(judged(true, 2), { timing: 'interleaved-only', reasons: [reason('heavy')] });
  assert.deepEqual(judged(true, 4), { timing: 'interleaved-only', reasons: [reason('sleeping')] });
  assert.deepEqual(judged(false, 1), { timing: 'ok', reasons: [] });
  assert.deepEqual(judged(true, 1), { timing: 'interleaved-only', reasons: ['the CPU is thermally limited'] });
});

const capReason = "the processor's frequency is capped below its maximum (heat, a power profile or a setting)";

test('a Linux frequency cap is reported as a cap, not as heat', async (t) => {
  const sys = await mkdtemp(path.join(os.tmpdir(), 'game-perf-test-'));
  t.after(() => rm(sys, { recursive: true, force: true }));
  const policy = path.join(sys, 'devices/system/cpu/cpufreq/policy0');
  await mkdir(policy, { recursive: true });
  await writeFile(path.join(policy, 'scaling_max_freq'), '2000000\n');
  await writeFile(path.join(policy, 'cpuinfo_max_freq'), '3600000\n');
  const power = await linuxPower(sys);
  assert.equal(power.frequencyCapped, true);
  assert.equal(power.thermalLimited, null);
  assert.deepEqual(verdict({ busy: 0, power }), { timing: 'interleaved-only', reasons: [capReason] });
  assert.equal((await linuxPower(path.join(sys, 'missing'))).frequencyCapped, null);
});

test('a changed frequency cap is reported, alone or with the rest', () => {
  const at = (source, frequencyCapped) => ({ source, lowPowerMode: null, frequencyCapped });
  const cap = (sides) => `the processor's frequency cap changed during the run (${sides})`;
  const end = ': its frame times mix two machines';
  assert.equal(powerChange(at('ac', false), at('ac', true)), `${cap('off -> on')}${end}`);
  assert.equal(powerChange(at('ac', true), at('ac', false)), `${cap('on -> off')}${end}`);
  assert.equal(powerChange(at('battery', false), at('ac', true)),
    `the power source or mode changed during the run (battery -> ac) and ${cap('off -> on')}${end}`);
  assert.equal(powerChange(at('ac', null), at('ac', true)), null);
  assert.equal(powerChange(at('ac', true), at('ac', null)), null);
});

test('the worse of two readings, field by field', () => {
  const worse = (key, a, b) => worsePower({ [key]: a }, { [key]: b })[key];
  for (const key of ['lowPowerMode', 'thermalLimited', 'frequencyCapped']) {
    for (const [a, b, expected] of [[false, true, true], [true, null, true], [null, true, true], [false, false, false],
      [false, null, false], [null, false, false], [null, null, null], [undefined, undefined, null]]) {
      assert.equal(worse(key, a, b), expected, `${key} ${a} ${b}`);
    }
  }
  for (const [a, b, expected] of [['ac', 'battery', 'battery'], ['battery', 'unknown', 'battery'],
    ['unknown', 'ac', 'ac'], ['ac', 'unknown', 'ac'], ['unknown', 'unknown', 'unknown']]) {
    assert.equal(worse('source', a, b), expected, `${a} ${b}`);
  }
  assert.equal(worse('cpuSpeedLimit', 100, 70), 70);
  assert.equal(worse('cpuSpeedLimit', null, 80), 80);
  assert.equal(worse('cpuSpeedLimit', 80, null), 80);
  assert.equal(worse('cpuSpeedLimit', null, null), null);
  assert.deepEqual(worse('thermalPressure', pressure(1), pressure(2)), pressure(2));
  assert.deepEqual(worse('thermalPressure', pressure(3), pressure(0)), pressure(3));
  assert.deepEqual(worse('thermalPressure', null, pressure(0)), pressure(0));
  assert.deepEqual(worse('thermalPressure', pressure(1), null), pressure(1));
  assert.equal(worse('thermalPressure', null, null), null);
});

test('one missing reading leaves the other as it is', () => {
  const state = { source: 'ac' };
  for (const missing of [null, undefined]) {
    assert.equal(worsePower(state, missing), state);
    assert.equal(worsePower(missing, state), state);
  }
});

test('a run that only ends worse is judged by its end', () => {
  const calm = parsePmset({ batt: "'AC Power'", general: '', therm: '', pressure: pressure(0) });
  const hot = parsePmset({ batt: "'AC Power'", general: '', therm: '', pressure: pressure(2) });
  const unplugged = parsePmset({ batt: "'Battery Power'", general: '', therm: '', pressure: pressure(0) });
  assert.deepEqual(verdict({ busy: 0, power: worsePower(calm, hot) }), {
    timing: 'interleaved-only', reasons: ['thermal pressure is heavy: the system limits the processor and the GPU'],
  });
  assert.deepEqual(verdict({ busy: 0, power: worsePower(calm, unplugged) }),
    { timing: 'interleaved-only', reasons: ['running on battery'] });
});
