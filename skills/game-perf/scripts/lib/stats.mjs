// Frame-time statistics and A/B verdicts. No dependencies, no input or output.

const STALL_MS = 50;
const STALL_OVER_MEDIAN = 3;
const LONG_STALL_MS = 250;
const LIST_LENGTH = 20;
const METER_NOISE = 0.05; // the share of a block's mean that the timer's steps may still move
const METER_BLOCKS = 5; // fewer blocks than this say nothing about a spread
const METER_SPREAD_LIMIT = 1.25;

const finite = (values) => Array.from(values ?? []).filter((v) => Number.isFinite(v) && v >= 0);
const sortedCopy = (values) => Array.from(values).sort((a, b) => a - b);
const sum = (values) => values.reduce((total, v) => total + v, 0);
const mean = (values) => sum(values) / values.length;

/** Percentile (0 to 100) of an ascending array, with linear interpolation. Null when empty. */
export function percentile(sortedAscending, p) {
  const n = sortedAscending.length;
  if (n === 0) return null;
  const rank = (Math.min(100, Math.max(0, p)) / 100) * (n - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  return sortedAscending[low] + (sortedAscending[high] - sortedAscending[low]) * (rank - low);
}

export function median(values) {
  return percentile(sortedCopy(values), 50);
}

/** Frame rate of the slowest `1 / divisor` of the frames, at least one frame. */
function lowFps(sorted, divisor) {
  const count = Math.max(1, Math.floor(sorted.length / divisor));
  const slowest = mean(sorted.slice(sorted.length - count));
  return slowest > 0 ? 1000 / slowest : null;
}

export function frameStats(intervalsMs) {
  const sorted = sortedCopy(finite(intervalsMs));
  if (sorted.length === 0) {
    return {
      count: 0, fps: null, mean: null, p50: null, p90: null, p95: null, p99: null, max: null,
      low1pct: null, low01pct: null,
    };
  }
  const average = mean(sorted);
  return {
    count: sorted.length,
    fps: average > 0 ? 1000 / average : null,
    mean: average,
    p50: percentile(sorted, 50),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1],
    low1pct: lowFps(sorted, 100),
    low01pct: lowFps(sorted, 1000),
  };
}

/**
 * A stall is an interval longer than both 50 ms and three times the median of the series.
 * `startMs` is the time at which the first interval began.
 */
export function stallStats(intervalsMs, startMs = 0) {
  const intervals = finite(intervalsMs);
  const usual = median(intervals) ?? 0;
  const threshold = Math.max(STALL_MS, STALL_OVER_MEDIAN * usual);
  const stalls = [];
  let atMs = startMs;
  let smoothAfterMs = startMs;
  for (const ms of intervals) {
    if (ms > threshold) {
      stalls.push({ atMs, ms });
      if (ms > LONG_STALL_MS) smoothAfterMs = atMs + ms;
    }
    atMs += ms;
  }
  const over = (limit) => {
    const hit = stalls.filter((s) => s.ms > limit);
    return { count: hit.length, totalMs: sum(hit.map((s) => s.ms)) };
  };
  return {
    over50: over(0),
    over100: over(100),
    over250: over(LONG_STALL_MS),
    longestMs: stalls.reduce((longest, s) => Math.max(longest, s.ms), 0),
    frozenMs: sum(stalls.map((s) => s.ms - usual)),
    smoothAfterMs,
    list: [...stalls].sort((a, b) => b.ms - a.ms).slice(0, LIST_LENGTH).sort((a, b) => a.atMs - b.atMs),
  };
}

/** Change from `from` to `to` in percent; null when `from` is zero and `to` is not. */
function changePct(from, to) {
  if (from === to) return 0;
  return from ? ((to - from) / Math.abs(from)) * 100 : null;
}

const SIGNIFICANT = 0.05;
const RUNS_PER_SIDE = 4;
const ROUNDS_NEEDED = 6; // with 5 the smallest possible p of the sign test is 0.0625

/** Exact two-sided sign test: the chance of a split at least this uneven from a fair coin. */
export function signTest(wins, losses) {
  const n = wins + losses;
  if (n === 0) return 1;
  let tail = 0;
  let choose = 1;
  for (let i = 0; i <= Math.min(wins, losses); i++) {
    tail += choose;
    choose = (choose * (n - i)) / (i + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}

/** Exact two-sided permutation rank-sum test of two small groups; tied values share their ranks. */
export function rankSumTest(aValues, bValues) {
  const all = [...aValues.map((v) => [v, true]), ...bValues.map((v) => [v, false])].sort((x, y) => x[0] - y[0]);
  // Twice the mid-rank, so that every rank is a whole number.
  const ranks = [];
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j + 1 < all.length && all[j + 1][0] === all[i][0]) j++;
    for (let k = i; k <= j; k++) ranks[k] = i + j + 2;
    i = j + 1;
  }
  const size = aValues.length;
  const observed = sum(ranks.filter((_, i) => all[i][1]));
  // ways[k]: rank sum -> how many groups of k of the values have it.
  const ways = Array.from({ length: size + 1 }, () => new Map());
  ways[0].set(0, 1);
  for (const rank of ranks) {
    for (let k = size; k > 0; k--) {
      for (const [total, count] of ways[k - 1]) ways[k].set(total + rank, (ways[k].get(total + rank) ?? 0) + count);
    }
  }
  const expected = size * (ranks.length + 1);
  const distance = Math.abs(observed - expected);
  let groups = 0;
  let extreme = 0;
  for (const [total, count] of ways[size]) {
    groups += count;
    if (Math.abs(total - expected) >= distance) extreme += count;
  }
  return groups ? extreme / groups : 1;
}

/** How far runs of one unchanged build lie apart, in percent of their median. */
export function spreadPct(values) {
  const sorted = sortedCopy(Array.from(values ?? []).filter(Number.isFinite));
  if (sorted.length < 2) return 0;
  const range = sorted[sorted.length - 1] - sorted[0];
  const middle = Math.abs(percentile(sorted, 50));
  if (range === 0) return 0;
  return middle ? (range / middle) * 100 : Infinity;
}

/**
 * Compares two groups of separate runs of one metric. `diffPct` is B relative to A, with its sign.
 * A verdict needs p <= 0.05 and a median change of at least `minEffect` percent: `minEffectPct`, or
 * the spread of the runs in `same` (one unchanged build) where that is larger.
 */
export function abVerdict(aValues, bValues, { minEffectPct = 2, lowerIsBetter = true, same } = {}) {
  const a = Array.from(aValues).filter(Number.isFinite);
  const b = Array.from(bValues).filter(Number.isFinite);
  const aMedian = median(a);
  const bMedian = median(b);
  const result = {
    verdict: 'within-noise', aMedian, bMedian, diffPct: null, separated: false, p: null, n: a.length + b.length, wins: 0,
    minEffect: Math.max(minEffectPct, spreadPct(same)),
  };
  if (a.length === 0 || b.length === 0) {
    result.reason = 'no values on one side';
    return result;
  }
  result.diffPct = changePct(aMedian, bMedian);
  // Flip the sign for "higher is better", so that lower is always better below.
  const sign = lowerIsBetter ? 1 : -1;
  const as = a.map((v) => v * sign);
  const bs = b.map((v) => v * sign);
  result.separated = Math.max(...bs) < Math.min(...as) || Math.min(...bs) > Math.max(...as);
  // Pairs of one run of each side in which B is the better one; a tie counts half.
  result.wins = sum(bs.map((y) => sum(as.map((x) => (y < x ? 1 : y === x ? 0.5 : 0)))));
  const change = (bMedian - aMedian) * sign;
  const bigEnough = change !== 0 && (result.diffPct === null || Math.abs(result.diffPct) >= result.minEffect);
  if (a.length < RUNS_PER_SIDE || b.length < RUNS_PER_SIDE) {
    if (bigEnough) result.verdict = 'too-few-runs';
    result.reason = `${a.length} + ${b.length} runs cannot prove a difference: at least ${RUNS_PER_SIDE} + ${RUNS_PER_SIDE} are needed`;
    return result;
  }
  result.p = rankSumTest(a, b);
  if (result.p <= SIGNIFICANT && bigEnough) result.verdict = change < 0 ? 'improved' : 'regressed';
  return result;
}

/**
 * Verdict for interleaved rounds `[{ offMs, onMs }]`, frame times where lower is better.
 * `medianDiffMs` is the median of (on - off): negative means the on state is faster. A verdict needs
 * p <= 0.05 in the sign test of the rounds and a median difference of at least `minEffect` percent:
 * `minEffectPct`, or the largest difference seen in the rounds of `same` (both states one build).
 */
export function roundsVerdict(rounds, { minEffectPct = 2, same } = {}) {
  const usable = (list) => Array.from(list ?? []).filter((r) => Number.isFinite(r?.offMs) && Number.isFinite(r?.onMs));
  const used = usable(rounds);
  const offMedian = median(used.map((r) => r.offMs));
  const onMedian = median(used.map((r) => r.onMs));
  const medianDiffMs = median(used.map((r) => r.onMs - r.offMs));
  const wins = used.filter((r) => r.onMs < r.offMs).length;
  const losses = used.filter((r) => r.onMs > r.offMs).length;
  const spread = Math.max(0, ...usable(same).map((r) => (r.offMs ? (Math.abs(r.onMs - r.offMs) / r.offMs) * 100 : 0)));
  const result = {
    verdict: 'within-noise',
    rounds: used.length,
    wins,
    losses,
    offMedian,
    onMedian,
    medianDiffMs,
    diffPct: offMedian ? (medianDiffMs / offMedian) * 100 : null,
    p: null,
    n: wins + losses,
    minEffect: Math.max(minEffectPct, spread),
  };
  if (result.n < ROUNDS_NEEDED) {
    result.reason = `${result.n} rounds that differ cannot reach p <= 0.05: at least ${ROUNDS_NEEDED} are needed`;
    return result;
  }
  result.p = signTest(wins, losses);
  const enough = medianDiffMs !== 0 && Math.abs(medianDiffMs) >= (result.minEffect / 100) * offMedian;
  if (result.p <= SIGNIFICANT && enough) result.verdict = medianDiffMs < 0 ? 'improved' : 'regressed';
  return result;
}

/**
 * The runs of the speed meter's loop. A coarse timer reads a 0.2 ms loop as 100, 200 or 300 us whatever it
 * took. It rounds at random thresholds, so over k loops in a row the error of the mean is about
 * 0.58 step / sqrt(k): k is chosen to make that 5 % of a loop, and median, p05 and p95 are those of the
 * means of blocks of k loops (without the longest and shortest of each, so that one interruption is not
 * read as a slower thread). `max` is the longest single loop. All in microseconds; `spread` = p95 / p05,
 * null with too few blocks.
 */
export function meterStats({ ms, stepMs = null, iterations = null }) {
  const samples = finite(ms);
  const average = samples.length ? mean(samples) : 0;
  const perBlock = stepMs > 0 && average > 0 ? Math.max(1, Math.ceil(((0.58 * stepMs) / (METER_NOISE * average)) ** 2)) : 1;
  const blocks = [];
  for (let i = 0; i + perBlock <= samples.length; i += perBlock) {
    const block = sortedCopy(samples.slice(i, i + perBlock));
    blocks.push(mean(block.length >= 5 ? block.slice(1, -1) : block));
  }
  const sorted = sortedCopy(blocks);
  const us = (value) => (value === null ? null : value * 1000);
  const p05 = us(percentile(sorted, 5));
  const p95 = us(percentile(sorted, 95));
  return {
    count: samples.length,
    p05,
    p50: us(percentile(sorted, 50)),
    p95,
    max: samples.length ? us(samples.reduce((longest, v) => Math.max(longest, v), 0)) : null,
    spread: blocks.length >= METER_BLOCKS && p05 > 0 ? p95 / p05 : null,
    loopsPerBlock: perBlock,
    timerStepUs: stepMs === null ? null : stepMs * 1000,
    iterations,
  };
}

/** What to say when the meter shows that the thread's speed moved, else null. */
export function meterWarning(meter) {
  if (!(meter?.spread > METER_SPREAD_LIMIT)) return null;
  return `main-thread milliseconds of this run are not reliable: the thread's own speed moved by a factor of ${meter.spread.toFixed(2)} `
    + `(frames.meterUs.spread, limit ${METER_SPREAD_LIMIT}): read counts, or repeat on a calm machine`;
}
