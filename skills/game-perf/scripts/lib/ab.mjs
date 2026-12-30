// Interleaved comparison of two states inside one page: slices in the order off, on, on, off, so that
// both states meet the same disturbance. The switching and recording are handed in, so that the
// arithmetic can be tested without a browser.

import { median, roundsVerdict } from './stats.mjs';

export const SETTLE_FRAMES = 20;
const ORDER = ['off', 'on', 'on', 'off'];
const COMMON_HZ = [60, 90, 120, 144];

const middle = (values) => median(values.filter(Number.isFinite));

/** The figures of one state in one round, from the captures of its slices. */
function state(captures) {
  // The first interval of a slice can still carry the cost of starting the recording.
  const intervals = captures.flatMap((c) => c.intervals.slice(1));
  const all = (key) => captures.flatMap((c) => c[key] ?? []);
  return {
    ms: middle(intervals),
    counts: {
      frames: captures.reduce((total, c) => total + c.frames.length, 0),
      drawCalls: middle(all('drawCalls')),
      triangles: middle(all('triangles')),
      scriptMs: middle(all('cbMs')),
      programsLinked: captures.reduce((total, c) => total + (c.totals?.programsLinked ?? 0), 0),
    },
  };
}

/** `slices` maps 'off' and 'on' to the captures of their slices in one round. */
export function summarizeRound(slices) {
  const off = state(slices.off);
  const on = state(slices.on);
  return { offMs: off.ms, onMs: on.ms, off: off.counts, on: on.counts };
}

/**
 * Whether both states take the same whole number of display refreshes per frame: then a difference
 * between them cannot show. Without a measured refresh time, the common rates are tried.
 */
export function isCapped(offMs, onMs, refreshMs) {
  if (!Number.isFinite(offMs) || !Number.isFinite(onMs)) return false;
  const at = (ms, interval, most) => {
    const k = Math.round(ms / interval);
    return k >= 1 && k <= most && Math.abs(ms - k * interval) <= 0.05 * interval ? k : null;
  };
  const tried = refreshMs ? [[refreshMs, 4]] : COMMON_HZ.map((hz) => [1000 / hz, 1]);
  return tried.some(([interval, most]) => {
    const k = at(offMs, interval, most);
    return k !== null && k === at(onMs, interval, most);
  });
}

/**
 * Runs the rounds. `slice(state)` switches to 'off' or 'on', lets the page settle and returns the
 * capture of the recorded frames.
 */
export async function runRounds(slice, count) {
  const rounds = [];
  for (let i = 0; i < count; i++) {
    const slices = { off: [], on: [] };
    for (const which of ORDER) slices[which].push(await slice(which));
    rounds.push(summarizeRound(slices));
  }
  return rounds;
}

/** `capped` is null when the display's refresh rate is not known (an attached browser). */
export function summarize(rounds, { refreshMs = null, uncapped = false, refreshUnknown = false } = {}) {
  const { offMedian, onMedian, medianDiffMs, diffPct, wins, losses } = roundsVerdict(rounds);
  return {
    offMedian,
    onMedian,
    medianDiffMs,
    diffPct,
    wins,
    losses,
    capped: refreshUnknown ? null : !uncapped && isCapped(offMedian, onMedian, refreshMs),
    rounds,
  };
}

/** A part's cost from rounds where off = hidden and on = shown. */
export function partCost(name, rounds, options) {
  const { medianDiffMs, capped } = summarize(rounds, options);
  return {
    name,
    costMs: medianDiffMs,
    drawCalls: middle(rounds.map((r) => r.on.drawCalls - r.off.drawCalls)),
    triangles: middle(rounds.map((r) => r.on.triangles - r.off.triangles)),
    capped,
    rounds,
  };
}
