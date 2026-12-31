// hooks.js in a fake window with a hand-driven clock: frame grouping, the idle rule and the counters,
// without a browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../skills/game-perf/scripts/inject/hooks.js', import.meta.url), 'utf8');

function load(config) {
  let time = 0;
  let nextId = 0;
  let queue = [];
  let running = [];
  const calls = [];

  class WebGL2RenderingContext {
    getExtension(name) {
      if (name === 'WEBGL_multi_draw') return { multiDrawElementsWEBGL() {}, multiDrawArraysInstancedWEBGL() {} };
      return { drawArraysInstancedANGLE() {} };
    }
  }
  for (const name of [
    'drawArrays', 'drawElements', 'drawRangeElements', 'drawArraysInstanced', 'drawElementsInstanced', 'linkProgram',
    'compileShader', 'shaderSource', 'getError', 'texImage2D', 'texSubImage2D', 'texStorage2D', 'compressedTexImage2D',
    'bufferData', 'bufferSubData', 'generateMipmap', 'renderbufferStorageMultisample', 'uniform1f', 'uniformMatrix4fv',
    'uniformBlockBinding', 'useProgram', 'enable', 'clear', 'getProgramParameter', 'getShaderParameter', 'clientWaitSync',
    'getSyncParameter', 'getQueryParameter', 'readPixels', 'copyTexImage2D', 'copyTexSubImage2D',
  ]) WebGL2RenderingContext.prototype[name] = function () { calls.push(name); };
  const page = {};
  WebGL2RenderingContext.prototype.createShader = (type) => ({ type });
  WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
    calls.push('shaderSource');
    page.onSource?.(source);
  };

  class HTMLCanvasElement {
    constructor(width = 300, height = 150) {
      this.width = width;
      this.height = height;
    }
    getContext(type) {
      this.context ??= type === '2d' ? {} : new WebGL2RenderingContext();
      return this.context;
    }
  }

  const window = {
    HTMLCanvasElement,
    __gameperfConfig: config,
    performance: { now: () => time },
    requestAnimationFrame(callback) {
      queue.push({ id: ++nextId, callback });
      return nextId;
    },
    cancelAnimationFrame(id) {
      queue = queue.filter((item) => item.id !== id);
      running = running.filter((item) => item.id !== id);
    },
    setTimeout,
    setInterval: () => 0,
    WebGL2RenderingContext,
  };
  const document = { readyState: 'loading', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  const context = vm.createContext({ window, document });
  vm.runInContext(SOURCE, context);
  return Object.assign(page, {
    window,
    api: window.__gameperf,
    context,
    calls,
    gl: new WebGL2RenderingContext(),
    advance(ms) { time += ms; },
    /** Delivers one frame with timestamp t. */
    frame(t) {
      time = Math.max(time, t);
      running = queue;
      queue = [];
      while (running.length) running.shift().callback(t);
    },
  });
}

// Values made inside the vm have its own Array and Object; compare their data.
const plain = (value) => JSON.parse(JSON.stringify(value));

test('installs once, hidden, and can be evaluated twice', () => {
  const page = load();
  const first = page.api;
  vm.runInContext(SOURCE, page.context);
  assert.equal(page.window.__gameperf, first);
  assert.ok(!Object.keys(page.window).includes('__gameperf'));
});

test('callbacks of one timestamp are one frame, with the time spent in them', () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  let ran = 0;
  const loop = (cost) => function callback() {
    ran++;
    page.advance(cost);
    raf(callback);
  };
  raf(loop(2));
  raf(loop(3));
  for (const t of [16, 32, 48]) page.frame(t);
  const data = plain(page.api.snapshot());
  assert.deepEqual(data.frames, [16, 32, 48]);
  assert.deepEqual(data.intervals, [16, 16]);
  assert.deepEqual(data.cbMs, [5, 5, 5]);
  assert.equal(data.idle.count, 0);
  assert.equal(ran, 6);
});

test('a frame asked for long after the last one ended is idle, not an interval', () => {
  const page = load();
  const draw = () => {};
  page.window.requestAnimationFrame(draw);
  page.frame(16);
  page.advance(500);
  page.window.requestAnimationFrame(draw);
  page.frame(532);
  const data = plain(page.api.snapshot());
  assert.deepEqual(data.intervals, []);
  assert.deepEqual(data.idle, { count: 1, totalMs: 516 });
});

test('an interval that began before the phase is kept apart, with what happened in it', () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  const loop = () => raf(loop);
  raf(loop);
  page.frame(16);
  page.advance(1);
  page.api.mark('before the reset');
  page.advance(1);
  page.api.reset('next');
  page.frame(1016);
  page.frame(1032);
  const data = plain(page.api.snapshot());
  assert.equal(data.name, 'next');
  assert.deepEqual(data.intervals, [16]);
  assert.deepEqual(data.intervalStarts, [1016]);
  assert.deepEqual(data.cutAtStart, { start: 16, ms: 1000 });
  assert.deepEqual(data.carried.events.map((e) => e.name), ['before the reset']);
});

test('frames that drew are told from those that did not', () => {
  const page = load({ gl: 'light' });
  const { gl } = page;
  let n = 0;
  const loop = () => {
    n++;
    if (n === 1) gl.drawArrays(4, 0, 3);
    if (n === 3) gl.clear(16384);
    page.window.requestAnimationFrame(loop);
  };
  page.window.requestAnimationFrame(loop);
  for (let i = 1; i <= 4; i++) page.frame(i * 16);
  assert.deepEqual(plain(page.api.snapshot()).drew, [1, 0, 1, 0]);
});

test('questions that do not wait are no blocking queries', () => {
  const page = load({ stacks: true });
  const { gl } = page;
  page.window.requestAnimationFrame(() => {
    gl.getProgramParameter({}, 0x91b1);
    gl.getShaderParameter({}, 0x91b1);
    gl.clientWaitSync({}, 0, 0);
    gl.getSyncParameter({}, 0x9114);
    gl.getQueryParameter({}, 0x8867);
    gl.readPixels(0, 0, 1, 1, 6408, 5121, 0);
  });
  page.frame(16);
  let data = plain(page.api.reset('b'));
  assert.equal(data.totals.blockingQueries, 0);
  assert.deepEqual(data.sites, []);
  page.window.requestAnimationFrame(() => {
    gl.getProgramParameter({}, 0x8b82); // LINK_STATUS
    gl.clientWaitSync({}, 1, 1000);
    gl.getQueryParameter({}, 0x8866); // QUERY_RESULT
    gl.readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
  });
  page.frame(32);
  data = plain(page.api.snapshot());
  assert.equal(data.totals.blockingQueries, 4);
  assert.equal(data.sites.filter((s) => s.kind === 'blocking').reduce((total, s) => total + s.count, 0), 4);
});

test('a copy on the GPU is no upload', () => {
  const page = load({ stacks: true });
  const { gl } = page;
  page.window.requestAnimationFrame(() => {
    gl.copyTexImage2D(3553, 0, 6408, 0, 0, 512, 512, 0);
    gl.copyTexSubImage2D(3553, 0, 0, 0, 0, 0, 512, 512);
  });
  page.frame(16);
  const data = plain(page.api.snapshot());
  assert.deepEqual([data.totals.textureUploads, data.totals.textureUploadBytes], [0, 0]);
  assert.deepEqual(data.sites.map((s) => s.kind), ['textureCopy', 'textureCopy']);
});

test('compressed texture sizes, and an unknown format is named once', () => {
  const sizes = (format, width = 120, height = 120) => {
    const page = load();
    page.window.requestAnimationFrame(() => page.gl.texStorage2D(3553, 1, format, width, height));
    page.frame(16);
    const { totals, warnings } = plain(page.api.snapshot());
    return [totals.textureAllocBytes, warnings.filter((w) => w.includes('size table')).length];
  };
  assert.deepEqual(sizes(0x8c4c), [7200, 0]); // SRGB DXT1
  assert.deepEqual(sizes(0x8c4f), [14400, 0]); // SRGB DXT5
  assert.deepEqual(sizes(0x8e8d), [14400, 0]); // SRGB BPTC
  assert.deepEqual(sizes(0x9275), [7200, 0]); // SRGB8 ETC2
  assert.deepEqual(sizes(0x9279), [14400, 0]); // SRGB8 ALPHA8 ETC2 EAC
  assert.deepEqual(sizes(0x93b0), [14400, 0]); // ASTC 4x4
  assert.deepEqual(sizes(0x93d7), [120 / 8 * 120 / 8 * 16, 0]); // ASTC 8x8, sRGB
  assert.deepEqual(sizes(0x93bd), [100 * 16, 0]); // ASTC 12x12
  assert.deepEqual(sizes(0x93d4, 7, 7), [4 * 16, 0]); // ASTC 6x6: partial blocks are whole
  const page = load();
  page.window.requestAnimationFrame(() => {
    page.gl.texStorage2D(3553, 1, 0x1234, 4, 4);
    page.gl.texStorage2D(3553, 1, 0x1234, 8, 8);
  });
  page.frame(16);
  const { totals, warnings } = plain(page.api.snapshot());
  assert.equal(totals.textureAllocBytes, (16 + 64) * 4);
  assert.deepEqual(warnings.filter((w) => w.includes('size table')), ['texture format 0x1234 is not in the size table: counted as 4 bytes a pixel']);
});

test('a phase changes at the next frame, and says what was running then', async () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  const loop = () => raf(loop);
  raf(loop);
  page.frame(16);
  page.advance(1);
  const changed = page.api.nextPhase('next', 1000);
  page.frame(616);
  const result = plain(await changed);
  assert.equal(result.arrived, true);
  // The ending phase keeps the frame that was running; the new one only notes it.
  assert.deepEqual(result.ended.intervals, [600]);
  page.frame(632);
  const data = plain(page.api.snapshot());
  assert.deepEqual([data.name, data.startTime, data.intervals], ['next', 616, [16]]);
  assert.deepEqual(data.cutAtStart, { start: 16, ms: 600 });
});

test('a phase change without a frame tells a missing one from an idle page', async () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  const loop = () => raf(loop);
  raf(loop);
  page.frame(16);
  page.api.pause();
  const tick = setInterval(() => page.advance(50), 5);
  const missing = plain(await page.api.nextPhase('b', 200));
  clearInterval(tick);
  assert.deepEqual([missing.arrived, missing.waiting, missing.since], [false, true, 16]);
  assert.ok(missing.openMs >= 200, String(missing.openMs));

  const idle = load();
  idle.window.requestAnimationFrame(() => {});
  idle.frame(16);
  const started = Date.now();
  const result = plain(await idle.api.nextPhase('b', 60000));
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual([result.arrived, result.waiting], [false, false]);
});

test('cancel works before a callback and inside it', () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  const ran = [];
  page.window.cancelAnimationFrame(raf(() => ran.push('cancelled')));
  page.frame(16);
  assert.deepEqual(plain(page.api.snapshot()).frames, [], 'a cancelled request makes no frame');
  const own = raf(() => {
    page.window.cancelAnimationFrame(own);
    page.advance(4);
    ran.push('own');
  });
  page.frame(32);
  assert.deepEqual(ran, ['own']);
  assert.deepEqual(plain(page.api.snapshot()).cbMs, [4]);
});

test('pause holds the callbacks and resume delivers them, without a stall', () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  let ran = 0;
  const loop = () => {
    ran++;
    raf(loop);
  };
  raf(loop);
  page.frame(16);
  page.api.pause();
  page.frame(32);
  page.frame(48);
  assert.equal(ran, 1);
  page.api.resume();
  page.frame(1000);
  assert.equal(ran, 2);
  assert.deepEqual(plain(page.api.snapshot()).intervals, []);
});

test('draw calls, triangles and instances per frame', () => {
  const page = load();
  const { gl } = page;
  page.window.requestAnimationFrame(() => {
    gl.drawArrays(4, 0, 9); // triangles: 3
    gl.drawElements(5, 6, 0, 0); // strip: 4
    gl.drawRangeElements(6, 0, 9, 5, 0, 0); // fan: 3
    gl.drawArrays(1, 0, 10); // lines: none
    gl.drawArraysInstanced(4, 0, 6, 10); // 20 triangles, 10 instances
    gl.drawElementsInstanced(4, 3, 0, 0, 5); // 5 triangles, 5 instances
    gl.getExtension('ANGLE_instanced_arrays').drawArraysInstancedANGLE(4, 0, 3, 2); // 2 triangles, 2 instances
    const multi = gl.getExtension('WEBGL_multi_draw');
    multi.multiDrawElementsWEBGL(4, [0, 3, 6], 1, 0, [0, 0], 0, 2); // 1 + 2 in one call
    multi.multiDrawArraysInstancedWEBGL(4, [0, 0], 0, [3, 6], 0, [4, 1], 0, 2); // 4 + 2, 5 instances
  });
  page.frame(16);
  const data = plain(page.api.snapshot());
  assert.deepEqual([data.drawCalls, data.triangles, data.instances], [[9], [46], [22]]);
  assert.equal(data.totals.drawCalls, 9);
  assert.equal(page.calls.filter((name) => name.startsWith('draw')).length, 6, 'the real functions still run');
});

test('programs, uploads and allocations', () => {
  const page = load();
  const { gl } = page;
  page.window.requestAnimationFrame(() => {
    gl.linkProgram({});
    gl.drawArrays(4, 0, 3);
    gl.linkProgram({});
    gl.compileShader({});
    gl.getError();
    gl.texImage2D(3553, 0, 32856, 4, 4, 0, 6408, 5121, new Uint8Array(64)); // 64 B
    gl.texImage2D(3553, 0, 32856, 8, 8, 0, 6408, 5121, null); // allocation, 256 B
    gl.texImage2D(3553, 0, 6408, 6408, 5121, { width: 10, height: 5 }); // DOM source, 200 B
    gl.texSubImage2D(3553, 0, 0, 0, 2, 2, 6408, 5126, new Float32Array(16)); // float RGBA, 64 B
    gl.compressedTexImage2D(3553, 0, 33776, 4, 4, 0, new Uint8Array(8)); // 8 B
    gl.texStorage2D(3553, 2, 32856, 4, 4); // (16 + 4) * 4 B
    gl.bufferData(34962, new Float32Array(10), 35044); // 40 B
    gl.bufferData(34962, 1000, 35044); // allocation
    gl.bufferSubData(34962, 0, new Float32Array(10), 2, 3); // 12 B
    gl.generateMipmap(3553);
    gl.renderbufferStorageMultisample(36161, 4, 32856, 640, 480);
  });
  page.frame(16);
  const { totals, events } = plain(page.api.snapshot());
  assert.equal(totals.programsLinked, 2);
  assert.equal(totals.linkedDuringDraw, 1);
  assert.equal(totals.shadersCompiled, 1);
  assert.equal(totals.getErrorCalls, 1);
  assert.equal(totals.textureUploadBytes, 64 + 200 + 64 + 8);
  assert.equal(totals.textureAllocBytes, 256 + 80);
  assert.equal(totals.bufferUploadBytes, 52);
  assert.equal(totals.bufferAllocBytes, 1000);
  assert.equal(totals.generateMipmaps, 1);
  assert.deepEqual(totals.msaaSamples, [{ samples: 4, width: 640, height: 480 }]);
  assert.deepEqual(events.filter((e) => e.type === 'link').map((e) => [e.drawsBefore, e.inRaf]), [[0, true], [1, true]]);
});

test('--gl full counts uploads and binds; off patches nothing', () => {
  const run = (mode) => {
    const page = load({ gl: mode });
    const { gl } = page;
    page.window.requestAnimationFrame(() => {
      gl.uniform1f();
      gl.uniformMatrix4fv();
      gl.uniformBlockBinding();
      gl.useProgram();
      gl.enable();
      gl.drawArrays(4, 0, 3);
    });
    page.frame(16);
    return plain(page.api.snapshot());
  };
  const full = run('full');
  assert.deepEqual(full.perFrame.uniformUploads, [2]);
  assert.deepEqual([full.totals.programSwitches, full.totals.stateChanges], [1, 1]);
  assert.equal(run('light').perFrame, undefined);
  const off = run('off');
  assert.deepEqual([off.totals.drawCalls, off.drawCalls], [0, [0]]);
});

test('marks belong to their phase', () => {
  const page = load();
  page.api.mark('one');
  assert.equal(page.api.hasMark('one'), true);
  const ended = plain(page.api.reset('b'));
  assert.equal(ended.events[0].name, 'one');
  assert.equal(page.api.hasMark('one'), false);
});

test('2D canvases are counted by size, those made in the phase apart', () => {
  const page = load();
  const Canvas = page.window.HTMLCanvasElement;
  const kept = [new Canvas(100, 100), new Canvas(100, 100), new Canvas(512, 256), new Canvas()];
  for (const canvas of kept.slice(0, 3)) canvas.getContext('2d');
  kept[3].getContext('webgl2');
  assert.equal(plain(page.api.reset('next')).canvas2d.createdCount, 3);
  kept[0].getContext('2d'); // asked again: not a new context
  const late = new Canvas(64, 64);
  late.getContext('2d');
  const data = plain(page.api.snapshot());
  assert.deepEqual(data.contexts.map((c) => c.type), ['webgl2']);
  assert.deepEqual(data.canvas2d.alive, [[100, 100, 2], [512, 256, 1], [64, 64, 1]]);
  assert.deepEqual([data.canvas2d.createdCount, data.canvas2d.created], [1, [[64, 64, 1]]]);
  assert.equal(data.sites, undefined, 'no call sites without the switch');
});

test('call sites are grouped by stack, with the bytes the counters added', () => {
  const page = load({ stacks: true });
  const { gl } = page;
  const canvas = new page.window.HTMLCanvasElement(8, 8);
  page.window.requestAnimationFrame(function drawFrame() {
    for (let i = 0; i < 3; i++) {
      (function uploadHere() {
        gl.texImage2D(3553, 0, 32856, 4, 4, 0, 6408, 5121, new Uint8Array(64));
      })();
    }
    gl.texImage2D(3553, 0, 32856, 8, 8, 0, 6408, 5121, null);
    gl.bufferData(34962, new Uint8Array(65536), 35044);
    gl.bufferData(34962, new Uint8Array(100), 35044);
    gl.linkProgram({});
    gl.getError();
    canvas.getContext('webgl2');
  });
  page.frame(16);
  const data = plain(page.api.snapshot());
  const of = (kind) => data.sites.filter((site) => site.kind === kind);
  assert.deepEqual(data.sites.map((s) => s.kind).sort(), ['blocking', 'bufferUpload', 'getContext', 'linkProgram', 'textureAlloc', 'textureUpload']);
  const [upload] = of('textureUpload');
  assert.deepEqual([upload.fn, upload.count, upload.bytes], ['texImage2D', 3, 192]);
  assert.match(upload.stack[0], /uploadHere/);
  assert.match(upload.stack[1], /drawFrame/);
  assert.ok(upload.stack.every((line) => !line.includes('evalmachine')), upload.stack.join('\n'));
  assert.deepEqual([of('textureAlloc')[0].bytes, of('bufferUpload')[0].bytes, of('bufferUpload')[0].count], [256, 65536, 1]);
  assert.equal(of('blocking')[0].fn, 'getError');
  assert.equal(of('linkProgram')[0].bytes, null);
  assert.ok(data.events.find((e) => e.type === 'link').stack.length > 0);
  assert.equal(data.totals.textureUploadBytes, 192, 'the counters are as without call sites');
  assert.equal(plain(page.api.reset('b')).sites.length, 6);
  assert.deepEqual(plain(page.api.snapshot()).sites, []);
});

test('the number of distinct call sites is capped and said', () => {
  const page = load({ stacks: true });
  const { gl } = page;
  // 301 functions of different names: 301 different stacks.
  for (let i = 0; i < 301; i++) {
    const name = `site${i}`;
    ({ [name]() { gl.getError(); } })[name]();
  }
  const data = plain(page.api.snapshot());
  assert.equal(data.sites.length, 300);
  assert.deepEqual(data.sitesCapped, ['blocking']);
});

test('the salt goes into every main(), changes nothing else and keeps the line numbers', () => {
  const page = load({ salt: 4242 });
  const { gl } = page;
  const sent = [];
  const make = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    return sent.at(-1);
  };
  page.onSource = (source) => sent.push(source);
  const vertex = '#version 300 es\n// void main() { in a comment\nvoid main() {\n  gl_Position = vec4(0);\n}';
  const fragment = '#version 300 es\nprecision mediump float;\nout vec4 o;\nvoid main(void){ o = vec4(1); }';
  const old = 'precision mediump float;\n#ifdef A\nvoid main() { gl_FragColor = vec4(1); }\n#else\nvoid main() { gl_FragColor = vec4(0); }\n#endif';
  const [v, f, o] = [make(0x8b31, vertex), make(0x8b30, fragment), make(0x8b30, old)];
  assert.equal(v, vertex.replace('void main() {\n', 'void main() { if (gl_DepthRange.far < -4242.0) return; \n'));
  assert.ok(f.includes('void main(void){ if (gl_FragCoord.x < -4242.0) return;  o = vec4(1); }'), f);
  assert.equal(o.split('if (gl_DepthRange.far < -4242.0) return;').length, 3);
  assert.equal(make(0x8b31, 'void helper() {}'), 'void helper() {}');
  assert.deepEqual(plain(page.api.saltInfo()), { sources: 4, salted: 3 });
});

test('with a virtual clock the page sees fixed steps', () => {
  const page = load({ virtualClockFps: 50 });
  const { window } = page;
  const stamps = [];
  const times = [];
  const loop = (stamp) => {
    stamps.push(stamp);
    times.push(window.performance.now());
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  for (const t of [16, 500, 517]) page.frame(t);
  assert.deepEqual(stamps, [1020, 1040, 1060]);
  assert.ok(times.every((time, i) => time > stamps[i] && time < stamps[i] + 0.1), String(times));
  assert.ok(window.performance.now() > times[2], 'every call moves the clock');
  assert.deepEqual(plain(page.api.snapshot()).intervals, [484, 17], 'the hooks measure real time');
});

test('holdAt lets the page draw up to a frame and resume lets it go on', async () => {
  const page = load();
  const raf = page.window.requestAnimationFrame;
  let ran = 0;
  const loop = () => {
    ran++;
    raf(loop);
  };
  raf(loop);
  const held = page.api.holdAt(3);
  for (let t = 1; t <= 6; t++) page.frame(t * 16);
  assert.equal(await held, 3);
  assert.equal(ran, 3);
  page.api.resume();
  page.frame(200);
  assert.equal(ran, 4);
});

test('the speed meter runs every 4th frame in a callback of its own, only when asked for', () => {
  const off = load();
  off.frame(16);
  assert.equal(off.api.snapshot().meter, undefined);

  // The fake clock stands still unless the page advances it: the search for its step must end.
  const page = load({ meter: true });
  const raf = page.window.requestAnimationFrame;
  const loop = () => {
    page.advance(5);
    raf(loop);
  };
  raf(loop);
  for (let i = 1; i <= 9; i++) page.frame(i * 16);
  const data = plain(page.api.snapshot());
  assert.equal(data.meter.ms.length, 2);
  assert.equal(data.meter.stepMs, null);
  assert.equal(data.meter.iterations, 100000);
  assert.deepEqual(data.cbMs, Array(9).fill(5), 'the meter is in no script time');
  page.api.stopMeter();
  for (let i = 10; i <= 20; i++) page.frame(i * 16);
  assert.equal(page.api.snapshot().meter.ms.length, 2);
});
