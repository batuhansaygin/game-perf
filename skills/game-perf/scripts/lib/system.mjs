// The measuring conditions of this machine: CPU load, other processes, power and heat, and the verdict.
//
// UNTESTED: the Linux and Windows branches were written for those systems but run only on macOS.
// Windows reports power, heat and processes as unknown.

import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const BUSY_OK = 0.15;
export const BUSY_INTERLEAVED = 0.4;
const COMPETING_PCT = 20;

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/** Share of all CPU time that was not idle over the sample, 0 to 1. */
export async function cpuBusy(sampleMs) {
  const before = cpuTimes();
  await new Promise((resolve) => setTimeout(resolve, sampleMs));
  const after = cpuTimes();
  const total = after.total - before.total;
  return total > 0 ? Math.min(1, Math.max(0, 1 - (after.idle - before.idle) / total)) : null;
}

export function loadPerCore() {
  if (process.platform === 'win32') return null; // Windows has no load average
  return os.loadavg()[0] / os.cpus().length;
}

function run(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 4000, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout));
  });
}

export function parseProcesses(text, ownPids, minPct = COMPETING_PCT) {
  const found = [];
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\s+([\d.]+)\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const [, pid, pct, command] = match;
    const name = path.posix.basename(command);
    if (ownPids.includes(Number(pid)) || name === 'ps' || Number(pct) <= minPct) continue;
    found.push({ name, cpuPct: Number(pct) });
  }
  return found.sort((a, b) => b.cpuPct - a.cpuPct).slice(0, 8);
}

/** Other processes above 20 % of one core (name and share only), or null when it cannot be told. */
export async function competingProcesses() {
  if (process.platform === 'win32') return null;
  // On Linux `ps` reports the average over each process's lifetime, not the current share.
  const text = await run('ps', ['-A', '-o', 'pid=,pcpu=,comm=']);
  return text === null ? null : parseProcesses(text, [process.pid]);
}

const PRESSURE_NAMES = ['nominal', 'moderate', 'heavy', 'trapping', 'sleeping'];
const PRESSURE_LIMITS = 2; // heavy and worse: the system limits the processor and the GPU

/** `notifyutil -g com.apple.system.thermalpressurelevel` as { level, name }, or null. */
export function parseThermalPressure(text) {
  const match = /^\s*com\.apple\.system\.thermalpressurelevel\s+(\d+)\s*$/.exec(text ?? '');
  const level = match ? Number(match[1]) : null;
  return match && level < PRESSURE_NAMES.length ? { level, name: PRESSURE_NAMES[level] } : null;
}

/** `pressure` is a parsed thermal pressure or null; left out, the result has no `thermalPressure` field. */
export function parsePmset({ batt, general, therm, pressure }) {
  const source = /'Battery Power'/.test(batt ?? '') ? 'battery' : /'AC Power'/.test(batt ?? '') ? 'ac' : 'unknown';
  // "lowpowermode 1" or "powermode 1" is low power; "powermode 2" is high power.
  const low = /^\s*(?:lowpowermode|powermode)\s+(\d+)/m.exec(general ?? '');
  // Apple silicon never prints CPU_Speed_Limit: there only the thermal pressure tells of heat.
  const speed = /CPU_Speed_Limit\s*=\s*(\d+)/.exec(therm ?? '');
  const bySpeed = therm === null || therm === undefined ? null : speed ? Number(speed[1]) < 100 : false;
  const byPressure = pressure ? pressure.level >= PRESSURE_LIMITS : null;
  return {
    source,
    lowPowerMode: low ? low[1] === '1' : null,
    thermalLimited: bySpeed === null && byPressure === null ? null : Boolean(bySpeed || byPressure),
    cpuSpeedLimit: speed ? Number(speed[1]) : null,
    ...(pressure === undefined ? {} : { thermalPressure: pressure }),
  };
}

// Taken from the kernel's documentation (admin-guide/pm/cpufreq), not field-tested: cpuinfo_max_freq is
// what a policy's CPUs can run at, scaling_max_freq what they are allowed to. A lower allowance need not
// come from heat: a user or a power manager can set it too. So it is reported as a cap, not as heat.
/** True when any policy is capped, false when all were read and none is, else null. */
export function parseCpufreqLimit(policies) {
  const read = policies.map(({ scalingMax, cpuinfoMax }) => [parseInt(scalingMax, 10), parseInt(cpuinfoMax, 10)]);
  if (read.some(([allowed, possible]) => allowed < possible)) return true;
  return read.length && read.flat().every(Number.isFinite) ? false : null;
}

function unknownPower() {
  return {
    source: 'unknown', lowPowerMode: null, thermalLimited: null, cpuSpeedLimit: null, thermalPressure: null,
    frequencyCapped: null,
  };
}

/** `sys` is a parameter so that the tests can stand a tree of their own in for /sys. */
export async function linuxPower(sys = '/sys') {
  const state = unknownPower();
  const root = `${sys}/class/power_supply`;
  const read = async (file) => (await readFile(file, 'utf8').catch(() => '')).trim();
  for (const entry of await readdir(root).catch(() => [])) {
    const type = await read(`${root}/${entry}/type`);
    if (type === 'Mains' && (await read(`${root}/${entry}/online`)) === '1') state.source = 'ac';
    if (type === 'Battery' && (await read(`${root}/${entry}/status`)) === 'Discharging'
      && (await read(`${root}/${entry}/scope`)) !== 'Device') state.source = 'battery';
  }
  const profile = await read(`${sys}/firmware/acpi/platform_profile`);
  if (profile) state.lowPowerMode = profile === 'low-power';
  const cpufreq = `${sys}/devices/system/cpu/cpufreq`;
  const policies = [];
  for (const entry of await readdir(cpufreq).catch(() => [])) {
    if (!/^policy\d+$/.test(entry)) continue;
    policies.push({
      scalingMax: await read(`${cpufreq}/${entry}/scaling_max_freq`),
      cpuinfoMax: await read(`${cpufreq}/${entry}/cpuinfo_max_freq`),
    });
  }
  state.frequencyCapped = parseCpufreqLimit(policies);
  return state;
}

/** Best effort on every system; never throws. */
export async function powerState() {
  try {
    if (process.platform === 'darwin') {
      const [batt, general, therm, notify] = await Promise.all([
        run('pmset', ['-g', 'batt']), run('pmset', ['-g']), run('pmset', ['-g', 'therm']),
        run('notifyutil', ['-g', 'com.apple.system.thermalpressurelevel']),
      ]);
      const state = parsePmset({ batt, general, therm, pressure: parseThermalPressure(notify) });
      return { ...state, frequencyCapped: null };
    }
    if (process.platform === 'linux') return await linuxPower();
  } catch {
    // Reported as unknown.
  }
  return unknownPower();
}

/** The warning for a power source, mode, thermal pressure or frequency cap that changed, or null. What one reading could not tell is no change. */
export function powerChange(before, after) {
  const known = (value) => value !== undefined && value !== null && value !== 'unknown';
  const differs = (key) => known(before[key]) && known(after[key]) && before[key] !== after[key];
  const side = ({ source, lowPowerMode }) => `${source}${lowPowerMode ? ', low-power mode' : ''}`;
  const changes = [];
  if (differs('source') || differs('lowPowerMode')) {
    changes.push(`the power source or mode changed during the run (${side(before)} -> ${side(after)})`);
  }
  const [was, is] = [before.thermalPressure, after.thermalPressure];
  if (was && is && was.level !== is.level) {
    changes.push(`the thermal pressure changed during the run (${was.name} -> ${is.name})`);
  }
  if (differs('frequencyCapped')) {
    const cap = ({ frequencyCapped }) => (frequencyCapped ? 'on' : 'off');
    changes.push(`the processor's frequency cap changed during the run (${cap(before)} -> ${cap(after)})`);
  }
  return changes.length ? `${changes.join(' and ')}: its frame times mix two machines` : null;
}

/** The state to judge a whole run by: the worse of its two readings. */
export function worsePower(before, after) {
  if (!before || !after) return before || after;
  const both = (key) => [before[key], after[key]];
  const either = (key) => (both(key).includes(true) ? true : both(key).includes(false) ? false : null);
  const limits = both('cpuSpeedLimit').filter(Number.isFinite);
  return {
    source: ['battery', 'ac'].find((source) => both('source').includes(source)) ?? 'unknown',
    lowPowerMode: either('lowPowerMode'),
    thermalLimited: either('thermalLimited'),
    cpuSpeedLimit: limits.length ? Math.min(...limits) : null,
    thermalPressure: both('thermalPressure').filter(Boolean).sort((a, b) => b.level - a.level)[0] ?? null,
    frequencyCapped: either('frequencyCapped'),
  };
}

const RANK = { ok: 0, 'interleaved-only': 1, 'counts-only': 2 };

/** Lowers a verdict to `to` unless it is already worse, and adds the reason. */
export function lowerTiming(judged, to, reason) {
  if (RANK[to] > RANK[judged.timing]) judged.timing = to;
  judged.reasons.push(reason);
}

/** Whether milliseconds measured now can be trusted. `software` is null when the renderer is not known. */
export function verdict({ software = false, busy = null, power = null } = {}) {
  const judged = { timing: 'ok', reasons: [] };
  const lower = (to, reason) => lowerTiming(judged, to, reason);
  if (software === null) lower('interleaved-only', 'the renderer is unknown: it may be a software one');
  if (software) lower('counts-only', 'the renderer is a software one: milliseconds mean nothing');
  if (busy !== null && busy > BUSY_INTERLEAVED) {
    lower('counts-only', `the CPU is ${Math.round(busy * 100)} % busy (over ${BUSY_INTERLEAVED * 100} %)`);
  } else if (busy !== null && busy > BUSY_OK) {
    lower('interleaved-only', `the CPU is ${Math.round(busy * 100)} % busy (over ${BUSY_OK * 100} %)`);
  }
  if (power?.source === 'battery') lower('interleaved-only', 'running on battery');
  if (power?.lowPowerMode) lower('interleaved-only', 'low-power mode is on');
  const pressure = power?.thermalPressure;
  if (pressure?.level >= PRESSURE_LIMITS) {
    lower('interleaved-only', `thermal pressure is ${pressure.name}: the system limits the processor and the GPU`);
  } else if (power?.thermalLimited) lower('interleaved-only', 'the CPU is thermally limited');
  if (power?.frequencyCapped) {
    lower('interleaved-only', "the processor's frequency is capped below its maximum (heat, a power profile or a setting)");
  }
  return judged;
}
