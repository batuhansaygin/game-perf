// Computing or not? Reads the slices of a Chrome trace: each has a wall time (dur) and the time its thread
// really ran on a processor (tdur). The difference is time off the processor: the thread waited inside a
// call, or a busy machine pushed it aside; the trace alone cannot tell which. No input or output here.

import { percentile } from './stats.mjs';

// The instant event the browser puts at the start of every frame of a main thread. A page slower than the
// display runs its callbacks back to back, so the time between them cannot tell frames apart there.
const FRAME_MARK = 'BeginMainThreadFrame';
export const FRAME_GAP_MS = 2; // without that mark: a callback that starts sooner after the previous one ended is in the same frame
export const OFF_CPU_SHARE = 0.1; // of the callbacks' wall time: from here on the verdict names the time off the processor

const CALLBACK = 'FireAnimationFrame';
const GPU_TASK = 'Scheduler::RunTask';
const GPU_COMMANDS = ['WebGL', 'WebGL2', 'WebGPU'];
// Wrappers that hold whatever ran and so name nothing.
const WRAPPERS = new Set([
  CALLBACK, 'FunctionCall', 'AsyncTask Run', 'FrameRequestCallbackCollection::ExecuteFrameCallbacks', 'v8.callFunction', 'V8.CallFunction', 'RunTask', 'ThreadControllerImpl::RunTask',
  'ThreadControllerImpl::DoWork', 'SequenceManager::DoWork', 'ThreadController::Task',
]);

/** A trace that cannot answer the question: the message says which piece is missing. */
export class MissingPiece extends Error {}

/** Every complete slice (ph X, and B / E pairs) with the names of processes and threads. */
function collect(events) {
  const processes = new Map();
  const threads = new Map();
  const slices = [];
  const halves = new Map();
  const marks = new Map(); // thread -> times at which a frame began
  for (const event of events) {
    const thread = `${event.pid}:${event.tid}`;
    if (event.ph === 'M') {
      if (event.name === 'process_name') processes.set(event.pid, String(event.args?.name));
      else if (event.name === 'thread_name') threads.set(thread, { pid: event.pid, name: String(event.args?.name) });
    } else if (event.ph === 'X') {
      slices.push({ thread, name: event.name, cat: event.cat, ts: event.ts, dur: event.dur ?? 0, tdur: event.tdur });
    } else if (event.ph === 'B' || event.ph === 'E') {
      if (!halves.has(thread)) halves.set(thread, []);
      halves.get(thread).push(event);
    } else if (event.name === FRAME_MARK) {
      if (!marks.has(thread)) marks.set(thread, []);
      marks.get(thread).push(event.ts);
    }
  }
  for (const [thread, list] of halves) {
    const open = [];
    for (const event of list.sort((a, b) => a.ts - b.ts)) {
      if (event.ph === 'B') {
        open.push(event);
        continue;
      }
      const begin = open.pop();
      if (!begin) continue; // it began before the trace did
      slices.push({
        thread,
        name: begin.name,
        cat: begin.cat,
        ts: begin.ts,
        dur: event.ts - begin.ts,
        tdur: event.tts === undefined || begin.tts === undefined ? undefined : event.tts - begin.tts,
      });
    }
  }
  return { processes, threads, slices, marks };
}

/** The index of the first item with ts >= `ts` in a list sorted by ts. */
function firstFrom(sorted, ts) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle].ts < ts) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** One row per `name [category]`, per frame, in ms. Thread time and time off the processor are null without tdur. */
function group(slices, frames) {
  const rows = new Map();
  for (const slice of slices) {
    if (WRAPPERS.has(slice.name)) continue;
    const key = `${slice.name} [${slice.cat}]`;
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { name: slice.name, category: slice.cat, calls: 0, wall: 0, thread: 0, offCpu: 0, timed: 0, longest: 0 }));
    row.calls++;
    row.wall += slice.dur;
    row.longest = Math.max(row.longest, slice.dur);
    if (slice.tdur === undefined) continue;
    row.timed++;
    row.thread += slice.tdur;
    row.offCpu += Math.max(0, slice.dur - slice.tdur);
  }
  return [...rows.values()].map((row) => ({
    name: row.name,
    category: row.category,
    wallMs: row.wall / 1000 / frames,
    threadMs: row.timed ? row.thread / 1000 / frames : null,
    offCpuMs: row.timed ? row.offCpu / 1000 / frames : null,
    callsPerFrame: row.calls / frames,
    longestMs: row.longest / 1000,
  }));
}

const top = (rows, key, count) => [...rows].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1) || b.wallMs - a.wallMs).slice(0, count);

function figures(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median: percentile(sorted, 50) / 1000,
    mean: sorted.reduce((total, v) => total + v, 0) / sorted.length / 1000,
    p95: percentile(sorted, 95) / 1000,
  };
}

/** Callbacks of one thread, sorted by start, grouped into frames at the thread's marks, else by the gap. */
function groupFrames(callbacks, marks) {
  const frames = [];
  let next = 0; // the first mark not yet passed
  for (const { ts, dur, tdur } of callbacks) {
    let frame = frames.at(-1);
    let marked = false;
    for (; next < marks.length && marks[next] <= ts; next++) marked = true;
    if (!frame || (marks.length ? marked : ts - frame.end >= FRAME_GAP_MS * 1000)) {
      frames.push((frame = { ts, end: ts, wall: 0, thread: 0, timed: true }));
    }
    frame.end = ts + dur;
    frame.wall += dur;
    if (tdur === undefined) frame.timed = false;
    else frame.thread += tdur;
  }
  return frames;
}

function verdict(frames, gpu) {
  if (!frames.offCpuMs) {
    return ['No thread times (tdur) in the callbacks of this trace: time on the processor cannot be told from time off it, so there is no verdict.'];
  }
  const sentences = [frames.offCpuShare < OFF_CPU_SHARE
    ? 'The main thread computes for the whole callback.'
    : `The main thread was off the processor for ${frames.offCpuMs.mean.toFixed(2)} ms of every frame (${(frames.offCpuShare * 100).toFixed(0)} % of the callbacks' wall time): `
      + 'it waited inside a call, or the machine pushed it aside. If a few named slices above hold that time, it is a wait in those calls; '
      + 'if it is spread over every slice in proportion, it is the machine: check with probe.mjs --meter and repeat on a calm machine.'];
  sentences.push(gpu.task?.threadMs === null || !gpu.task
    ? `The GPU process's main-thread time is not given: CrGpuMain has no ${GPU_TASK} slices with a thread time.`
    : `The GPU process's main thread ran for ${gpu.task.threadMs.toFixed(2)} ms a frame, beside ${frames.wallMs.mean.toFixed(2)} ms of the page's frame callbacks; `
      + 'that time grows with the number of commands (draws, uniform calls, binds, uploads), not with the number of pixels, '
      + 'and is not the time the graphics chip needs to draw them.');
  return sentences;
}

/** `events` is the traceEvents array. Throws MissingPiece when the trace cannot answer. */
export function analyzeTrace(events, { top: count = 12 } = {}) {
  const { processes, threads, slices, marks } = collect(events);
  const byThread = new Map();
  for (const slice of slices) {
    if (!byThread.has(slice.thread)) byThread.set(slice.thread, []);
    byThread.get(slice.thread).push(slice);
  }
  const callbacksOf = (list) => list.filter((s) => s.name === CALLBACK);
  let main = [];
  let callbacks = [];
  for (const list of byThread.values()) {
    const found = callbacksOf(list);
    if (found.length > callbacks.length) [main, callbacks] = [list, found];
  }
  if (!callbacks.length) throw new MissingPiece(`no animation-frame callbacks (${CALLBACK} slices) in the trace: did the page draw while it was recorded?`);

  const gpuThread = (name) => [...threads]
    .filter(([, t]) => t.name === name && /GPU Process/i.test(processes.get(t.pid) ?? ''))
    .map(([thread]) => byThread.get(thread) ?? [])
    .sort((a, b) => b.length - a.length)[0];
  if (![...processes.values()].some((name) => /GPU Process/i.test(name))) throw new MissingPiece('no GPU process in the trace');
  const gpuMain = gpuThread('CrGpuMain');
  if (!gpuMain?.length) throw new MissingPiece('no slices of the thread CrGpuMain of the GPU process in the trace');

  callbacks.sort((a, b) => a.ts - b.ts);
  const began = (marks.get(callbacks[0].thread) ?? []).sort((a, b) => a - b);
  const list = groupFrames(callbacks, began);
  const n = list.length;
  const span = (list[n - 1].ts - list[0].ts) / 1e6;
  const timed = list.filter((f) => f.timed);
  // Fewer than half of the frames with a thread time would speak for a part of the run only.
  const usable = timed.length * 2 >= n;
  const wallSum = timed.reduce((total, f) => total + f.wall, 0);
  const frames = {
    count: n,
    callbacks: callbacks.length,
    splitBy: began.length ? FRAME_MARK : 'gap',
    fps: span > 0 ? (n - 1) / span : null,
    withThreadTime: timed.length,
    wallMs: figures(list.map((f) => f.wall)),
    threadMs: usable ? figures(timed.map((f) => f.thread)) : null,
    offCpuMs: usable ? figures(timed.map((f) => Math.max(0, f.wall - f.thread))) : null,
    offCpuShare: usable && wallSum > 0 ? timed.reduce((total, f) => total + Math.max(0, f.wall - f.thread), 0) / wallSum : null,
  };

  const inside = [];
  const outside = [];
  for (const slice of main) {
    const end = slice.ts + slice.dur;
    const at = firstFrom(callbacks, slice.ts);
    const holder = callbacks[at]?.ts === slice.ts ? callbacks[at] : callbacks[at - 1];
    if (holder && end <= holder.ts + holder.dur) inside.push(slice);
    // What holds a callback is neither inside nor outside one.
    else if (!(callbacks[at] && callbacks[at].ts + callbacks[at].dur <= end)) outside.push(slice);
  }
  const insideRows = group(inside, n);

  const sum = (name) => {
    const [row] = group(gpuMain.filter((s) => s.name === name).map((s) => ({ ...s, cat: '' })), n);
    return row ? { wallMs: row.wallMs, threadMs: row.threadMs } : null;
  };
  const gpuThreads = {};
  for (const name of ['CrGpuMain', 'VizCompositorThread']) {
    const rows = group(gpuThread(name) ?? [], n);
    if (rows.length) gpuThreads[name] = { byThread: top(rows, 'threadMs', count), byOffCpu: top(rows, 'offCpuMs', count) };
  }
  const gpu = {
    task: sum(GPU_TASK),
    commands: Object.fromEntries(GPU_COMMANDS.map((name) => [name, sum(name)]).filter(([, value]) => value)),
    threads: gpuThreads,
  };

  return {
    tool: 'waits',
    thresholds: { frameGapMs: FRAME_GAP_MS, offCpuShare: OFF_CPU_SHARE },
    frames,
    inside: { byOffCpu: top(insideRows, 'offCpuMs', count), byWall: top(insideRows, 'wallMs', count) },
    outside: { byOffCpu: top(group(outside, n), 'offCpuMs', count) },
    gpu,
    verdict: verdict(frames, gpu),
  };
}

const ms = (value) => (value === null || value === undefined ? '-' : value.toFixed(2));

function table(title, rows) {
  return [
    title,
    `  ${['wall', 'thread', 'off cpu', 'calls', 'longest'].map((column) => column.padStart(8)).join(' ')}  name [category]`,
    ...rows.map((row) => `  ${[ms(row.wallMs), ms(row.threadMs), ms(row.offCpuMs), row.callsPerFrame.toFixed(2), ms(row.longestMs)]
      .map((value) => value.padStart(8)).join(' ')}  ${row.name} [${row.category}]`),
    ...(rows.length ? [] : ['  (no slices)']),
  ];
}

export function formatWaits(result) {
  const { frames: f, gpu, thresholds } = result;
  const line = (label, v) => `  ${label.padEnd(17)} median ${ms(v?.median)}, mean ${ms(v?.mean)}, p95 ${ms(v?.p95)} ms`;
  const commands = Object.entries(gpu.commands).map(([name, v]) => `${name} commands ${ms(v.threadMs)} ms`);
  return [
    `frames ${f.count} (${f.callbacks} callbacks), ${f.fps === null ? '-' : f.fps.toFixed(1)} a second (traced); a frame's callbacks:`,
    line('wall', f.wallMs),
    line('thread', f.threadMs),
    line('off the processor', f.offCpuMs),
    ...(f.withThreadTime < f.count ? [`  thread times in ${f.withThreadTime} of ${f.count} frames`] : []),
    'figures are averages over the whole trace, so the trace should cover the steady scene only',
    'tables: ms a frame and calls a frame (off cpu = off the processor); a slice holds the slices nested in it, so rows do not add up',
    ...table('page main thread, inside the frame callbacks, by time off the processor', result.inside.byOffCpu),
    ...table('page main thread, inside the frame callbacks, by wall time', result.inside.byWall),
    ...table('page main thread, outside the frame callbacks, by time off the processor', result.outside.byOffCpu),
    ...Object.entries(gpu.threads).flatMap(([name, rows]) => [
      ...table(`GPU process, ${name}, by thread time`, rows.byThread),
      ...table(`GPU process, ${name}, by time off the processor`, rows.byOffCpu),
    ]),
    `GPU process main thread, processor time a frame: scheduler tasks ${ms(gpu.task?.threadMs)} ms`
      + `; ${commands.length ? commands.join(', ') : 'no WebGL / WebGPU command slices'}`,
    `thresholds: ${f.splitBy === 'gap' ? `no ${FRAME_MARK} mark in the trace, so callbacks less than ${thresholds.frameGapMs} ms apart are one frame`
      : `a frame is what lies between two ${FRAME_MARK} marks`}; `
      + `the verdict names the time off the processor from ${Math.round(thresholds.offCpuShare * 100)} % of the callbacks' wall time`
      + `${f.offCpuShare === null ? '' : ` (here ${(f.offCpuShare * 100).toFixed(0)} %)`}`,
    'verdict:',
    ...result.verdict.map((sentence) => `  ${sentence}`),
  ].join('\n');
}
