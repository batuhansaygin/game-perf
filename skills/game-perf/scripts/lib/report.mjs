// Turns the raw capture of hooks.js into the output shape of the tools. Times become milliseconds
// from the start of the phase.

import { frameStats, meterStats, percentile, stallStats } from './stats.mjs';

const GC_DROP_BYTES = 8 * 1024 * 1024;
const LONG_OVERLAP_MS = 25;

function spread(values, percentiles = [50]) {
  const sorted = [...(values ?? [])].sort((a, b) => a - b);
  return {
    ...Object.fromEntries(percentiles.map((p) => [`p${p}`, percentile(sorted, p)])),
    max: sorted.length ? sorted[sorted.length - 1] : null,
  };
}

const scriptsOf = (frame) => [...frame.scripts]
  .sort((a, b) => b.duration - a.duration)
  .slice(0, 5)
  .map((s) => ({ url: s.sourceURL, function: s.sourceFunctionName, invoker: s.invoker, ms: s.duration }));

function heapDrop(samples, start, end) {
  let from = 0;
  while (from + 1 < samples.length && samples[from + 1][0] <= start) from++;
  let drop = 0;
  for (let i = from + 1; i < samples.length; i++) {
    drop = Math.max(drop, samples[i - 1][1] - samples[i][1]);
    if (samples[i][0] >= end) break;
  }
  return drop;
}

/** What happened inside the span [start, end] of page time. */
export function stallCauses(capture, start, end) {
  const causes = [];
  let programs = 0;
  let duringDraw = 0;
  let blockingMs = 0;
  let textureBytes = 0;
  let bufferBytes = 0;
  for (const event of capture.events) {
    if (event.at < start || event.at > end) continue;
    if (event.type === 'link') {
      programs++;
      if (event.drawsBefore > 0) duringDraw++;
    } else if (event.type === 'block') blockingMs += event.ms;
    else if (event.type === 'tex') textureBytes += event.bytes;
    else if (event.type === 'buf') bufferBytes += event.bytes;
    else if (event.type === 'ctxlost') causes.push({ kind: 'contextLost' });
  }
  if (programs) causes.push({ kind: 'programsLinked', count: programs, duringDraw });
  if (blockingMs) causes.push({ kind: 'blockingQueries', ms: blockingMs });
  if (textureBytes || bufferBytes) causes.push({ kind: 'uploads', textureBytes, bufferBytes });

  const overlaps = (item) => Math.min(end, item.startTime + item.duration) - Math.max(start, item.startTime) >= LONG_OVERLAP_MS;
  const frames = capture.longFrames.filter(overlaps);
  for (const frame of frames) causes.push({ kind: 'longAnimationFrame', ms: frame.duration, scripts: scriptsOf(frame) });
  // A long task names no script; it is listed when no long animation frame explains the span.
  if (!frames.length) {
    for (const task of capture.longTasks.filter(overlaps)) causes.push({ kind: 'longTask', ms: task.duration });
  }
  const droppedBytes = heapDrop(capture.heap, start, end);
  if (droppedBytes > GC_DROP_BYTES) causes.push({ kind: 'gcSuspected', droppedBytes });
  return causes;
}

// `openAtEnd` ({ start, ms }) is a frame that had not come when the phase was closed: it counts as a
// stall of at least that length.
function stalls(capture, openAtEnd) {
  const { startTime } = capture;
  const intervals = openAtEnd ? [...capture.intervals, openAtEnd.ms] : capture.intervals;
  const intervalStarts = openAtEnd ? [...capture.intervalStarts, openAtEnd.start] : capture.intervalStarts;
  const result = stallStats(intervals);
  // stallStats counts time as the sum of the intervals; idle gaps are not in that sum, so each
  // stall is mapped back to its interval and given its real time.
  const starting = new Map();
  const ending = new Map();
  let sum = 0;
  intervals.forEach((ms, i) => {
    if (!Number.isFinite(ms) || ms < 0) return; // stallStats leaves these out of its sum
    starting.set(sum, i);
    ending.set(sum + ms, i);
    sum += ms;
  });
  result.list = result.list.map(({ atMs, ms }) => {
    const start = intervalStarts[starting.get(atMs)];
    const open = openAtEnd && start === openAtEnd.start ? { open: true } : {};
    return { atMs: Math.max(0, start - startTime), ms, ...open, causes: stallCauses(capture, start, start + ms) };
  });
  if (result.over250.count) {
    const i = ending.get(result.smoothAfterMs);
    result.smoothAfterMs = intervalStarts[i] + intervals[i] - startTime;
  }
  return result;
}

function heap(samples) {
  if (!samples.length) return null;
  const values = samples.map(([, bytes]) => bytes);
  const span = samples[samples.length - 1][0] - samples[0][0];
  let growthPerMin = null;
  if (samples.length > 2 && span >= 1000) {
    // Least-squares slope: the two end points alone would follow the garbage collector's sawtooth.
    const meanT = samples.reduce((total, [t]) => total + t, 0) / samples.length;
    const meanV = values.reduce((total, v) => total + v, 0) / values.length;
    let top = 0;
    let bottom = 0;
    for (const [t, v] of samples) {
      top += (t - meanT) * (v - meanV);
      bottom += (t - meanT) ** 2;
    }
    growthPerMin = bottom > 0 ? Math.round((top / bottom) * 60000) : null;
  }
  return {
    start: values[0],
    end: values[values.length - 1],
    peak: values.reduce((peak, v) => Math.max(peak, v), 0),
    growthPerMin,
  };
}

const TOP_SIZES = 10;
const TOP_SITES = 10;

// [width, height, count] entries of the capture into the totals and the sizes that hold most pixels.
function canvasSizes(entries = []) {
  const pixelsOf = ([width, height, count]) => width * height * count;
  return {
    count: entries.reduce((total, [, , count]) => total + count, 0),
    pixels: entries.reduce((total, entry) => total + pixelsOf(entry), 0),
    bySize: [...entries]
      .sort((a, b) => pixelsOf(b) - pixelsOf(a) || b[2] - a[2])
      .slice(0, TOP_SIZES)
      .map(([width, height, count]) => ({ width, height, count })),
  };
}

function contexts(capture) {
  const isWebGl = ({ type }) => /^(experimental-)?webgl2?$/.test(type);
  const list = capture.contexts ?? [];
  const created = canvasSizes(capture.canvas2d?.created);
  return {
    webgl: list.filter(isWebGl),
    canvas2d: {
      ...canvasSizes(capture.canvas2d?.alive),
      // The count goes on where the list of sizes is capped.
      created: { ...created, count: capture.canvas2d?.createdCount ?? created.count },
    },
    other: list.filter((context) => !isWebGl(context)),
  };
}

/** The call sites of --stacks: the largest ten of each kind, by bytes, then time, then calls. */
export function topSites(capture) {
  const frames = capture.frames.length;
  const kinds = new Map();
  for (const site of capture.sites ?? []) {
    if (!kinds.has(site.kind)) kinds.set(site.kind, []);
    kinds.get(site.kind).push(site);
  }
  const sites = [...kinds.keys()].sort().flatMap((kind) => kinds.get(kind)
    .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0) || b.ms - a.ms || b.count - a.count)
    .slice(0, TOP_SITES)
    .map((site) => ({
      kind,
      fn: site.fn,
      count: site.count,
      bytes: site.bytes,
      ms: Number(site.ms.toFixed(3)),
      perFrame: frames ? Number((site.count / frames).toFixed(4)) : null,
      stack: site.stack,
    })));
  return { sites, capped: capture.sitesCapped ?? [] };
}

// A page that draws in less than this share of its callbacks is said to skip renders.
export const DRAWING_SHARE = 0.9;

// The callbacks in which something was drawn or cleared; null when nothing was in the whole phase
// (no WebGL at all, the counters off, or a page that draws elsewhere).
function drawingFrames(capture, fps) {
  if (capture.glMode === 'off') return null;
  const count = (capture.drew ?? []).reduce((total, v) => total + v, 0);
  if (!count) return null;
  const share = count / capture.drew.length;
  return { count, share, fps: fps === null ? null : fps * share };
}

function gl(capture, drawing) {
  if (capture.glMode === 'off') return { contexts: contexts(capture) };
  const skips = drawing !== null && drawing.share < DRAWING_SHARE;
  // Frames that drew nothing would pull the per-frame figures down.
  const of = (values) => spread(skips ? values?.filter((_, i) => capture.drew[i]) : values);
  const perFrame = {
    over: skips ? 'drawing' : 'all',
    drawCalls: of(capture.drawCalls),
    triangles: of(capture.triangles),
    instances: of(capture.instances),
  };
  for (const [key, values] of Object.entries(capture.perFrame ?? {})) perFrame[key] = of(values);
  return { perFrame, totals: capture.totals, contexts: contexts(capture) };
}

// The interval that was running when the phase began, with what is known to have happened in it.
function cutAtStart(capture) {
  if (!capture.cutAtStart) return null;
  const { start, ms } = capture.cutAtStart;
  const carried = capture.carried ?? { events: [], longTasks: [], longFrames: [] };
  const both = {
    ...capture,
    events: [...carried.events, ...capture.events],
    longTasks: [...carried.longTasks, ...capture.longTasks],
    longFrames: [...carried.longFrames, ...capture.longFrames],
  };
  return { ms, causes: stallCauses(both, start, start + ms) };
}

export function buildPhase(capture, { raw = false, name = capture.name, openAtEnd = null } = {}) {
  const relative = (item) => ({ atMs: Math.max(0, item.startTime - capture.startTime), ms: item.duration });
  const byLength = (a, b) => b.duration - a.duration;
  const durationMs = capture.endTime - capture.startTime;
  const stats = frameStats(capture.intervals);
  const drawing = drawingFrames(capture, stats.fps);
  const cut = cutAtStart(capture);
  return {
    name,
    durationMs,
    frames: {
      ...stats,
      scriptMs: spread(capture.cbMs, [50, 95]),
      ...(capture.meter ? { meterUs: meterStats(capture.meter) } : {}),
      idle: capture.idle,
      idleShare: durationMs > 0 ? Math.min(1, capture.idle.totalMs / durationMs) : 0,
      ...(drawing ? { drawing } : {}),
      ...(cut ? { cutAtStart: cut } : {}),
      ...(openAtEnd ? { openAtEnd: { ms: openAtEnd.ms } } : {}),
      ...(raw ? { intervals: capture.intervals } : {}),
    },
    stalls: stalls(capture, openAtEnd),
    gl: gl(capture, drawing),
    long: {
      tasks: [...capture.longTasks].sort(byLength).map(relative),
      animationFrames: [...capture.longFrames].sort(byLength).map((frame) => ({
        ...relative(frame), blockingMs: frame.blockingDuration, scripts: scriptsOf(frame),
      })),
    },
    heap: heap(capture.heap),
    ...(capture.sites ? { stacks: topSites(capture) } : {}),
    ...(capture.truncated ? { truncated: true } : {}),
  };
}

/** The program links and marks of a capture, for the run-wide `events` block. */
export function runEvents(capture, phaseName) {
  const atMs = (event) => Math.max(0, event.at - capture.startTime);
  return {
    programs: capture.events.filter((e) => e.type === 'link').map((e) => ({
      atMs: atMs(e), phase: phaseName, duringDraw: e.drawsBefore > 0, ...(e.stack ? { stack: e.stack } : {}),
    })),
    marks: capture.events.filter((e) => e.type === 'mark').map((e) => ({ atMs: atMs(e), phase: phaseName, name: e.name })),
  };
}
