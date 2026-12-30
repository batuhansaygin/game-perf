# Web engines: Babylon.js, PlayCanvas, PixiJS, Phaser, Unity and Godot web exports

Checked against: Babylon.js 9.40.0, PlayCanvas 2.25.0, PixiJS 8.24.0, Phaser 4.3.0, Unity 6.7 LTS (6000.7) docs, Godot 4.8-stable; 2026-12-30. Read the project's version first: Phaser 3 and PixiJS 7 APIs differ.

## Measure

All of these draw through WebGL or WebGPU, so `probe.mjs` counts (draw calls, triangles, links, uploads, stalls) work unchanged. Confirm they are non-zero (a renderer in a worker is a different global). Use `--ab-off` / `--ab-on` with the engine's own switch; `--freeze` with its pause.

| Engine | Own counters | Profiler / overlay | Freeze for shots |
|---|---|---|---|
| Babylon.js | `new SceneInstrumentation(scene)`: `drawCallsCounter`, `frameTimeCounter`, `renderTimeCounter`, `activeMeshesEvaluationTimeCounter` and others (each timer needs its `capture…Time = true`). `new EngineInstrumentation(engine)`: `captureGPUFrameTime` → `gpuFrameTimeCounter` (nanoseconds, needs GPU timer queries), `captureShaderCompilationTime`. `scene.getActiveIndices()/3`, `scene.getActiveMeshes().length`. Read `.current` / `.lastSecAverage` after render | `ShowInspector(scene)` from `@babylonjs/inspector` | `engine.stopRenderLoop()` + one `scene.render()` with animations stopped |
| PlayCanvas | `app.stats`: `drawCallCount`, `cpuUpdateTime`, `cpuRenderTime`, `gpuFrameTime` (only after `app.graphicsDevice.gpuProfiler.enabled = true`), `vramTotalBytes`, `shaders.linked`, `shaders.compileTime`. `primitiveCount` is 0 outside debug builds | `new MiniStats(app)`; Editor Launch menu: Profiler, Mini stats | `app.timeScale = 0` |
| PixiJS | no draw counter: use the probe. `renderer.limits.maxBatchableTextures` | PixiJS DevTools extension | `app.ticker.stop()` then `app.render()` |
| Phaser | `game.loop.actualFps`; `game.renderer.renderNodes.setDebug(true)`, after the frame `renderNodes.debugToString()` shows where batches split | arcade `debug` off while timing | `game.loop.sleep()` |
| Unity web | `ProfilerRecorder` on `ProfilerCategory.Render`, release players too: `Draw Calls Count`, `SetPass Calls Count`, `Batches Count`, `Triangles Count` | Development Build + Autoconnect Profiler; `Show Diagnostic Overlay` (heap, load times, FPS, stalls). Frame Debugger does not work on Web | `Time.timeScale = 0` |
| Godot web | `Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME / RENDER_TOTAL_PRIMITIVES_IN_FRAME / TIME_PROCESS / TIME_PHYSICS_PROCESS)`; export to the page with `JavaScriptBridge`. Some monitors return 0 in release | Debug export run from the editor connects its debugger (Profiler, Monitors) over WebSocket | `get_tree().paused = true` |

Browser profiler on wasm builds: only the engine's compiled functions, no scene objects, scripts or GPU time per object. Unity names appear only with `Debug Symbols` = Embedded (profiling build, not release). Use the engine profiler to attribute, the probe to count.

## Hitches

Ranked by how often to suspect them; the measurement decides.

1. **Program compile/link on first sight** of a material, light count or feature. Confirm by `stalls.list[].causes` and `events.programs` with `duringDraw`, on a `--cold` run.
   - Babylon: parallel compile (`KHR_parallel_shader_compile`) is used when present; a mesh whose first effect is not ready is not drawn; on recompile the old effect stays (`allowShaderHotSwapping`).
   - PlayCanvas: lazy compile; `app.precompile()` compiles everything in the camera layers together.
   - Phaser: `render.maxLights` is compiled into shaders; lighting on/off changes shader.
   - Unity: WebGL compiles synchronously. Profiler marker `Shader.CreateGPUProgram`.
   - Godot: Compatibility renderer only: no ubershaders, no shader baker, no shader cache on web. Every page load compiles again.
2. **Texture / buffer upload on first visibility.** Confirm by upload bytes inside the stall. PixiJS: textures upload on first render unless prepared.
3. **Re-upload after eviction.** PixiJS GC checks every 30 s and frees GPU resources idle 60 s. Confirm by: hitch only when something returns after more than a minute.
4. **Garbage collection.** Confirm by heap drop in the stall plus allocation sites in the CPU profile. Unity web collects only at the end of a frame (not incrementally): heavy per-frame allocation also grows memory inside one frame.
5. **Text re-render.** PixiJS `Text`/`HTMLText` and Phaser `Text` redraw a canvas and upload on every change. Confirm by upload bytes following the HUD's update rate.
6. **Main-thread load/parse/decode** on level change. Confirm by `long` tasks naming the script.
7. **Churn:** destroying or creating hundreds of objects or textures in one frame. Confirm by long task at the despawn/spawn moment.
8. **Scene-wide material invalidation** (Babylon batch changes, light or fog toggles in any engine). Confirm by `programs` or a long task right after the toggle.

## Steady cost

Split CPU from GPU first (SKILL.md step 4). Then:

1. **Fill**: device-pixel-ratio rendering, overdraw of blended sprites/particles, full-screen filters, post effects. Confirm by shrinking the render resolution as a test only.
2. **Draw calls / batch breaks.** Confirm by `perFrame.drawCalls`, then `--ablate`.
   - PixiJS breaks on: more texture sources than `maxBatchableTextures`, blend mode change, topology change, filters, masks, `ParticleContainer`, custom-shader or large Mesh/Graphics, render-group boundary. Mixing Sprite, small Graphics, Text and BitmapText does not break a batch.
   - Phaser breaks on: different shader family, filters, blend mode, lighting or self-shadow setting, round-pixels behaviour, a full batch (16384 quads). Lit objects get no multi-texture batching. `render.autoMobileTextures` (default true) means 1 texture per batch on iOS/Android.
   - Babylon / PlayCanvas: one draw per submesh / mesh instance and pass (shadows add passes).
3. **CPU per object**: transforms, culling, sorting. Babylon: `activeMeshesEvaluationTimeCounter`. PlayCanvas: MiniStats CPU rows. Phaser: cameras do not cull sprites, only `TilemapLayer` culls; off-screen objects still cost.
4. **Input picking**: Babylon ray-picks on pointer move; PixiJS walks the tree. Confirm by frame time rising only while the pointer moves.
5. **Per-frame uploads**: dynamic buffers, redrawn Graphics, render textures. Confirm by `bufferUploadBytes` / `textureUploadBytes`.
6. **Scripts and physics.** Confirm by `--cpu-profile` or the engine's physics counter.

## Fixes

Classes: **lossless**, **near-lossless** (needs side-by-side proof and consent), **lossy** (only on request). "Proof" always includes `parity.mjs check`; extra checks below.

| Fix | Engine | Use when | Class | Extra proof |
|---|---|---|---|---|
| `mesh.freezeWorldMatrix()` | Babylon | static meshes, CPU bound | lossless if it never moves | scenes after every event that might move it |
| `material.freeze()` | Babylon | uniforms/defines stable | lossless if nothing changes | change lights/fog/time of day; frozen material shared by morphed meshes renders stale |
| `scene.freezeActiveMeshes()` | Babylon | fixed camera and set | lossless only then; otherwise meshes go missing | shots from several camera poses |
| `skipPointerMovePicking = true` | Babylon | no hover logic | lossless picture, removes move events | test hover, cursor |
| `blockMaterialDirtyMechanism = true` around a bulk change, then `false` | Babylon | load/level switch hitch | lossless | after re-enable |
| `scene.performancePriority = Intermediate` / `Aggressive` | Babylon | many meshes, CPU bound | not lossless by construction: freezes materials, `autoClear` off; Aggressive skips frustum clipping and bounds sync; new meshes not pickable | moving scenes, sky edges (smear), picking |
| Instances / `thinInstanceSetBuffer` | Babylon | repeated mesh | lossless after proof | transparency order; a negative-scale instance disables backface culling; thin instances draw all or none |
| `await material.forceCompilationAsync(mesh, {useInstances, clipPlane})`, `await scene.whenReadyAsync()` behind the loader | Babylon | first-sight hitch | lossless | `--cold` stalls; load time |
| WebGPU `asynchronousPipelineCreation` | Babylon | pipeline hitches | near-lossless: meshes omitted until ready | frames during first sight |
| `SceneOptimizer`, `engine.setHardwareScalingLevel(>1)` | Babylon | last resort | lossy | |
| Batch groups: `app.batcher.addGroup(...)` + `batchGroupId`, static | PlayCanvas | many meshes, same material/layer | lossless after proof | transparency order; big `maxAabbSize` hurts culling; 65535 vertex limit |
| `meshInstance.setInstancing(vb)` | PlayCanvas | repeated mesh | lossless after proof | instanced draws are not frustum-culled by default |
| `await app.precompile()` under an HTML loader (canvas renders nothing meanwhile) | PlayCanvas | first-sight hitch | lossless | `--cold` |
| `asset.preload = true`; `app.preload()` | PlayCanvas | mid-game loads | lossless | load time |
| `autoRender = false` + `renderNextFrame` | PlayCanvas | mostly still screens | lossless if every change requests a frame | idle animations |
| Basis / KTX2 textures (PixiJS `import 'pixi.js/ktx2'`; PlayCanvas `basisInitialize`) | both | VRAM, upload hitch, download | lossy (block compression); near-lossless only if proven | close-ups, gradients, UI art |
| Lower `maxPixelRatio` / `resolution` / `text.resolution` | any | fill bound | lossy | |
| Atlas with padding | PixiJS, Phaser | texture breaks | lossless after proof | edge bleeding |
| Reorder by texture / blend mode | PixiJS, Phaser | batch breaks | lossless only where objects do not overlap | overlap order |
| `await renderer.prepare.upload(stage)` (`import 'pixi.js/prepare'`) | PixiJS | upload hitch | lossless | |
| Raise `gcMaxUnusedTime` in `app.init` | PixiJS | re-upload hitch | lossless; more memory | heap/VRAM |
| `isRenderGroup: true` on a large moving root | PixiJS | CPU transforms | lossless | |
| `cacheAsTexture()` + `updateCacheTexture()` | PixiJS | static subtree, filters | near-lossless (resampled) | edges, scaling; under max texture size |
| `cullable` + `extensions.add(CullerPlugin)`, `culler: {updateTransform: true}` | PixiJS | much off-screen, GPU bound | lossless after proof; without `updateTransform` objects appear one frame late | pan shots; `cullArea` correct |
| `ParticleContainer` (+ `boundsArea`) | PixiJS | thousands of sprites, one texture | lossless after proof | `dynamicProperties` cover what animates; empty bounds get culled |
| `BitmapText` for per-frame strings | PixiJS, Phaser | text hitches | near-lossless (different glyph raster) | HUD shots |
| `filterArea`; `interactiveChildren = false`; `hitArea` | PixiJS | bounds and hit-test cost | lossless if area covers everything | filter padding, clicks |
| Hide or pool far objects yourself | Phaser | large worlds | lossless if off-screen only | camera edges |
| `Blitter` | Phaser | many simple images, one texture, no rotation/scale | lossless after proof | |
| `SpriteGPULayer`, `TilemapGPULayer` (WebGL) | Phaser | huge static layers | near-lossless: different sampling, tile tint ignored | tile seams, animation |
| `render.skipUnreadyShaders` + pre-touch behind loader | Phaser | compile stutter | lossless with pre-touch; else pop-in | first frames |
| `preload` scene draws every material/particle once in view | Godot | first-sight hitch | lossless | `--cold` |
| `MultiMesh` | Godot | thousands of identical objects | lossless after proof | whole set culls as one; split by region |
| Custom export template without unused features; gzip/Brotli on the server | Godot | load time | lossless | game still runs all paths |
| Thread Support on | Godot | CPU bound | lossless picture; needs headers | every host page |
| VRAM Compressed on 2D art; `allow_hidpi` off; lower 3D scaling | Godot | memory, fill | lossy | |
| Server sends `Content-Encoding` matching Brotli/Gzip; Decompression Fallback off | Unity | slow start | lossless | response headers |
| Data Caching on | Unity | repeat visits | lossless | second load |
| Code Optimization `Runtime Speed with LTO`; Exceptions `None`; Debug Symbols off | Unity | CPU bound, size | lossless picture; with `None` any throw stops the game | full playthrough |
| Managed Stripping `High` | Unity | download size | lossless if it still runs | every code path (reflection) |
| Shader warm-up (`GraphicsStateCollection`; on WebGL it falls back to variant warm-up) behind loader | Unity | first-sight hitch | lossless | `--cold` |
| `targetFrameRate = -1` | Unity | uneven pacing | lossless | interval histogram |
| Initial Memory Size = typical heap, Geometric growth | Unity | mobile crashes, growth | lossless | phone |
| Native C/C++ Multithreading | Unity | Burst jobs, CPU bound | lossless picture; standard C# stays one thread | headers on host |
| `devicePixelRatio: 1` in template config | Unity | fill bound | lossy | |
| Switch WebGL → WebGPU | Babylon (`await WebGPUEngine.CreateAsync`; `compatibilityMode` true by default), PixiJS (`preference`), Unity (add to Graphics APIs, keep WebGL2) | CPU submit bound | near-lossless: a port, not a switch | whole parity set, per browser |

Threaded web builds need HTTPS plus `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (Unity also lists `Cross-Origin-Resource-Policy: cross-origin`). This breaks third-party embeds; check the host allows it. Godot threads are off by default; its PWA option can inject the headers by service worker.

## Traps

- Inspector, MiniStats, stats overlays, debug draw and development builds cost time and add draws. Time with them off; count with the same setting on both sides.
- Babylon by default does not render at device pixel ratio (`adaptToDeviceRatio` false); PlayCanvas `maxPixelRatio` defaults to at most 1; PixiJS `resolution` defaults to 1. Turning these up is a picture change, not a baseline fix. Record the backing-store size.
- With parallel or skip-unready compile a not-ready material is skipped, not stalled: a shot taken early lacks objects. Wait for readiness before capture.
- `Phaser.AUTO` can fall back to Canvas; check `game.renderer.type`.
- Unity assumes 60 fps for every browser when applying `targetFrameRate`; `vSyncCount` non-zero overrides it.
- WebKit (Safari, iOS web views) updates near 60 fps on high-refresh displays by default and drops to 30 in low-power mode or in a cross-origin iframe not yet interacted with.
- Background tabs: Godot pauses, Unity runs about once per second. Keep the window visible.
- Caches fake warm numbers: Unity Data Caching (IndexedDB), Godot PWA service worker (can also serve an old build: unregister it), browser HTTP cache. `--cold` for first visit.
- GPU timers missing: engines report nothing or 0. Zero is not "free".
- Physics tick rate, `fps` limit, `maxLights`, solver iterations: changing them alters game behaviour or picture. Not performance fixes by default.
