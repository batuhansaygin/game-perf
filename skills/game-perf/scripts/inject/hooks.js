/*
 * game-perf in-page hooks.
 *
 * A classic script (no imports) that records every frame, long task, heap sample and, unless switched
 * off, the WebGL calls of a page into `window.__gameperf`. Load it before the page's own scripts.
 * It reads an optional global `__gameperfConfig`:
 *   { gl: 'light' | 'full' | 'off', stacks: false, salt: null, virtualClockFps: null, three: false, meter: false }
 * `stacks` records the call sites of GL work (expensive: for attribution, not for timings).
 * `salt` (a whole number) changes every WebGL shader source, so that no compiled shader of an
 * earlier run is found in any cache. `virtualClockFps` feeds the page a fixed-step clock.
 * `three` listens to the devtools hook of three.js and keeps what announces itself. `meter` times a
 * fixed loop every 4th animation frame, to show how steady the speed of the main thread itself is.
 *
 * Only raw data is collected here; statistics are computed outside the page.
 */
(() => {
  'use strict';
  if (typeof window === 'undefined' || window.__gameperf) return;

  const VERSION = '0.1.0';
  const MAX_EVENTS = 20000;
  const MAX_FRAMES = 200000;
  const MAX_LONG = 50;
  const MAX_CONTEXTS = 100;
  const MAX_HEAP_SAMPLES = 20000;
  const MAX_MARKS = 1000;
  const IDLE_GAP_MS = 4;
  const BLOCK_EVENT_MS = 0.5;
  const BIG_BUFFER_BYTES = 64 * 1024;
  const HEAP_PERIOD_MS = 250;
  const HEAP_GAP_MS = 50;
  const MAX_CANVAS_2D = 5000;
  const MAX_SITES = 300; // distinct call sites per kind
  const STACK_FRAMES = 6;
  const METER_EVERY = 4; // animation frames between two runs of the speed meter's loop
  const METER_ITERATIONS = 100000; // about 0.28 ms of plain arithmetic on a current machine
  const MAX_METER = 50000;

  const config = window.__gameperfConfig || {};
  const glMode = config.gl === 'full' || config.gl === 'off' ? config.gl : 'light';
  const stacksOn = Boolean(config.stacks) && glMode !== 'off';
  const salt = Number.isInteger(config.salt) && config.salt > 0 ? config.salt : 0;
  const virtualStep = config.virtualClockFps > 0 ? 1000 / config.virtualClockFps : 0;
  // The address of this script as stack lines name it, to leave its own frames out of call sites.
  const ownUrl = (/([^\s()]+):\d+:\d+\)?\s*$/.exec(String(new Error().stack).split('\n')[1] || '') || [])[1];

  // Captured before anything else can replace them.
  const perf = window.performance;
  const now = perf.now.bind(perf);
  const nativeRequestFrame = window.requestAnimationFrame && window.requestAnimationFrame.bind(window);
  const nativeCancelFrame = window.cancelAnimationFrame && window.cancelAnimationFrame.bind(window);
  const nativeSetTimeout = window.setTimeout.bind(window);
  const nativeSetInterval = window.setInterval.bind(window);

  const FULL_COUNTERS = [
    'uniformUploads', 'textureBinds', 'framebufferBinds', 'programSwitches', 'vaoBinds', 'bufferBinds', 'stateChanges',
  ];
  const TOTAL_COUNTERS = [
    'drawCalls', 'triangles', 'instances', 'programsLinked', 'linkedDuringDraw', 'shadersCompiled',
    'blockingQueries', 'blockingQueryMs', 'getErrorCalls', 'textureUploads', 'textureUploadBytes',
    'textureAllocBytes', 'generateMipmaps', 'bufferUploadBytes', 'bufferAllocBytes',
  ];

  const globalWarnings = new Set();
  const contexts = []; // every context type but 2D
  let canvases2d = []; // weak: a 2D canvas the page drops must stay collectable
  const seenContexts = new WeakSet();
  const canvasesWithContext = new WeakSet();
  const failedContexts = new Set(); // GPU context types that were asked for and not given
  const observers = [];

  let totalFrames = 0;
  let holdFrame = Infinity; // no new frame is scheduled from this one on
  let holdWaiters = [];
  let lastFrame = null; // kept across reset(), so a stall that spans a phase boundary is not lost
  let lastInterval = null; // the one that ended with lastFrame
  let frameWaiters = []; // called once, after the callbacks of the next frame
  let inFrameCallback = false;
  let callbackStart = 0;
  let paused = false;
  let capture = null;

  function newFrame(t) {
    const frame = { t, cb: 0, cbEnd: now(), drawCalls: 0, triangles: 0, instances: 0, drew: false };
    for (const key of FULL_COUNTERS) frame[key] = 0;
    return frame;
  }

  function newPhase(name, startTime) {
    const totals = { msaaSamples: [] };
    for (const key of TOTAL_COUNTERS) totals[key] = 0;
    if (glMode === 'full') for (const key of FULL_COUNTERS) totals[key] = 0;
    return {
      name,
      startTime,
      frames: [],
      intervals: [],
      intervalStarts: [],
      idle: { count: 0, totalMs: 0 },
      cutAtStart: null, // the interval that was running when the phase began: not one of its own
      carried: { events: [], longTasks: [], longFrames: [] }, // what happened in it before the phase
      totals,
      events: [],
      marks: [],
      longTasks: [],
      longFrames: [],
      heap: [],
      warnings: new Set(),
      truncated: false,
      created2d: [], // the 2D canvases that got their context in this phase
      created2dCount: 0,
      sites: new Map(),
      siteKinds: {},
      sitesCapped: new Set(),
      meter: [], // ms of each run of the speed meter's loop
    };
  }

  const scratchFrame = newFrame(0); // swallows counts that belong to no recorded frame
  let phase = newPhase('load', document.readyState === 'loading' ? 0 : now());
  let current = scratchFrame;

  function addEvent(event) {
    if (phase.events.length < MAX_EVENTS) phase.events.push(event);
    else phase.truncated = true;
  }

  function sampleHeap() {
    const memory = perf.memory;
    if (memory && phase.heap.length < MAX_HEAP_SAMPLES) phase.heap.push([now(), memory.usedJSHeapSize]);
  }

  // ---- Frames -------------------------------------------------------------------------------------

  // Each request is registered natively as three callbacks: a bracket, the page's own function, and a
  // closing bracket. The page's function is not wrapped, so long animation frames name it and not us.
  const pendingFrames = new Map();
  let syntheticHandle = 2 ** 31;

  // ---- Virtual clock ----------------------------------------------------------------------------------

  // With a fixed-step clock the page sees time move by one step per frame, however long the frame
  // took. The hooks themselves go on measuring real time (`now` was taken before).
  const VIRTUAL_START_MS = 1000;
  const VIRTUAL_EPOCH = Date.UTC(2025, 0, 1);
  let virtualTime = VIRTUAL_START_MS;
  const virtualStamp = () => VIRTUAL_START_MS + totalFrames * virtualStep;
  if (virtualStep) {
    // Each call moves the clock a microsecond, so that a loop waiting for it to move still ends.
    perf.now = () => (virtualTime += 0.001);
    Date.now = () => Math.floor(VIRTUAL_EPOCH + perf.now());
  }
  // With it the page's function has to be wrapped, to be handed the virtual timestamp.
  const wrapCallback = virtualStep ? (callback) => () => callback(virtualStamp()) : (callback) => callback;

  function releaseHoldWaiters() {
    const waiters = holdWaiters;
    holdWaiters = [];
    for (const resolve of waiters) resolve(totalFrames);
  }

  function beginFrame(t, requestedAt) {
    if (lastFrame && lastFrame.t === t) return;
    const previous = lastFrame;
    const frame = newFrame(t);
    totalFrames++;
    if (virtualStep) virtualTime = Math.max(virtualTime, virtualStamp());
    // After the frame's own callbacks: a timer runs when they are done.
    if (totalFrames >= holdFrame) nativeSetTimeout(releaseHoldWaiters, 0);
    if (previous) {
      const ms = t - previous.t;
      // Asked for long after the last frame's work ended: the app was not waiting for a frame.
      const idle = requestedAt - previous.cbEnd > IDLE_GAP_MS;
      lastInterval = { start: previous.t, ms, idle };
      if (previous.t < phase.startTime) {
        if (!idle) phase.cutAtStart = { start: previous.t, ms };
      } else if (idle) {
        phase.idle.count++;
        phase.idle.totalMs += ms;
      } else {
        phase.intervals.push(ms);
        phase.intervalStarts.push(previous.t);
      }
      if (ms > HEAP_GAP_MS) sampleHeap();
    }
    lastFrame = frame;
    // A timer runs when the frame's callbacks are done.
    if (frameWaiters.length) {
      const waiters = frameWaiters;
      frameWaiters = [];
      nativeSetTimeout(() => waiters.forEach((done) => done(true)), 0);
    }
    if (capture) captureFrame();
    if (phase.frames.length < MAX_FRAMES) {
      phase.frames.push(frame);
      current = frame;
    } else {
      phase.truncated = true;
      current = scratchFrame;
    }
  }

  function onFrameBegin(t, entry) {
    pendingFrames.delete(entry.handle);
    beginFrame(t, entry.requestedAt);
    inFrameCallback = true;
    callbackStart = now();
  }

  function onFrameEnd(t) {
    const end = now();
    if (lastFrame && lastFrame.t === t) {
      lastFrame.cb += end - callbackStart;
      lastFrame.cbEnd = end;
    }
    inFrameCallback = false;
    if (capture) captureAfterCallback();
  }

  function schedule(entry) {
    const beginId = nativeRequestFrame((t) => onFrameBegin(t, entry));
    const id = nativeRequestFrame(wrapCallback(entry.callback));
    const endId = nativeRequestFrame(onFrameEnd);
    entry.ids = [beginId, id, endId];
    if (!entry.handle) entry.handle = id;
  }

  if (nativeRequestFrame) {
    window.requestAnimationFrame = function requestAnimationFrame(callback) {
      if (typeof callback !== 'function') return nativeRequestFrame(callback); // throws like the native one
      const entry = { callback, requestedAt: now(), ids: null, handle: 0 };
      if (paused || totalFrames >= holdFrame) entry.handle = --syntheticHandle;
      else schedule(entry);
      pendingFrames.set(entry.handle, entry);
      return entry.handle;
    };
    window.cancelAnimationFrame = function cancelAnimationFrame(handle) {
      const entry = pendingFrames.get(handle);
      if (!entry) return nativeCancelFrame(handle);
      pendingFrames.delete(handle);
      if (entry.ids) entry.ids.forEach(nativeCancelFrame);
      return undefined;
    };
  }

  // ---- Script speed meter ---------------------------------------------------------------------------

  // The same plain arithmetic each time: no call into the browser and nothing allocated, so only the speed
  // of this thread changes how long it takes. It runs in an animation-frame callback of its own, never
  // between the brackets around a callback of the page: it is in no frame's script time.
  // Without cross-origin isolation performance.now() moves in steps of 100 us, a third of a loop, so one
  // reading says little. The browser rounds at random thresholds, so the error averages out: sums and
  // means over many loops stay exact, and only those are judged (see meterStats in lib/stats.mjs).
  let meterOn = Boolean(config.meter) && Boolean(nativeRequestFrame);
  let meterStepMs = null;
  let meterIterations = METER_ITERATIONS;
  let meterSink = 0;
  if (meterOn) {
    // The smallest distance between two changes of the clock, with a bound for a clock that stands.
    let spins = 0;
    const change = (from) => {
      let t = from;
      while (t === from && spins < 5e6) {
        spins++;
        t = now();
      }
      return t;
    };
    for (let i = 0; i < 5; i++) {
      const first = change(now());
      const step = change(first) - first;
      if (step > 0 && (meterStepMs === null || step < meterStepMs)) meterStepMs = step;
    }
    // A clock coarser than 100 us: a loop as much longer, up to ten times.
    if (meterStepMs > 0.15) meterIterations *= Math.min(10, Math.ceil(meterStepMs / 0.1));
    const values = new Float64Array(256);
    const loop = () => {
      let x = 0.5;
      for (let i = 0; i < meterIterations; i++) {
        x = x * 0.999 + values[i & 255] * 0.001 + 0.25;
        values[(i * 7) & 255] = x - (x | 0);
      }
      return x;
    };
    for (let i = 0; i < 3; i++) meterSink += loop(); // compiled before the first run that is timed
    // A machine that runs the loop in less than two steps of the clock gets one twice as long. Ten runs
    // are timed together, so that the steps do not decide it.
    const before = now();
    for (let i = 0; i < 10; i++) meterSink += loop();
    if (meterStepMs !== null && (now() - before) / 10 < 2 * meterStepMs) meterIterations *= 2;
    let waited = 0;
    const tick = () => {
      if (!meterOn) return;
      if (++waited === METER_EVERY) {
        waited = 0;
        const start = now();
        meterSink += loop();
        const ms = now() - start;
        if (phase.meter.length < MAX_METER) phase.meter.push(ms);
      }
      nativeRequestFrame(tick);
    };
    nativeRequestFrame(tick);
  }

  // ---- Heap, visibility, long work ------------------------------------------------------------------

  if (!perf.memory) globalWarnings.add('performance.memory is not available: no heap samples');
  nativeSetInterval(sampleHeap, HEAP_PERIOD_MS);
  sampleHeap();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) phase.warnings.add('the page was hidden during this phase: frames stop while it is hidden');
  });

  function keepLongest(list, item) {
    if (list.length < MAX_LONG) {
      list.push(item);
      return;
    }
    let shortest = 0;
    for (let i = 1; i < list.length; i++) if (list[i].duration < list[shortest].duration) shortest = i;
    if (item.duration > list[shortest].duration) list[shortest] = item;
  }

  function addLongEntry(entry) {
    if (entry.startTime + entry.duration <= phase.startTime) return;
    if (entry.entryType === 'longtask') {
      keepLongest(phase.longTasks, { startTime: entry.startTime, duration: entry.duration });
      return;
    }
    keepLongest(phase.longFrames, {
      startTime: entry.startTime,
      duration: entry.duration,
      blockingDuration: entry.blockingDuration,
      scripts: Array.from(entry.scripts || [], (s) => ({
        sourceURL: s.sourceURL,
        sourceFunctionName: s.sourceFunctionName,
        invoker: s.invoker,
        duration: s.duration,
      })),
    });
  }

  const supported = (window.PerformanceObserver && window.PerformanceObserver.supportedEntryTypes) || [];
  for (const type of ['longtask', 'long-animation-frame']) {
    if (!supported.includes(type)) {
      globalWarnings.add(`${type} entries are not supported by this browser`);
      continue;
    }
    const observer = new window.PerformanceObserver((list) => list.getEntries().forEach(addLongEntry));
    observer.observe({ type, buffered: true });
    observers.push(observer);
  }

  // ---- WebGL ----------------------------------------------------------------------------------------

  // ---- Shader salt ------------------------------------------------------------------------------------

  const FRAGMENT_SHADER = 0x8b30;
  const shaderTypes = new WeakMap();
  const salted = { sources: 0, salted: 0 };

  // A first statement in main() that never runs but that no compiler can drop: it compares a value
  // only known on the GPU. The number is new in every run, so the translated shader is new too.
  function transformShaderSource(source, type) {
    if (!salt) return source;
    salted.sources++;
    const text = String(source);
    const fragment300 = type === FRAGMENT_SHADER && /^\s*#version\s+300\s+es/.test(text);
    const statement = ` if (${fragment300 ? 'gl_FragCoord.x' : 'gl_DepthRange.far'} < -${salt}.0) return; `;
    // Comments are blanked, at the same length, so that a main() inside one is not taken.
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, ' '));
    const main = /\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/g;
    let result = '';
    let done = 0;
    while (main.exec(code)) {
      result += text.slice(done, main.lastIndex) + statement;
      done = main.lastIndex;
    }
    if (!done) return source;
    salted.salted++;
    return result + text.slice(done);
  }

  // ---- Call sites -----------------------------------------------------------------------------------

  // The first frames of the current stack that are not in this script.
  function appStack() {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = STACK_FRAMES + 10;
    const lines = String(new Error().stack).split('\n').slice(1);
    Error.stackTraceLimit = limit;
    const frames = [];
    for (const line of lines) {
      if (ownUrl && line.includes(ownUrl)) continue;
      frames.push(line.trim().replace(/^at /, ''));
      if (frames.length === STACK_FRAMES) break;
    }
    return frames;
  }

  function recordSite(kind, fn, bytes, ms) {
    const stack = appStack();
    const key = `${kind}\n${fn}\n${stack.join('\n')}`;
    let site = phase.sites.get(key);
    if (!site) {
      const used = phase.siteKinds[kind] || 0;
      if (used >= MAX_SITES) {
        phase.sitesCapped.add(kind);
        return;
      }
      phase.siteKinds[kind] = used + 1;
      site = { kind, fn, count: 0, bytes: null, ms: 0, stack };
      phase.sites.set(key, site);
    }
    site.count++;
    site.ms += ms;
    if (bytes !== null) site.bytes = (site.bytes || 0) + bytes;
  }

  const linkStack = () => (stacksOn ? appStack() : undefined);

  function wrap(target, name, make) {
    const original = target && target[name];
    if (typeof original === 'function') target[name] = make(original);
  }

  function countCall(key) {
    return (original) => function () {
      current[key]++;
      phase.totals[key]++;
      return original.apply(this, arguments);
    };
  }

  // TRIANGLES = 4, TRIANGLE_STRIP = 5, TRIANGLE_FAN = 6. Points and lines have no triangles.
  const triangleCount = (mode, count) => (mode === 4 ? Math.floor(count / 3) : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0);

  // A draw or a clear: the frame drew something, and a pending canvas capture hears of it.
  function noteDraw(context) {
    if (inFrameCallback) current.drew = true;
    if (capture) capture.note(context);
  }

  // One API call is one draw call, also for the multi-draw forms.
  function countDraw(context, triangles, instances) {
    noteDraw(context);
    current.drawCalls++;
    current.triangles += triangles;
    current.instances += instances;
    const totals = phase.totals;
    totals.drawCalls++;
    totals.triangles += triangles;
    totals.instances += instances;
  }

  function patchDraws(proto) {
    wrap(proto, 'drawArrays', (original) => function (mode, first, count) {
      countDraw(this, triangleCount(mode, count), 0);
      return original.apply(this, arguments);
    });
    wrap(proto, 'drawElements', (original) => function (mode, count) {
      countDraw(this, triangleCount(mode, count), 0);
      return original.apply(this, arguments);
    });
    wrap(proto, 'drawRangeElements', (original) => function (mode, start, end, count) {
      countDraw(this, triangleCount(mode, count), 0);
      return original.apply(this, arguments);
    });
    wrap(proto, 'drawArraysInstanced', (original) => function (mode, first, count, instances) {
      countDraw(this, triangleCount(mode, count) * instances, instances);
      return original.apply(this, arguments);
    });
    wrap(proto, 'drawElementsInstanced', (original) => function (mode, count, type, offset, instances) {
      countDraw(this, triangleCount(mode, count) * instances, instances);
      return original.apply(this, arguments);
    });
  }

  function patchClears(proto) {
    for (const fn of ['clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi']) {
      wrap(proto, fn, (original) => function () {
        noteDraw(this);
        return original.apply(this, arguments);
      });
    }
  }

  // The draw calls of an extension belong to the context it was taken from.
  function patchAngleInstancing(extension, context) {
    wrap(extension, 'drawArraysInstancedANGLE', (original) => function (mode, first, count, instances) {
      countDraw(context, triangleCount(mode, count) * instances, instances);
      return original.apply(this, arguments);
    });
    wrap(extension, 'drawElementsInstancedANGLE', (original) => function (mode, count, type, offset, instances) {
      countDraw(context, triangleCount(mode, count) * instances, instances);
      return original.apply(this, arguments);
    });
  }

  function patchMultiDraw(extension, context) {
    const sumOver = (mode, counts, countsOffset, drawCount, instanceCounts, instanceOffset) => {
      let triangles = 0;
      let instances = 0;
      for (let i = 0; i < drawCount; i++) {
        const times = instanceCounts ? instanceCounts[instanceOffset + i] : 1;
        triangles += triangleCount(mode, counts[countsOffset + i]) * times;
        if (instanceCounts) instances += times;
      }
      countDraw(context, triangles, instances);
    };
    wrap(extension, 'multiDrawArraysWEBGL', (original) => function (mode, firsts, firstsOffset, counts, countsOffset, drawCount) {
      sumOver(mode, counts, countsOffset, drawCount);
      return original.apply(this, arguments);
    });
    wrap(extension, 'multiDrawElementsWEBGL', (original) => function (mode, counts, countsOffset, type, offsets, offsetsOffset, drawCount) {
      sumOver(mode, counts, countsOffset, drawCount);
      return original.apply(this, arguments);
    });
    wrap(extension, 'multiDrawArraysInstancedWEBGL', (original) => function (mode, firsts, firstsOffset, counts, countsOffset, instanceCounts, instanceOffset, drawCount) {
      sumOver(mode, counts, countsOffset, drawCount, instanceCounts, instanceOffset);
      return original.apply(this, arguments);
    });
    wrap(extension, 'multiDrawElementsInstancedWEBGL', (original) => function (mode, counts, countsOffset, type, offsets, offsetsOffset, instanceCounts, instanceOffset, drawCount) {
      sumOver(mode, counts, countsOffset, drawCount, instanceCounts, instanceOffset);
      return original.apply(this, arguments);
    });
  }

  function patchPrograms(proto) {
    wrap(proto, 'createShader', (original) => function (type) {
      const shader = original.apply(this, arguments);
      if (shader) shaderTypes.set(shader, type);
      return shader;
    });
    wrap(proto, 'shaderSource', (original) => function (shader, source) {
      return original.call(this, shader, transformShaderSource(source, shaderTypes.get(shader)));
    });
    wrap(proto, 'compileShader', (original) => function () {
      phase.totals.shadersCompiled++;
      addEvent({ type: 'compile', at: now() });
      return original.apply(this, arguments);
    });
    wrap(proto, 'linkProgram', (original) => function () {
      const drawsBefore = inFrameCallback ? current.drawCalls : 0;
      phase.totals.programsLinked++;
      if (drawsBefore > 0) phase.totals.linkedDuringDraw++;
      addEvent({ type: 'link', at: now(), frame: phase.frames.length - 1, drawsBefore, inRaf: inFrameCallback, stack: linkStack() });
      return original.apply(this, arguments);
    });
  }

  const BLOCKING_CALLS = [
    'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformLocation',
    'getAttribLocation', 'getActiveUniform', 'getActiveAttrib', 'getError', 'readPixels', 'finish',
    'clientWaitSync', 'getSyncParameter', 'getQueryParameter', 'getBufferSubData', 'checkFramebufferStatus',
  ];

  // The forms that only ask whether a result is there, or start a copy into a buffer: they do not wait.
  function isPoll(fn, args) {
    switch (fn) {
      case 'getProgramParameter': case 'getShaderParameter': return args[1] === 0x91b1; // COMPLETION_STATUS_KHR
      case 'clientWaitSync': return args[2] === 0; // no time-out: it returns at once
      case 'getSyncParameter': return args[1] === 0x9114; // SYNC_STATUS
      case 'getQueryParameter': return args[1] === 0x8867; // QUERY_RESULT_AVAILABLE
      case 'readPixels': return typeof args[6] === 'number'; // an offset into a PIXEL_PACK_BUFFER
      default: return false;
    }
  }

  // performance.now() is coarsened (about 0.1 ms), so the sum over many tiny calls is approximate.
  function patchBlocking(proto) {
    for (const fn of BLOCKING_CALLS) {
      wrap(proto, fn, (original) => function () {
        if (isPoll(fn, arguments)) return original.apply(this, arguments);
        const start = now();
        try {
          return original.apply(this, arguments);
        } finally {
          const ms = now() - start;
          phase.totals.blockingQueries++;
          phase.totals.blockingQueryMs += ms;
          if (fn === 'getError') phase.totals.getErrorCalls++;
          if (ms > BLOCK_EVENT_MS) addEvent({ type: 'block', at: start, ms, fn });
        }
      });
    }
  }

  // Bytes per pixel of client data, from the format and type of an upload call. An estimate.
  function bytesPerPixel(format, type) {
    switch (type) {
      case 0x8363: case 0x8033: case 0x8034: return 2; // 5_6_5, 4_4_4_4, 5_5_5_1
      case 0x8368: case 0x8c3b: case 0x8c3e: case 0x84fa: return 4; // 2_10_10_10, 10F_11F_11F, 5_9_9_9, 24_8
      case 0x8dad: return 8; // FLOAT_32_UNSIGNED_INT_24_8_REV
      default: break;
    }
    const channel = type === 0x1401 || type === 0x1400 ? 1
      : type === 0x1403 || type === 0x1402 || type === 0x140b || type === 0x8d61 ? 2 : 4;
    const channels = format === 0x1908 || format === 0x8d99 || format === 0x8c42 ? 4 // RGBA, RGBA_INTEGER, SRGB_ALPHA
      : format === 0x1907 || format === 0x8d98 || format === 0x8c40 ? 3 // RGB, RGB_INTEGER, SRGB
        : format === 0x8227 || format === 0x8228 || format === 0x190a ? 2 // RG, RG_INTEGER, LUMINANCE_ALPHA
          : 1;
    return channels * channel;
  }

  // GPU storage by sized internal format: bytes per pixel, or for block compressed formats
  // [block width, block height, bytes per block].
  const PIXEL_BYTES = new Map();
  const BLOCKS = new Map();
  const pixels = (bytes, formats) => formats.forEach((format) => PIXEL_BYTES.set(format, bytes));
  const blocks = (width, height, bytes, formats) => formats.forEach((format) => BLOCKS.set(format, [width, height, bytes]));
  pixels(1, [0x8229, 0x8f94, 0x8231, 0x8232, 0x8d48]); // R8, R8_SNORM, R8I, R8UI, STENCIL_INDEX8
  pixels(2, [0x822b, 0x8f95, 0x8237, 0x8238, 0x822d, 0x8233, 0x8234, 0x81a5, 0x8d62, 0x8056, 0x8057]);
  pixels(3, [0x8051, 0x8c41, 0x8f96, 0x8d7d, 0x8d8f]); // RGB8, SRGB8, RGB8_SNORM, RGB8UI, RGB8I
  pixels(4, [
    0x8058, 0x8c43, 0x8f97, 0x8d7c, 0x8d8e, 0x822f, 0x8239, 0x823a, 0x822e, 0x8235, 0x8236,
    0x8c3a, 0x8059, 0x906f, 0x8c3d, 0x81a6, 0x88f0, 0x8cac,
  ]);
  pixels(6, [0x881b, 0x8d77, 0x8d89]); // RGB16F, RGB16UI, RGB16I
  pixels(8, [0x881a, 0x8d76, 0x8d88, 0x8230, 0x823b, 0x823c, 0x8cad]);
  pixels(12, [0x8815, 0x8d71, 0x8d83]); // RGB32F, RGB32UI, RGB32I
  pixels(16, [0x8814, 0x8d70, 0x8d82]); // RGBA32F, RGBA32UI, RGBA32I
  // S3TC (DXT1; sRGB forms from 0x8c4c), RGTC, ETC1, ETC2 / EAC without and with alpha, BPTC, PVRTC.
  blocks(4, 4, 8, [0x83f0, 0x83f1, 0x8c4c, 0x8c4d, 0x8dbb, 0x8dbc, 0x8d64, 0x9270, 0x9271, 0x9274, 0x9275, 0x9276, 0x9277, 0x8c00, 0x8c02]);
  blocks(4, 4, 16, [0x83f2, 0x83f3, 0x8c4e, 0x8c4f, 0x8dbd, 0x8dbe, 0x9272, 0x9273, 0x9278, 0x9279, 0x8e8c, 0x8e8d, 0x8e8e, 0x8e8f]);
  blocks(8, 4, 8, [0x8c01, 0x8c03]); // PVRTC, 2 bits
  // ASTC: the same sizes from 0x93b0 (linear) and from 0x93d0 (sRGB), 16 bytes a block.
  [[4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [8, 5], [8, 6], [8, 8], [10, 5], [10, 6], [10, 8], [10, 10], [12, 10], [12, 12]]
    .forEach(([width, height], i) => blocks(width, height, 16, [0x93b0 + i, 0x93d0 + i]));

  function levelBytes(format, width, height) {
    const block = BLOCKS.get(format);
    if (block) return Math.ceil(width / block[0]) * Math.ceil(height / block[1]) * block[2];
    let bytes = PIXEL_BYTES.get(format);
    if (bytes === undefined) {
      globalWarnings.add(`texture format 0x${Number(format).toString(16)} is not in the size table: counted as 4 bytes a pixel`);
      bytes = 4;
    }
    return width * height * bytes;
  }

  const sourceWidth = (s) => (s && (s.videoWidth || s.naturalWidth || s.displayWidth || s.width)) || 0;
  const sourceHeight = (s) => (s && (s.videoHeight || s.naturalHeight || s.displayHeight || s.height)) || 0;
  const isDomSource = (s) => s !== null && typeof s === 'object' && !ArrayBuffer.isView(s);

  function uploaded(fn, bytes, w, h) {
    phase.totals.textureUploads++;
    phase.totals.textureUploadBytes += bytes;
    addEvent({ type: 'tex', at: now(), bytes, w, h, fn });
  }

  // `pixels` null or absent allocates storage without transferring anything.
  function texturePixels(fn, width, height, depth, format, type, pixels) {
    const count = width * height * depth;
    if (pixels === null || pixels === undefined) {
      phase.totals.textureAllocBytes += count * bytesPerPixel(format, type);
      return;
    }
    uploaded(fn, count * (isDomSource(pixels) ? 4 : bytesPerPixel(format, type)), width, height);
  }

  function compressedBytes(args, at) {
    const data = args[at];
    if (typeof data === 'number') return data; // imageSize form, from a pixel unpack buffer
    if (!data) return 0;
    const unit = data.BYTES_PER_ELEMENT || 1;
    return args[at + 2] ? args[at + 2] * unit : data.byteLength - (args[at + 1] || 0) * unit;
  }

  function patchUploads(proto) {
    const upload = (fn, measure) => wrap(proto, fn, (original) => function () {
      measure(arguments);
      return original.apply(this, arguments);
    });

    upload('texImage2D', (a) => {
      if (a.length >= 9) texturePixels('texImage2D', a[3], a[4], 1, a[6], a[7], a[8]);
      else if (a[5]) uploaded('texImage2D', sourceWidth(a[5]) * sourceHeight(a[5]) * 4, sourceWidth(a[5]), sourceHeight(a[5]));
    });
    upload('texSubImage2D', (a) => {
      if (a.length >= 9) texturePixels('texSubImage2D', a[4], a[5], 1, a[6], a[7], a[8]);
      else if (a[6]) uploaded('texSubImage2D', sourceWidth(a[6]) * sourceHeight(a[6]) * 4, sourceWidth(a[6]), sourceHeight(a[6]));
    });
    upload('texImage3D', (a) => texturePixels('texImage3D', a[3], a[4], a[5], a[7], a[8], a[9]));
    upload('texSubImage3D', (a) => texturePixels('texSubImage3D', a[5], a[6], a[7], a[8], a[9], a[10]));
    upload('compressedTexImage2D', (a) => uploaded('compressedTexImage2D', compressedBytes(a, 6), a[3], a[4]));
    upload('compressedTexSubImage2D', (a) => uploaded('compressedTexSubImage2D', compressedBytes(a, 7), a[4], a[5]));
    upload('compressedTexImage3D', (a) => uploaded('compressedTexImage3D', compressedBytes(a, 7), a[3], a[4]));
    upload('compressedTexSubImage3D', (a) => uploaded('compressedTexSubImage3D', compressedBytes(a, 9), a[5], a[6]));

    const allocate = (levels, internalFormat, width, height, depth) => {
      let bytes = 0;
      for (let level = 0; level < levels; level++) {
        bytes += levelBytes(internalFormat, Math.max(1, width >> level), Math.max(1, height >> level)) * depth;
      }
      phase.totals.textureAllocBytes += bytes;
    };
    upload('texStorage2D', (a) => allocate(a[1], a[2], a[3], a[4], a[0] === 0x8513 ? 6 : 1)); // cube map: 6 faces
    upload('texStorage3D', (a) => allocate(a[1], a[2], a[3], a[4], a[5]));
    upload('generateMipmap', () => { phase.totals.generateMipmaps++; });

    upload('renderbufferStorageMultisample', (a) => {
      const [, samples, , width, height] = a;
      const list = phase.totals.msaaSamples;
      if (list.length < 100 && !list.some((m) => m.samples === samples && m.width === width && m.height === height)) {
        list.push({ samples, width, height });
      }
      addEvent({ type: 'msaa', at: now(), samples, width, height });
    });

    const bufferBytes = (data, offset, length) => {
      const unit = data.BYTES_PER_ELEMENT || 1;
      return length ? length * unit : data.byteLength - (offset || 0) * unit;
    };
    const bufferUploaded = (fn, bytes) => {
      phase.totals.bufferUploadBytes += bytes;
      if (bytes >= BIG_BUFFER_BYTES) addEvent({ type: 'buf', at: now(), bytes, fn });
    };
    upload('bufferData', (a) => {
      if (typeof a[1] === 'number') phase.totals.bufferAllocBytes += a[1];
      else if (a[1]) bufferUploaded('bufferData', bufferBytes(a[1], a[3], a[4]));
    });
    upload('bufferSubData', (a) => {
      if (a[2]) bufferUploaded('bufferSubData', bufferBytes(a[2], a[3], a[4]));
    });
  }

  function patchFullCounters(proto) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (/^uniform(Matrix[234](x[234])?fv|[1234](f|i|ui)v?)$/.test(name)) wrap(proto, name, countCall('uniformUploads'));
    }
    wrap(proto, 'bindTexture', countCall('textureBinds'));
    wrap(proto, 'bindFramebuffer', countCall('framebufferBinds'));
    wrap(proto, 'useProgram', countCall('programSwitches'));
    wrap(proto, 'bindVertexArray', countCall('vaoBinds'));
    wrap(proto, 'bindBuffer', countCall('bufferBinds'));
    for (const name of [
      'enable', 'disable', 'blendFunc', 'blendFuncSeparate', 'depthFunc', 'depthMask', 'colorMask', 'cullFace',
      'stencilFunc', 'stencilFuncSeparate', 'stencilMask', 'stencilMaskSeparate', 'stencilOp', 'stencilOpSeparate',
      'scissor', 'viewport', 'polygonOffset',
    ]) wrap(proto, name, countCall('stateChanges'));
  }

  const patchedExtensions = new WeakSet();

  function patchGetExtension(proto) {
    wrap(proto, 'getExtension', (original) => function (name) {
      const extension = original.apply(this, arguments);
      if (extension && !patchedExtensions.has(extension)) {
        patchedExtensions.add(extension);
        const key = String(name).toLowerCase();
        if (key === 'angle_instanced_arrays') patchAngleInstancing(extension, this);
        else if (key === 'webgl_multi_draw') patchMultiDraw(extension, this);
        else if (key === 'oes_vertex_array_object' && glMode === 'full') {
          wrap(extension, 'bindVertexArrayOES', countCall('vaoBinds'));
        }
      }
      return extension;
    });
  }

  const TEXTURE_CALLS = [
    'texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D',
    'compressedTexSubImage2D', 'compressedTexImage3D', 'compressedTexSubImage3D',
  ];

  // Applied over the counters, so a site's bytes are what the counters added during the call and the
  // sites of a kind add up to the totals.
  function patchStacks(proto) {
    const sited = (fn, record) => wrap(proto, fn, (original) => function () {
      const totals = phase.totals;
      const uploadBytes = totals.textureUploadBytes;
      const allocBytes = totals.textureAllocBytes;
      const bufferBytes = totals.bufferUploadBytes;
      const start = now();
      try {
        return original.apply(this, arguments);
      } finally {
        record(now() - start, totals.textureUploadBytes - uploadBytes, totals.textureAllocBytes - allocBytes, totals.bufferUploadBytes - bufferBytes, arguments);
      }
    });
    for (const fn of TEXTURE_CALLS) {
      sited(fn, (ms, uploadBytes, allocBytes) => {
        if (uploadBytes > 0) recordSite('textureUpload', fn, uploadBytes, ms);
        else if (allocBytes > 0) recordSite('textureAlloc', fn, allocBytes, ms);
      });
    }
    // Copies from the framebuffer stay on the GPU: they are no uploads.
    for (const fn of ['copyTexImage2D', 'copyTexSubImage2D', 'copyTexSubImage3D']) {
      sited(fn, (ms) => recordSite('textureCopy', fn, null, ms));
    }
    for (const fn of ['bufferData', 'bufferSubData']) {
      sited(fn, (ms, uploadBytes, allocBytes, bufferBytes) => {
        if (bufferBytes >= BIG_BUFFER_BYTES) recordSite('bufferUpload', fn, bufferBytes, ms);
      });
    }
    for (const fn of ['generateMipmap', 'linkProgram']) sited(fn, (ms) => recordSite(fn, fn, null, ms));
    for (const fn of BLOCKING_CALLS) {
      sited(fn, (ms, uploadBytes, allocBytes, bufferBytes, args) => {
        if (!isPoll(fn, args)) recordSite('blocking', fn, null, ms);
      });
    }
  }

  if (glMode !== 'off') {
    for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      const proto = type && type.prototype;
      if (!proto) continue;
      patchDraws(proto);
      patchClears(proto);
      patchPrograms(proto);
      patchBlocking(proto);
      patchUploads(proto);
      if (glMode === 'full') patchFullCounters(proto);
      patchGetExtension(proto);
      if (stacksOn) patchStacks(proto);
    }
  }

  // ---- Contexts -------------------------------------------------------------------------------------

  const alive = (entries) => entries.filter((entry) => entry.ref.deref());

  // A page may make 2D canvases by the hundred: they are counted by size, not listed one by one.
  function register2d(canvas) {
    const entry = { ref: new WeakRef(canvas), width: canvas.width, height: canvas.height };
    phase.created2dCount++;
    if (phase.created2d.length < MAX_CANVAS_2D) phase.created2d.push(entry);
    if (canvases2d.length >= MAX_CANVAS_2D) canvases2d = alive(canvases2d);
    if (canvases2d.length < MAX_CANVAS_2D) canvases2d.push(entry);
    else globalWarnings.add(`more than ${MAX_CANVAS_2D} live 2D canvases: the rest are not counted`);
  }

  // [width, height, count] per size; a canvas that is gone has the size it had when its context was made.
  function bySize(entries) {
    const sizes = new Map();
    for (const entry of entries) {
      const canvas = entry.ref.deref() || entry;
      const key = `${canvas.width}x${canvas.height}`;
      const size = sizes.get(key);
      if (size) size[2]++;
      else sizes.set(key, [canvas.width, canvas.height, 1]);
    }
    return [...sizes.values()];
  }

  function registerContext(context, canvas, type) {
    if (seenContexts.has(context)) return;
    seenContexts.add(context);
    if (type === '2d') {
      register2d(canvas);
      return;
    }
    if (type === 'webgpu') globalWarnings.add('a WebGPU context is in use: its draw calls and uploads are not counted');
    if (contexts.length >= MAX_CONTEXTS) {
      globalWarnings.add(`more than ${MAX_CONTEXTS} canvas contexts: the rest are not listed`);
      return;
    }
    const attributes = typeof context.getContextAttributes === 'function' ? context.getContextAttributes() : null;
    contexts.push({ type, canvas, attributes, context });
    addEvent({ type: 'ctx', at: now(), context: type });
    if (canvas.addEventListener) {
      canvas.addEventListener('webglcontextlost', () => addEvent({ type: 'ctxlost', at: now() }));
      canvas.addEventListener('webglcontextrestored', () => addEvent({ type: 'ctxrestored', at: now() }));
    }
  }

  for (const type of [window.HTMLCanvasElement, window.OffscreenCanvas]) {
    wrap(type && type.prototype, 'getContext', (original) => function (contextType) {
      const start = stacksOn ? now() : 0;
      const context = original.apply(this, arguments);
      const kind = String(contextType);
      if (context) {
        canvasesWithContext.add(this);
        // Only the call that makes a context; asking again for it costs nothing worth naming.
        if (stacksOn && !seenContexts.has(context)) recordSite('getContext', kind, null, now() - start);
        registerContext(context, this, kind);
      } else if (/^(webgl2?|experimental-webgl|webgpu)$/.test(kind) && !canvasesWithContext.has(this)) {
        // A canvas that already has a context of another type answers null too; that is no failure.
        failedContexts.add(kind);
        globalWarnings.add(`the page asked for a ${kind} context and got none: nothing it draws with it happens or is counted`);
      }
      return context;
    });
  }
  wrap(window.HTMLCanvasElement && window.HTMLCanvasElement.prototype, 'transferControlToOffscreen', (original) => function () {
    globalWarnings.add('offscreen canvas in a worker: its GL calls and frames are not recorded');
    return original.apply(this, arguments);
  });

  // ---- three.js -------------------------------------------------------------------------------------

  // three.js announces its scenes and renderers to this object if it exists when they are made.
  const threeObjects = [];
  let threeRevision = null;
  if (config.three && typeof EventTarget === 'function') {
    const target = window.__THREE_DEVTOOLS__ || new EventTarget();
    target.addEventListener('observe', (event) => threeObjects.push(event.detail));
    target.addEventListener('register', (event) => { threeRevision = event.detail && event.detail.revision; });
    // A later script may put its own object there; this one stays, and takes its listeners.
    Object.defineProperty(window, '__THREE_DEVTOOLS__', { get: () => target, set: () => {}, configurable: true });
  }

  // ---- Canvas capture -------------------------------------------------------------------------------

  // The biggest canvas in the document.
  function mainCanvas() {
    let best = null;
    for (const canvas of document.querySelectorAll('canvas')) {
      if (!best || canvas.width * canvas.height > best.width * best.height) best = canvas;
    }
    return best;
  }

  // A WebGL drawing buffer is cleared once composited, so it is read right after a callback of the
  // page, and only in a frame that drew on that canvas: else the picture read would be blank. The last
  // callback of the frame wins.
  const CAPTURE_FRAMES = 3;
  const CAPTURE_DRAW_CALLS = [
    'drawArrays', 'drawElements', 'drawRangeElements', 'drawArraysInstanced', 'drawElementsInstanced',
    'clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi', 'blitFramebuffer',
  ];

  function captureAfterCallback() {
    const request = capture;
    if (request.needsDraw && !request.drawn) return;
    try {
      request.dataUrl = request.canvas.toDataURL('image/png');
    } catch (error) {
      request.error = String(error);
    }
    if (!request.scheduled) {
      request.scheduled = true;
      nativeSetTimeout(() => request.finish(true), 0);
    }
  }

  // Called as a frame begins while a capture is waiting.
  function captureFrame() {
    const request = capture;
    request.drawn = false;
    if (request.needsDraw && !request.scheduled && ++request.frames > CAPTURE_FRAMES) {
      request.finish(false, `no callback drew on the canvas within ${CAPTURE_FRAMES} frames`);
    }
  }

  // Watches the context's own draw calls while the capture waits, also with the WebGL counters off.
  function watchContext(context, seen) {
    const own = [];
    for (const name of CAPTURE_DRAW_CALLS) {
      const original = context[name];
      if (typeof original !== 'function') continue;
      own.push([name, Object.getOwnPropertyDescriptor(context, name)]);
      context[name] = function () {
        seen(this);
        return original.apply(this, arguments);
      };
    }
    return () => {
      for (const [name, descriptor] of own) {
        if (descriptor) Object.defineProperty(context, name, descriptor);
        else delete context[name];
      }
    };
  }

  function captureCanvas(timeoutMs = 3000) {
    const canvas = mainCanvas();
    if (!canvas) return Promise.resolve(null);
    const rectangle = canvas.getBoundingClientRect();
    const result = { x: rectangle.x, y: rectangle.y, cssWidth: rectangle.width, cssHeight: rectangle.height };
    const entry = contexts.find((c) => c.canvas === canvas && /webgl/.test(c.type));
    // A 2D canvas and a preserved drawing buffer keep their picture; a canvas whose context was made
    // before the hooks cannot be told either way.
    if (!entry && !canvases2d.some((c) => c.ref.deref() === canvas)) {
      const reason = 'the canvas has no context made after the hooks, so it cannot be told whether it drew';
      return Promise.resolve({ ...result, fromAppFrame: false, dataUrl: null, error: null, reason });
    }
    return new Promise((resolve) => {
      let unwatch = null;
      const request = {
        canvas,
        needsDraw: Boolean(entry) && !(entry.attributes && entry.attributes.preserveDrawingBuffer),
        drawn: false,
        frames: 0,
        dataUrl: null,
        error: null,
        scheduled: false,
        done: false,
        note(context) {
          // Only what reaches the canvas itself: DRAW_FRAMEBUFFER_BINDING is null then.
          if (entry && context === entry.context && !context.getParameter(0x8ca6)) request.drawn = true;
        },
        finish(fromAppFrame, reason) {
          if (request.done) return;
          request.done = true;
          capture = null;
          if (unwatch) unwatch();
          resolve({ ...result, fromAppFrame, dataUrl: request.dataUrl, error: request.error, reason: reason || null });
        },
      };
      if (request.needsDraw) unwatch = watchContext(entry.context, (context) => request.note(context));
      capture = request;
      // No frame from the page (frozen or on-demand): the caller takes the pixels another way.
      nativeSetTimeout(() => request.finish(false, 'no frame of the page drew it in time'), timeoutMs);
    });
  }

  // ---- Public interface -----------------------------------------------------------------------------

  function flushObservers() {
    for (const observer of observers) observer.takeRecords().forEach(addLongEntry);
  }

  function snapshot() {
    flushObservers();
    sampleHeap();
    const frames = phase.frames;
    const data = {
      format: 'game-perf-capture',
      formatVersion: 1,
      version: VERSION,
      glMode,
      name: phase.name,
      startTime: phase.startTime,
      endTime: now(),
      frames: frames.map((f) => f.t),
      cbMs: frames.map((f) => f.cb),
      intervals: phase.intervals.slice(),
      intervalStarts: phase.intervalStarts.slice(),
      idle: { count: phase.idle.count, totalMs: phase.idle.totalMs },
      cutAtStart: phase.cutAtStart,
      carried: {
        events: phase.carried.events.slice(),
        longTasks: phase.carried.longTasks.slice(),
        longFrames: phase.carried.longFrames.slice(),
      },
      drew: frames.map((f) => (f.drew ? 1 : 0)),
      drawCalls: frames.map((f) => f.drawCalls),
      triangles: frames.map((f) => f.triangles),
      instances: frames.map((f) => f.instances),
      totals: { ...phase.totals, msaaSamples: phase.totals.msaaSamples.slice() },
      contexts: contexts.map((c) => ({ type: c.type, width: c.canvas.width, height: c.canvas.height, attributes: c.attributes })),
      canvas2d: { alive: bySize(alive(canvases2d)), createdCount: phase.created2dCount, created: bySize(phase.created2d) },
      events: phase.events.slice(),
      longTasks: phase.longTasks.slice(),
      longFrames: phase.longFrames.slice(),
      heap: phase.heap.slice(),
      warnings: [...globalWarnings, ...phase.warnings],
      truncated: phase.truncated,
    };
    if (stacksOn) {
      data.sites = [...phase.sites.values()].map((site) => ({ ...site }));
      data.sitesCapped = [...phase.sitesCapped];
    }
    // The sum is read so that no compiler can drop the loop.
    if (config.meter) data.meter = { ms: phase.meter.slice(), stepMs: meterStepMs, iterations: meterIterations, sum: meterSink };
    if (glMode === 'full') {
      data.perFrame = {};
      for (const key of FULL_COUNTERS) data.perFrame[key] = frames.map((f) => f[key]);
    }
    return data;
  }

  // Ends the running phase, which keeps every frame up to now, and starts the next one at `startTime`.
  function changePhase(name, startTime) {
    const ended = snapshot();
    phase = newPhase(String(name === undefined ? 'phase' : name), startTime);
    current = scratchFrame;
    sampleHeap();
    return ended;
  }

  // What is already known of the interval that runs, or has just run, as a phase starts.
  function carry(ended, since) {
    const overlaps = (item) => item.startTime + item.duration >= since;
    phase.carried = {
      events: ended.events.filter((event) => event.at >= since),
      longTasks: ended.longTasks.filter(overlaps),
      longFrames: ended.longFrames.filter(overlaps),
    };
  }

  const api = {
    version: VERSION,
    mark(name) {
      const event = { type: 'mark', at: now(), name: String(name) };
      if (phase.marks.length < MAX_MARKS) phase.marks.push(event.name);
      addEvent(event);
    },
    /** Starts a new phase at once and returns the data of the one that ends. */
    reset(name) {
      const since = lastFrame ? lastFrame.t : Infinity;
      const ended = changePhase(name, now());
      carry(ended, since);
      return ended;
    },
    /**
     * Ends the phase with the next frame and starts the new one there, so that no interval is split:
     * what was running when this was asked for stays with the ending phase, and the new one notes it
     * as cut at its start. Without a frame within `timeoutMs` (250 ms when none is even requested)
     * the phase is changed at once: { arrived: false, waiting, since, openMs }, where `waiting` says
     * that a requested frame has not come.
     */
    nextPhase(name, timeoutMs) {
      const askedAt = now();
      return new Promise((resolve) => {
        let over = false;
        const done = (arrived) => {
          if (over) return;
          over = true;
          frameWaiters = frameWaiters.filter((waiter) => waiter !== done);
          if (!arrived) {
            const waiting = pendingFrames.size > 0;
            const since = lastFrame ? lastFrame.t : null;
            const openMs = since === null ? 0 : now() - since;
            resolve({ ended: api.reset(name), arrived, waiting, since, openMs });
            return;
          }
          const interval = lastInterval;
          const ended = changePhase(name, lastFrame.t);
          if (interval && !interval.idle && interval.start < askedAt) {
            phase.cutAtStart = { start: interval.start, ms: interval.ms };
            carry(ended, interval.start);
          }
          resolve({ ended, arrived });
        };
        frameWaiters.push(done);
        // With nothing requested the page is idle: a moment is enough to see that.
        nativeSetTimeout(() => {
          if (pendingFrames.size === 0 && !inFrameCallback) done(false);
        }, Math.min(250, timeoutMs));
        nativeSetTimeout(() => done(false), timeoutMs);
      });
    },
    snapshot,
    pause() {
      if (paused) return;
      paused = true;
      for (const entry of pendingFrames.values()) {
        if (entry.ids) entry.ids.forEach(nativeCancelFrame);
        entry.ids = null;
      }
    },
    resume() {
      if (!paused && totalFrames < holdFrame) {
        holdFrame = Infinity; // a hold that was set and not yet reached
        return;
      }
      paused = false;
      holdFrame = Infinity;
      lastFrame = null; // the pause is not a stall
      for (const entry of pendingFrames.values()) {
        entry.requestedAt = now();
        schedule(entry);
      }
    },
    download(name) {
      const safe = String(name || `game-perf-${Date.now()}`).replace(/[^\w.-]+/g, '_');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot())], { type: 'application/json' }));
      link.download = `${safe}.json`;
      link.click();
      nativeSetTimeout(() => URL.revokeObjectURL(link.href), 1000);
    },
    // Used by probe.mjs.
    stopMeter: () => { meterOn = false; },
    totalFrames: () => totalFrames,
    phaseFrames: () => phase.frames.length,
    hasCanvas: () => contexts.length > 0 || canvases2d.length > 0 || document.querySelector('canvas') !== null,
    hasMark: (name) => phase.marks.includes(String(name)),
    contextFailures: () => [...failedContexts],
    waitFrames(count) {
      return new Promise((resolve) => {
        let left = count;
        const tick = () => (--left < 0 ? resolve() : nativeRequestFrame(tick));
        tick();
        nativeSetTimeout(resolve, 5000);
      });
    },
    captureCanvas,
    /**
     * Resolves with the frame count of the running phase when it reaches `count`, or when no new
     * frame has come for `quietMs`.
     */
    waitPhaseFrames(count, quietMs) {
      return new Promise((resolve) => {
        let seen = -1;
        let since = now();
        const tick = () => {
          const have = phase.frames.length;
          if (have !== seen) {
            seen = have;
            since = now();
          }
          if (have >= count || now() - since > quietMs) resolve(have);
          else nativeSetTimeout(tick, 50);
        };
        tick();
      });
    },
    /**
     * Lets the page draw up to its frame number `frame` (counted from the start of the page) and no
     * further, until resume(). Resolves with the frame it stands at.
     */
    holdAt(frame) {
      return new Promise((resolve) => {
        holdFrame = frame;
        if (totalFrames >= holdFrame) nativeSetTimeout(() => resolve(totalFrames), 100);
        else holdWaiters.push(resolve);
      });
    },
    saltInfo: () => ({ ...salted }),
    three: () => ({ revision: threeRevision, objects: threeObjects }),
    // Long animation frame entries are queued only after their frame has been presented.
    settle(ms = 250) {
      return api.waitFrames(2).then(() => new Promise((resolve) => nativeSetTimeout(resolve, ms)));
    },
  };

  Object.defineProperty(window, '__gameperf', { value: api, enumerable: false, configurable: true });
})();
