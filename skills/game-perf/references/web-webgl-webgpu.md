# Raw WebGL2 / WebGPU and the browser

Checked against: WebGL 2.0 specification and Khronos extension registry, WebGPU Editor's Draft of 2026-12-28, MDN, Chrome developer docs, Chromium `main` switches, GPUWeb implementation status (edited 2026-10-02); read 2026-12-30. Extension availability figures are survey data and move: always test `getExtension` / `adapter.features` at run time.

Holds for every web engine. Classes: **lossless** = same image by construction or within same-build noise; **near-lossless** = differences the eye cannot resolve under stated conditions, needs side-by-side proof and the user's consent; **lossy** = visible trade, only on explicit request. "parity" = `parity.mjs check`; "ab" = `probe.mjs --ab-off/--ab-on`.

## Measure

Run `env.mjs` first, then `probe.mjs` (`--headed` when the user's own experience is the question, `--uncapped` when both states sit at the refresh interval, `--gl full` for count runs only).

| Number | How | Limit |
|---|---|---|
| Frame interval | `probe.mjs`; in page: difference of `requestAnimationFrame` timestamps | timestamp marks the previous frame's end; quantized to the refresh rate |
| CPU submit time | `performance.now()` around the frame callback; `--cpu-profile` | says nothing about GPU time |
| Long frames | `PerformanceObserver` type `long-animation-frame` (frames over 50 ms; `blockingDuration`, `scripts[]`) | feature-detect via `PerformanceObserver.supportedEntryTypes`; script fields name the entry point, not the slow callee; none for workers or cross-origin frames |
| GPU time, WebGL2 | `EXT_disjoint_timer_query_webgl2`: `beginQuery(ext.TIME_ELAPSED_EXT, q)` … `endQuery`; read later when `QUERY_RESULT_AVAILABLE`; discard if `GPU_DISJOINT_EXT` | mostly desktop Chromium; rare on Firefox, Safari, Android |
| GPU time, WebGPU | feature `timestamp-query`, `timestampWrites` on a pass, `resolveQuerySet`, map | optional feature; Chrome quantizes to 100 µs (developer-features flag lifts it) |
| Draw calls, links, uploads, blocking queries | `probe.mjs` `gl.*` | - |

Budgets: 60 Hz 16.7 ms, 90 Hz 11.1 ms, 120 Hz 8.3 ms, 144 Hz 6.9 ms. Never assume 16.7: take `dt` from timestamps.

## Hitches

1. **Waiting for shader compile / link.** Confirm by: `linkedDuringDraw`, `blockingQueryMs` in `stalls.list[].causes`.
2. **Synchronous GPU-process round trips** (table below). Confirm by: `blockingQueryMs`; CPU profile with time inside the GL call.
3. **Texture decode, conversion, upload, mipmap generation** on the main thread. Confirm by: `textureUploadBytes` in the stall.
4. **WebGPU pipelines created synchronously in the frame.** Confirm by: `--stacks`, CPU profile at `createRenderPipeline` / first `submit`.
5. **Large buffer uploads, reallocation** (`bufferData` with a new size, new render targets on resize). Confirm by: `bufferUploadBytes`, `msaaSamples[]` changing mid-play.
6. **Script, parse, layout, GC.** Confirm by: `long[]` entries with no GL activity; heap drops.
7. **Context / device lost and recreation.** Confirm by: `webglcontextlost` / `device.lost` log lines.

### Blocking calls (remove from the frame loop)

| Call | Instead |
|---|---|
| `getError`, `checkFramebufferStatus` | debug builds only |
| `getParameter` / `get*Parameter` | read once at start, cache |
| `getShaderParameter(COMPILE_STATUS)`, `getProgramParameter(LINK_STATUS)`, info logs, `ACTIVE_UNIFORMS`, uniform / attribute lookups while the link runs | see below; cache locations |
| `readPixels` to an array, `finish`, `getBufferSubData` without a fence | PBO + fence (below) |

Compile: call `compileShader` on all shaders, then `linkProgram` on all programs, then query; check `LINK_STATUS` first and shader logs only on failure. With `KHR_parallel_shader_compile`:

```js
const ext = gl.getExtension('KHR_parallel_shader_compile');
// each frame, without blocking:
if (!ext || gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR)) { /* LINK_STATUS, then draw */ }
```

The extension only adds the non-blocking question; it is present on Safari and most Windows / macOS Chromium, about absent on Firefox and Android, a minority on Linux. Without it: link everything behind the loading screen, never first use in play.

Read-back: `readPixels` into a `PIXEL_PACK_BUFFER`, `fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)`, `flush()`, poll `clientWaitSync(sync, 0, 0)` on later frames (timeout may not exceed `MAX_CLIENT_WAIT_TIMEOUT_WEBGL`), then `getBufferSubData`.

### Shader cost and caches

- ANGLE translates GLSL to the backend (D3D9/11, desktop GL, GLES, Vulkan, Metal). The D3D11 path goes through HLSL and `D3DCompile`, typically the slowest; large inlined shaders and loops suffer most. Read the backend from the renderer string and measure on the user's.
- Chrome keeps a GPU shader / program disk cache and drivers keep their own; clearing one does not clear the other. A second run, or a fresh browser profile, is **not** a cold run: use `probe.mjs --cold`, which salts the sources.
- A changed shader source misses every cache: first session after each release is cold.

### Textures

- `texImage2D` from an `<img>` can decode (and convert) synchronously during the call, also in Blink. Use `createImageBitmap(blob, { imageOrientation, premultiplyAlpha, colorSpaceConversion })`, in a worker to be sure the decode is off the main thread. `UNPACK_FLIP_Y` / premultiply do not apply to bitmaps: set the options to reproduce the old result exactly (parity).
- `texStorage2D` + `texSubImage2D` allocates once (immutable). Image / video uploads through `texSubImage2D` can be slower than `texImage2D`: measure.
- Upload before drawing starts, or spread across frames with a byte budget.
- `generateMipmap` costs time at upload and fails (`INVALID_OPERATION`) on compressed formats: ship their mips in the file. Drop mips only for never-minified 2D.
- Compressed formats (typically 4x or more less GPU memory than RGBA8, less upload work; **encoding is lossy**):

| Extension | WebGPU feature | Typical hardware |
|---|---|---|
| `WEBGL_compressed_texture_s3tc`, `_s3tc_srgb`, `EXT_texture_compression_rgtc`, `EXT_texture_compression_bptc` | `texture-compression-bc` | desktop |
| `WEBGL_compressed_texture_etc` (ETC2 / EAC) | `texture-compression-etc2` | mobile |
| `WEBGL_compressed_texture_astc` | `texture-compression-astc` | mobile |

An exposed extension may still be emulated (seen with ETC / ASTC on Linux desktop drivers): prefer BC / S3TC there.

## Steady cost

Find the side: render at half the canvas size (diagnosis only). Faster = fill / bandwidth. Same = CPU submission or vertices.

1. **Pixels**: backing store (`canvas.width x height`) larger than shown; full `devicePixelRatio` on dense screens; several full-screen passes; MSAA on every intermediate target. Confirm by: the half-size test; compare backing size with CSS size x DPR (`gl.contexts[]`).
2. **Overdraw**: blended particles and quads, opaque drawn back to front. Confirm by: `--ablate` the layer; view a count of fragments with additive constant colour.
3. **Early depth test defeated**: `discard`, writing `gl_FragDepth`, alpha-to-coverage (modifies coverage). Confirm by: ab with the state off on a test build.
4. **Draw calls**: every call is validated by the browser and crosses to the GPU process. Confirm by: CPU-bound and `drawCalls` in the thousands; time scales with calls, not pixels.
5. **State churn**: program, texture, buffer and VAO switches; re-specifying `vertexAttribPointer` each draw. Confirm by: `--gl full` bind counts.
6. **Vertex load**: no culling, no index buffer. Confirm by: triangles unchanged when looking away.
7. **Framebuffer load / store on tile GPUs**: depth and MSAA contents kept that nobody reads. Confirm by: ab with `invalidateFramebuffer`.

## Fixes

| Fix | Use when | Class | Prove it |
|---|---|---|---|
| Parallel compile + warm-up draw behind loading | link hitches | lossless | `--cold`: `linkedDuringDraw` 0; parity |
| Remove / cache blocking queries; fence read-back (result arrives frames later) | stalls in GL calls | lossless | `blockingQueryMs`; behaviour of the consumer |
| `createImageBitmap` in a worker, upload budget | load / streaming hitches | lossless if options match | parity |
| Cull off-screen objects | CPU or vertex bound | lossless | parity along a camera path |
| VAO per mesh, static; state sorting of opaque draws | state churn | lossless | parity; ab |
| UBO for per-frame / per-material data | many uniform calls | lossless | uniform upload count; parity |
| Instancing (`drawElementsInstanced`) | repeated geometry | lossless if opaque | parity |
| `WEBGL_multi_draw` (rare on Firefox: keep the loop) | many draws sharing state | lossless | parity; CPU time |
| Draw opaque front to back, then alpha-tested, then blended | opaque overdraw | lossless | parity; ab |
| Depth pre-pass (identical positions) | costly fragments; on tile GPUs with hidden-surface removal it may lose | lossless | parity; ab on the target GPU |
| `invalidateFramebuffer` on depth / MSAA after last use | tile GPUs | lossless | parity |
| Exact device-pixel canvas size (`ResizeObserver`, `device-pixel-content-box`); resize just before drawing | backing size off by rounding | changes resampling (sharper, no moiré) | user looks |
| Skip the whole draw when nothing changed (a partial redraw needs `preserveDrawingBuffer`) | static screens | lossless | parity |
| Move simulation, or rendering (`transferControlToOffscreen`), to a worker | main thread blocks frames | lossless picture | LoAF, frame p99 |
| Texture atlas | bind churn | near-lossless (mip bleeding) | parity with mips |
| Lower backing size / DPR, fewer MSAA samples, smaller shadow or effect buffers, compressed texture conversion, lower precision | last resort | **lossy** | user request only |

`OffscreenCanvas` buys a main thread free of rendering; it does not shorten GPU time. Cost: no DOM in the worker, input and state must be messaged across, and the canvas cannot be taken back.

MSAA: the `antialias` attribute is fixed at context creation. For targets: `renderbufferStorageMultisample` then `blitFramebuffer` to resolve; samples up to `MAX_SAMPLES`.

## Context attributes

| Attribute | Note |
|---|---|
| `powerPreference: 'high-performance'` | a hint; may pick the discrete GPU on dual-GPU machines; costs battery |
| `antialias` | default true |
| `alpha` | `alpha: false` can be expensive on some platforms; keep true and write 1.0 |
| `preserveDrawingBuffer` | true can cost a lot on some hardware; leave false and read pixels in the frame callback |
| `desynchronized` | lower latency hint; may tear, restricts overlays; check `getContextAttributes()`. Not lossless |
| `failIfMajorPerformanceCaveat` | null context instead of a dramatically slow one |
| `depth`, `stencil` | ask only for what you use |

Context loss: call `preventDefault()` in `webglcontextlost` or no restore comes; recreate every GL object on `webglcontextrestored`; test with `WEBGL_lose_context`. WebGPU: `device.lost` resolves; request a new adapter / device.

## Software rendering

- Read `WEBGL_debug_renderer_info` → `UNMASKED_RENDERER_WEBGL` (may be unavailable under privacy settings). `SwiftShader`, `llvmpipe`, `Basic Render` / WARP = software: milliseconds are meaningless, use counts.
- WebGPU: `adapter.info.isFallbackAdapter`.
- Chrome has deprecated the automatic SwiftShader fallback for WebGL: context creation is set to fail instead (`--enable-unsafe-swiftshader` opts back in, for test machines). Handle a null context; do not assume either behaviour.
- A user on software rendering: check `chrome://gpu`, hardware acceleration setting, blocklisted driver.

## Throttling (rule out before blaming code)

| Cause | Effect |
|---|---|
| Hidden tab | rAF paused; timers at most once per second, chained timers once per minute after 5 minutes hidden |
| Occluded or minimised window | treated as background |
| Chrome Energy Saver | lower display refresh rate, which `requestAnimationFrame` follows; on while unplugged if the user chose so. To test: switch it on in the settings with "when unplugged", or enable `chrome://flags/#battery-saver-mode-available` and use "Toggle battery saver mode" on `chrome://discards` |
| Safari / iOS low-power mode | rAF capped at 30 fps |
| High refresh display | 120+ callbacks per second: frame-counted motion runs fast, budget halves |

## WebGPU

Support (check date): Chrome / Edge on Windows x86, macOS, ChromeOS; Android 12+ on most Arm / Qualcomm / Intel GPUs; Linux only Intel Gen12+ and NVIDIA on Wayland. Safari 26+ (macOS, iOS, iPadOS, visionOS 26). Firefox on Windows and Apple-silicon macOS; Linux and Android not in release. Keep a fallback.

- Adapter: `navigator.gpu.requestAdapter({ powerPreference })` may resolve `null`. `'high-performance'` only if needed (battery; more device loss).
- Pipelines: create with `createRenderPipelineAsync` / `createComputePipelineAsync` at load; the synchronous forms can stall. Cache by descriptor; never create per frame.
- Explicit pipeline layouts (not `layout: 'auto'`) so bind groups are shared. Group by change frequency: 0 frame, 1 material, 2 draw. Create bind groups once, use dynamic offsets for per-draw data.
- Uploads: `queue.writeBuffer` by default; `mappedAtCreation` for static data; a staging-buffer ring only when profiled writes are the cost.
- Render bundles replay recorded draws and cut JS time for stable scenes (lossless). They cannot set viewport, scissor, blend constant or stencil reference, and pipeline / bind group / buffers are cleared before and after `executeBundles`.

## Chrome flags for measuring

Pass with `probe.mjs --flag`, `--gpu`, `--uncapped`. Never ship or tell players to use them.

| Flag | Effect |
|---|---|
| `--disable-frame-rate-limit` | no frame limiting; implies `--disable-gpu-vsync` |
| `--disable-gpu-vsync` | presentation not synced to vblank |
| `--use-angle=d3d11 \| metal \| vulkan \| gl \| swiftshader \| d3d11-warp` | backend; compare only within one |
| `--headless` (`=new` also accepted) | the real browser without a window; the old mode is only `chrome-headless-shell` |
| `--enable-gpu` | headless: stop forcing software GL (Linux needs X or `--use-angle=vulkan`) |
| `--ignore-gpu-blocklist` | use a blocklisted GPU; results do not represent users |
| `--disable-background-timer-throttling`, `--disable-backgrounding-occluded-windows`, `--disable-renderer-backgrounding` | keep an automated window running |

`chrome://gpu` shows what is hardware accelerated, the ANGLE backend and driver workarounds.

## Traps

- `gl.finish()` / `readPixels` for timing changes what you measure; use timer queries or whole-frame intervals.
- A capped frame rate hides GPU gains: compare `--uncapped` or GPU time.
- Query results never arrive in the frame that issued them; a loop that spins on them never ends.
- Timing with `--gl full` or DevTools open includes their overhead.
- Comparing across backends, DPRs, window sizes or power states compares machines, not changes.
- Sharing one GPU with other tabs or apps: rerun when `validity.warnings` says the reference workload moved.
