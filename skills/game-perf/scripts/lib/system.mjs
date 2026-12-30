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

export function parsePmset({ batt, general, therm }) {
  const source = /'Battery Power'/.test(batt ?? '') ? 'battery' : /'AC Power'/.test(batt ?? '') ? 'ac' : 'unknown';
  // "lowpowermode 1" or "powermode 1" is low power; "powermode 2" is high power.
  const low = /^\s*(?:lowpowermode|powermode)\s+(\d+)/m.exec(general ?? '');
  const speed = /CPU_Speed_Limit\s*=\s*(\d+)/.exec(therm ?? '');
  return {
    source,
    lowPowerMode: low ? low[1] === '1' : null,
    thermalLimited: therm === null || therm === undefined ? null : speed ? Number(speed[1]) < 100 : false,
    cpuSpeedLimit: speed ? Number(speed[1]) : null,
  };
}

async function linuxPower() {
  const state = { source: 'unknown', lowPowerMode: null, thermalLimited: null, cpuSpeedLimit: null };
  const root = '/sys/class/power_supply';
  const read = async (file) => (await readFile(file, 'utf8').catch(() => '')).trim();
  for (const entry of await readdir(root).catch(() => [])) {
    const type = await read(`${root}/${entry}/type`);
    if (type === 'Mains' && (await read(`${root}/${entry}/online`)) === '1') state.source = 'ac';
    if (type === 'Battery' && (await read(`${root}/${entry}/status`)) === 'Discharging'
      && (await read(`${root}/${entry}/scope`)) !== 'Device') state.source = 'battery';
  }
  const profile = await read('/sys/firmware/acpi/platform_profile');
  if (profile) state.lowPowerMode = profile === 'low-power';
  return state;
}

/** Best effort on every system; never throws. */
export async function powerState() {
  const unknown = { source: 'unknown', lowPowerMode: null, thermalLimited: null, cpuSpeedLimit: null };
  try {
    if (process.platform === 'darwin') {
      const [batt, general, therm] = await Promise.all([
        run('pmset', ['-g', 'batt']), run('pmset', ['-g']), run('pmset', ['-g', 'therm']),
      ]);
      return parsePmset({ batt, general, therm });
    }
    if (process.platform === 'linux') return await linuxPower();
  } catch {
    // Reported as unknown.
  }
  return unknown;
}

/** The warning for a power source or mode that changed, or null. What one reading could not tell is no change. */
export function powerChange(before, after) {
  const known = (value) => value !== undefined && value !== null && value !== 'unknown';
  const differs = (key) => known(before[key]) && known(after[key]) && before[key] !== after[key];
  if (!differs('source') && !differs('lowPowerMode')) return null;
  const side = ({ source, lowPowerMode }) => `${source}${lowPowerMode ? ', low-power mode' : ''}`;
  return `the power source or mode changed during the run (${side(before)} -> ${side(after)}): its frame times mix two machines`;
}

const RANK = { ok: 0, 'interleaved-only': 1, 'counts-only': 2 };

/** Whether milliseconds measured now can be trusted. */
/** Lowers a verdict to `to` unless it is already worse, and adds the reason. */
export function lowerTiming(judged, to, reason) {
  if (RANK[to] > RANK[judged.timing]) judged.timing = to;
  judged.reasons.push(reason);
}

/** `software` is null when the renderer is not known. */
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
  if (power?.thermalLimited) lower('interleaved-only', 'the CPU is thermally limited');
  return judged;
}
