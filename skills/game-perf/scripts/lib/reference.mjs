// What the browser draws with, and the fixed reference workload that times the machine.
// Each question is asked in a blank tab of its own, so nothing of the page under test is touched.

import { session } from './cdp.mjs';

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|\bwarp\b/i;

export const isSoftwareRenderer = (renderer) => SOFTWARE.test(renderer ?? '');

export async function withBlankTab(cdp, task) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  try {
    const tab = session(cdp, await cdp.attachToTarget(targetId));
    return await task(tab);
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

// Runs in the page.
async function describeGraphics() {
  const read = (type) => {
    const gl = document.createElement('canvas').getContext(type);
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      vendor: gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
      renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    };
  };
  const webgl2 = read('webgl2');
  const webgl = webgl2 ?? read('webgl');
  return { webgl, webgl2: Boolean(webgl2) };
}

// Runs in the page. navigator.gpu exists only in a secure context, which about:blank is not.
async function hasWebGpu() {
  if (!window.isSecureContext) return null;
  try {
    return Boolean(navigator.gpu && (await navigator.gpu.requestAdapter()));
  } catch {
    return false;
  }
}

/**
 * `localUrl` is a page of the debugging port itself: a secure context reached without any outside
 * request. Without it WebGPU availability is null (unknown).
 */
export async function queryGpu(cdp, { localUrl } = {}) {
  const graphics = await withBlankTab(cdp, async (tab) => {
    const found = await tab.evaluate(`(${describeGraphics})()`, { timeoutMs: 60000 });
    let webgpu = null;
    if (localUrl) {
      await tab.send('Page.enable');
      await tab.send('Page.navigate', { url: localUrl });
      for (let attempt = 0; attempt < 20 && webgpu === null; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        webgpu = await tab.evaluate(`(${hasWebGpu})()`, { timeoutMs: 30000 }).catch(() => null);
      }
    }
    return { ...found, webgpu };
  });
  let system = null;
  try {
    const { gpu } = await cdp.send('SystemInfo.getInfo');
    system = {
      devices: gpu.devices.map((d) => ({ vendor: d.vendorString, device: d.deviceString, driverVersion: d.driverVersion })),
      renderer: gpu.auxAttributes?.glRenderer ?? null,
    };
  } catch {
    // Not every DevTools endpoint offers SystemInfo.
  }
  const renderer = graphics.webgl?.renderer ?? system?.renderer ?? null;
  return { ...graphics, system, renderer, vendor: graphics.webgl?.vendor ?? null, software: isSoftwareRenderer(renderer) };
}

// Runs in the page.
function referenceWorkload({ width, height, warmup, frames, syncEachFrame }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  document.body.append(canvas);
  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
  });
  if (!gl) return null;
  const build = (vertex, fragment) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    return program;
  };
  const fill = build(
    'void main() { vec2 p = vec2((gl_VertexID & 1) << 2, (gl_VertexID & 2) << 1) - 1.0; gl_Position = vec4(p, 0.0, 1.0); }',
    `uniform float u_seed; out vec4 color;
     void main() {
       vec2 p = gl_FragCoord.xy * 0.004 + u_seed;
       float sum = 0.0;
       for (int i = 0; i < 24; i++) {
         p = vec2(sin(p.y * 1.7) + p.x * 0.5, cos(p.x * 1.3) + p.y * 0.5);
         sum += p.x * p.y;
       }
       color = vec4(vec3(fract(sum) * 0.03), 1.0);
     }`,
  );
  const quad = build(
    `uniform vec2 u_offset;
     void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 0.01; gl_Position = vec4(p + u_offset, 0.0, 1.0); }`,
    'out vec4 color; void main() { color = vec4(0.5); }',
  );
  const seed = gl.getUniformLocation(fill, 'u_seed');
  const offset = gl.getUniformLocation(quad, 'u_offset');
  const pixel = new Uint8Array(4);
  const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

  const time = (program, frame) => {
    gl.useProgram(program);
    const render = (count) => {
      for (let i = 0; i < count; i++) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        frame(i);
        if (syncEachFrame) flush();
      }
      flush(); // reading one pixel waits for the GPU to finish; gl.finish() does not reliably
    };
    render(warmup);
    const start = performance.now();
    render(frames);
    return (performance.now() - start) / frames;
  };

  gl.viewport(0, 0, width, height);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  const fillMs = time(fill, (i) => {
    for (let layer = 0; layer < 30; layer++) {
      gl.uniform1f(seed, layer * 0.13 + i * 0.01);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  });
  gl.disable(gl.BLEND);
  const drawMs = time(quad, () => {
    for (let call = 0; call < 2000; call++) {
      gl.uniform2f(offset, (call % 50) / 25 - 1, Math.floor(call / 50) / 20 - 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  });
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.remove();
  return { fillMs, drawMs, frames };
}

/** Milliseconds per frame of the two reference scenes, or null without WebGL2. */
export function runReference(cdp, { software = false } = {}) {
  // A software renderer takes seconds per frame: fewer frames, enough to exercise the path.
  const options = {
    width: 1280, height: 720,
    ...(software ? { warmup: 1, frames: 3, syncEachFrame: true } : { warmup: 10, frames: 30, syncEachFrame: false }),
  };
  return withBlankTab(cdp, (tab) => tab.evaluate(`(${referenceWorkload})(${JSON.stringify(options)})`, { timeoutMs: 180000 }));
}

/** Warnings when the reference workload changed by more than 10 % between two runs. */
export function referenceDrift(before, after) {
  if (!before || !after) return [];
  return ['fillMs', 'drawMs']
    .filter((key) => before[key] > 0 && Math.abs(after[key] - before[key]) / before[key] > 0.1)
    .map((key) => `the reference workload moved during the run (${key} ${before[key].toFixed(2)} -> ${after[key].toFixed(2)} ms): `
      + 'something else used the GPU, repeat the timings');
}
