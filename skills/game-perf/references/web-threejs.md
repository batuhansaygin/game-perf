# three.js

Checked against: three.js r188 (npm `three@0.188.0`, source), 2026-12-30. Line-level behaviour moves between releases: on another revision (`THREE.REVISION`), check the source in `node_modules/three/src` before relying on a row. Read web-webgl-webgpu.md for the browser underneath.

Classes: **lossless** = same image by construction or within same-build noise; **near-lossless** = differences the eye cannot resolve under stated conditions, needs side-by-side proof and the user's consent; **lossy** = visible trade, only on explicit request. "parity" = `parity.mjs check` on frozen shots; "ab" = `probe.mjs --ab-off/--ab-on`.

## Measure

| Number | Skill tools | Engine API |
|---|---|---|
| Frame times, stalls and causes | `probe.mjs` (`--headed` for the user's own experience) | - |
| Draw calls, triangles | `probe.mjs` `gl.perFrame` | `renderer.info.render.calls / triangles / points / lines` |
| Programs linked, when, by whom | `--stacks`, `events.programs[]`, `linkedDuringDraw` | `renderer.info.programs` (`cacheKey`, `name`, `usedTimes`) |
| Cold-start hitches | `--cold` | - |
| Scene census | `--three` | `scene.traverse` |
| Cost of one part | `--ablate name=hide::show` | toggle `visible` (never on a light: see Hitches) |
| CPU hot spots | `--cpu-profile` | - |
| Leaks | `heap.growthPerMin` | `renderer.info.memory.geometries / textures`, `info.programs.length` |

- `info.render` resets at the start of **every** `render()` call, so with several passes you read only the last one. For a per-frame total: `renderer.info.autoReset = false`, call `renderer.info.reset()` once per frame, read after the last pass. Shadow and transmission draws are included.
- `--ab-*` / `--ablate` need handles. Expose `window.__dbg = { renderer, scene, camera }` behind a debug switch. Without touching the app, install this before its scripts:

```js
window.__THREE_DEVTOOLS__ = new EventTarget();
__THREE_DEVTOOLS__.addEventListener('observe', e => (window.__seen ||= []).push(e.detail));
```

- Name the parameter that forced a rebuild: save `new Set(renderer.info.programs.map(p => p.cacheKey))` after loading, play, diff the new keys against the closest old key (comma-separated parameter list).

### The devtools hook (`--three` depends on it)

End of the `WebGLRenderer` constructor, and the `Scene` constructor:

```js
if ( typeof __THREE_DEVTOOLS__ !== 'undefined' ) {
	__THREE_DEVTOOLS__.dispatchEvent( new CustomEvent( 'observe', { detail: this } ) );
}
```

`WebGPURenderer`, `AnimationMixer` and `Loader` dispatch the same event; loading the core dispatches `register` with `{ revision }`. The global must exist before three.js is evaluated and before objects are constructed. Non-`Scene` roots (a loaded glTF `Group`) do not announce themselves.

## Hitches

A program is built and linked the first time a material is drawn (or compiled) in a given state. The first draw then waits for the link and reads uniforms / attributes synchronously. Ranked:

1. **New material or object seen for the first time.** Confirm by: `stalls.list[].causes` shows links during a draw.
2. **A run-time state change builds a new variant of existing materials.** Confirm by: links at the moment of the event; diff the cache keys.
3. **Transmission or a second render target appears.** A visible `transmission > 0` material adds a pass that redraws all opaque objects into a linear, not tone-mapped target: with tone mapping or an sRGB output, every opaque material gets a second program the first time. The same happens for reflections, portals and post-processing input targets. Confirm by: many links on the frame the object enters view.
4. **First texture upload / decode.** Confirm by: `textureUploadBytes` in the stall.
5. **First draw of a shadow caster** (depth programs are not built by `compile()`), first geometry upload, first use of an environment map (PMREM is generated then). Confirm by: links or uploads when the light or camera first sees the object.
6. **Main-thread asset work**: glTF parse, `computeBoundingSphere`, `computeVertexNormals`, merging. Confirm by: `--cpu-profile`, `long` tasks.
7. **Garbage from per-frame `new Vector3()` / arrays / closures.** Confirm by: heap saw-tooth with drops inside stalls.
8. **`readRenderTargetPixels`** (blocks until the GPU is done). Confirm by: `blockingQueryMs`, CPU profile.

### What rebuilds programs (the cache key, `WebGLPrograms.js`)

| State | In the key | Rule |
|---|---|---|
| Lights: **count per type** (sun, directional, point, spot, rect area, hemisphere), spot maps, light-probe grids | yes | keep counts constant |
| Shadow-casting lights per type; `shadowMap.enabled`, `shadowMap.type` (a type change sets `needsUpdate` on every material in the scene) | yes | set once |
| Fog present, `FogExp2` vs `Fog`, `material.fog` | yes | add fog from the start; change colour / density only |
| `toneMapping`, output colour space, render target (canvas vs any other) | yes | compile per target kind; `toneMappingExposure` is free |
| Clipping plane count and intersection count | yes | constant count |
| `material.defines` (names and values), `precision`, `side`, `vertexColors`, `dithering`, `premultipliedAlpha`, `alphaToCoverage`, opaque vs blended | yes | set before first compile |
| Presence of each map and its UV channel; `alphaTest`, `clearcoat`, `sheen`, `iridescence`, `anisotropy`, `dispersion`, `transmission` crossing 0 | yes | do not toggle at run time |
| Environment map: presence, mapping, PMREM size | yes | same resolution for swapped env maps |
| Instanced, instance colour / morph, batched, batch colour, skinned, morph targets and count, tangents, normals, 4-component colour | yes | one material on `Mesh` and `InstancedMesh` = two programs |
| `customProgramCacheKey()` (default: `onBeforeCompile.toString()`) | yes | see below |
| `ShaderMaterial` source text | yes | pass values as uniforms, never paste them into the source |
| Uniform values, light intensity / colour / position, fog colour, texture contents | no | free to animate |

- A light leaves the count when it or a parent has `visible = false`, or the camera's `layers` exclude it. Dim with `intensity = 0` instead. It still costs shader loop time, and a shadow caster still renders its map: set `light.shadow.autoUpdate = false`. Pool a fixed number of lights for effects.
- Each material keeps the programs it has had until it is disposed: returning to an earlier state is cheap, the first visit is the hitch. Disposing the last user of a program destroys it; recreating the material per level relinks.
- `onBeforeCompile` runs only when the material has no program for that key. Closures with the same source text but different captured values share one program unless `customProgramCacheKey()` returns those values. Changing them needs `needsUpdate = true` **and** a new key.
- `material.needsUpdate = true` rebuilds only if the key changed; otherwise it costs a key computation.

### Precompile

```js
renderer.setRenderTarget( sameKindAsTheRealPass );  // null = canvas
await renderer.compileAsync( scene, camera );       // new object: compileAsync( object, camera, scene ) BEFORE scene.add
renderer.setRenderTarget( null );
for ( const t of textures ) renderer.initTexture( t );
```

- Configure lights, fog, environment first. `compile()` counts only visible lights but compiles materials of invisible objects too. Passing an object already inside `targetScene` counts its lights twice.
- `compileAsync` polls `KHR_parallel_shader_compile`; without the extension it resolves although the first draw may still block. It checks only each material's last program.
- Not covered: shadow depth programs, the transmission variants, post-processing pass materials, other target kinds, geometry upload, texture upload, the first-use uniform queries.
- Cover the rest with one warm-up frame behind the loading screen: everything visible, `frustumCulled = false`, shadows and all passes on; restore. Lossless. Verify `programsLinked` stays flat during play (also the check when the renderer uses `outputBufferType` / `setEffects`, which changes the target kind).
- `renderer.debug.checkShaderErrors = false` in production drops the status and info-log queries. It does not remove the wait for an unfinished link.

### Textures and loaders

- `texture.needsUpdate = true` re-uploads the whole image (use `addUpdateRange` on `DataTexture` / `BufferAttribute`). Dimensions, format and type cannot change after first use: dispose and recreate.
- `TextureLoader` (an `<img>`) may decode during upload. `ImageBitmapLoader` (used by `GLTFLoader` where the browser allows) decodes earlier; `flipY` / `premultiplyAlpha` are ignored on bitmaps: `loader.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none' })` to match.
- `DRACOLoader` (`setWorkerLimit`, default 4; `preload()`) and `KTX2Loader` (pool of 4) decode in workers. `KTX2Loader.detectSupport(renderer)` is mandatory before loading. Meshopt decodes on the main thread unless `MeshoptDecoder.useWorkers(n)` was called.

## Steady cost

Find the side first: halve the canvas size (diagnosis only). Frame time falls = fill; unchanged = CPU or vertices.

1. **Fill**: pixel ratio squared x passes; transmission pass (4x-or-more MSAA half-float copy of the opaque scene); post passes; overdraw from large transparent quads and particles; many lights per fragment; `logarithmicDepthBuffer` (writes `gl_FragDepth`, so no early depth test). Confirm by: the resize test, then `--ablate` per pass.
2. **Draw calls / CPU submission**: many meshes, many materials, one draw per geometry group. A `transparent` + `DoubleSide` material with `forceSinglePass = false` draws each object twice **and** recomputes the program key twice per object per frame. Confirm by: `--three`, `info.render.calls`, `getProgramCacheKey` / `getParameters` in the CPU profile.
3. **Shadows redrawn every frame**: each caster drawn again per shadow map (6 faces per point light). Confirm by: `--ab-*` on `renderer.shadowMap.autoUpdate`. The pass also walks the whole root it is given: `WebGLShadowMap` goes through every visible object below it and tests layers, `castShadow` and the frustum for each, drawn or not (r187 `renderObject`). A shadow map that is redrawn every frame pays that walk every frame, however few casters fall inside it. Seen: two shadow levels redrawn per frame over a scene of about 2 700 vertex and index buffers took 3.2 ms of main thread a frame on a slowed processor, against 0.7 ms where the finest level was given the moving object alone as its root. Confirm by: the CPU profile by caller (`symptoms.md` A3). Lossless ways out: a root that holds only that level's casters; no redraw while the light gives no light.
4. **Scene graph CPU**: `updateMatrixWorld` walks every child, invisible ones too; sorting and culling per object. Confirm by: CPU profile shows `updateMatrixWorld`, `projectObject`, `painterSortStable`.
5. **Vertices**: a huge merged or single mesh whose bounding sphere is always in view is never culled. Confirm by: `--three` never-culled list; triangles unchanged when looking away.
6. **Loop**: two `requestAnimationFrame` loops or a second renderer, rendering while nothing changes, hidden panels still rendered. Confirm by: `info.render.frame` rising faster than frames.

## Fixes

| Fix | Use when | Class | Prove it |
|---|---|---|---|
| Precompile + `initTexture` + warm-up frame | first-sight hitches | lossless | `--cold`: `linkedDuringDraw` 0; parity |
| Constant light set, `intensity = 0` | light-change hitches | lossless (zero contribution; costs fill) | links flat; parity |
| Set defines, fog, maps, clipping before the first compile (find the culprit by key diff) | variant hitches | lossless | links flat |
| Shared `InstancedMesh` for repeated geometry + material | many identical meshes | lossless if opaque; instances are not depth-sorted when transparent | parity; calls down |
| `BatchedMesh` (mixed geometries, one material, per-item culling) | many different static meshes | lossless if opaque | parity; ab |
| `BufferGeometryUtils.mergeGeometries` of static opaque meshes, per spatial chunk | draw-call bound | lossless apart from coplanar ties; transparent merging changes blend order | parity; calls down |
| `forceSinglePass = true` | double-sided transparency on **flat** geometry (cards, panes) | lossless there; lossy-risk on closed or concave shapes | parity |
| `matrixAutoUpdate = false` + `updateMatrix()` on static objects | scene graph bound | lossless (call `updateMatrix()` after any move) | parity; CPU profile |
| `visible = false` / remove unseen subtrees (remove also skips matrix updates) | hidden content still costs | lossless if truly unseen (mind shadows, reflections) | parity |
| Split huge meshes so frustum culling works | never culled | lossless apart from coplanar ties | parity; triangles down |
| Draw large occluders first (`renderOrder`, `renderer.setOpaqueSort`) | opaque overdraw | lossless | parity; ab |
| Depth pre-pass (`colorWrite = false` twin at lower `renderOrder`; same vertex deformation and alpha test) | expensive fragments, much overdraw | lossless if it matches exactly | parity; ab (draw calls rise) |
| `shadowMap.autoUpdate = false`, `needsUpdate = true` after changes (per light: `light.shadow.*`) | casters and light static | lossless only while no caster moves, deforms or changes visibility and the shadow camera is fixed | parity at several times |
| Static casters drawn once into a depth store of the map's own format; each frame the store is copied into the map (a depth blit) and only the moving casters are drawn over it | most casters never move and the shadow frustum stands still for many frames (a parked view, a fixed light) | lossless: the same texels (in a debug mode draw the old way too and compare every texel; plant a stale store to see the compare fail) | shadow-pass triangles off / on; ab |
| Reusable scratch objects; `addUpdateRange` | GC hitches, large buffer re-uploads | lossless | heap; `bufferUploadBytes` |
| Decode in workers, KTX2 / meshopt loaders wired | main-thread load stalls | lossless (the loader change only) | `long`, stalls during load |
| Dispose what left the game | memory climbs | lossless | `info.memory` returns to baseline after a reload-level cycle |
| One `setAnimationLoop`; render on demand for still screens | idle GPU use | lossless | parity; frame counter |
| Fixed-step simulation + interpolated rendering | stutter from variable `dt` | changes motion, not the still picture; needs consent | side-by-side video |
| `LOD` | distant detail | near-lossless | parity at switch distances; user looks |
| `reversedDepthBuffer` instead of `logarithmicDepthBuffer` (needs `EXT_clip_control`; constructor only) | early depth test lost | near-lossless | parity on far geometry |
| `alphaTest` / `alphaHash` instead of blending, or the reverse | overdraw vs sorting | lossy | user request |
| `setPixelRatio` lower, `antialias: false` / fewer `samples`, `transmissionResolutionScale` lower, smaller shadow maps, fewer cascades or lights, KTX2 / Draco conversion of assets, decimation | last resort | **lossy** | user request only |

## Traps

- `antialias` is fixed at renderer creation. After changing `renderTarget.samples`, call `renderTarget.dispose()` so it is set up again.
- `EffectComposer` targets are half-float with `samples` 0: moving a scene into it silently drops canvas MSAA. Not a speed-up, a picture change.
- `WebGLRenderer` sorts opaque objects by `renderOrder`, then **material id**, then depth: it is not front-to-back across materials.
- `InstancedMesh.boundingSphere` is computed once: after moving instances call `computeBoundingSphere()` or they vanish at screen edges. The mesh is culled as a whole.
- Winding follows `object.matrixWorld` only: a mirrored (negative-determinant) **instance** renders inside out.
- `BatchedMesh` needs `WEBGL_multi_draw`; without it (mostly Firefox) it loops one draw per item, and `info.render.calls` differs between browsers. Its per-item culling and sorting cost CPU (`perObjectFrustumCulled`, `sortObjects`).
- `mergeGeometries` returns `null` when attributes or indexing differ. With `useGroups = true` you keep one draw per group.
- `object.layers` does not prune a subtree; `visible = false` does.
- `dispose()`: geometry, material, texture, render target, `InstancedMesh`, `BatchedMesh`, `Skeleton`. Removing from the scene frees nothing. `texture.dispose()` does not `close()` its `ImageBitmap`.
- `Clock` is deprecated (r183): `Timer`, `timer.update(timestamp)` each frame, `timer.connect(document)` to avoid a huge `dt` after a hidden tab. Clamp `dt` anyway.
- `info.memory` counts objects, not bytes.
- `material.version` is not a change signal. The two-pass path for `transparent` + `DoubleSide` sets `needsUpdate` twice per draw, so the version of every such material (glass, lenses, decals) rises every frame. A cache keyed on it is rebuilt every frame: exact and useless.
- What the shadow pass reads from a caster's own material (`getDepthMaterial`, r187): `visible`, `wireframe`, `side` / `shadowSide`, `alphaTest`, `alphaToCoverage`, `map` and `alphaMap` (they matter for cut-outs only), `clipShadows` with the clipping planes, the displacement map with its scale and bias. Not `transparent`, not `opacity`, not `version`. A store of shadow depth is keyed on exactly these, plus geometry, matrices, layers and `castShadow`; a `customDepthMaterial`, a skinned, morphed, instanced or batched caster and an `onBeforeShadow` hook make the caster "unknown": draw it every frame.
- After `webglcontextrestored` the renderer builds a new `WebGLShadowMap` (`initGLContext`). Anything you wrapped around `renderer.shadowMap.render` is gone, silently: install it again in your own `webglcontextrestored` listener.
- With `reversedDepthBuffer` the renderer calls `camera.updateProjectionMatrix()` on the camera you pass, also in `renderBufferDirect`. A bare `THREE.Camera` has none and throws: use an `OrthographicCamera` for full-screen passes.
- Copies of one full-detail model standing in view (a car park, a crowd, a shelf of props) multiply its triangles by the copies and again by every shadow map that sees them. The census per top-level group (triangles, shadow casters) shows it at once; sixteen parked copies of a 350 000-triangle model were 87 % of one scene's triangles.

- A light at intensity 0 is still paid for. It stays in every lit material's loop: for a point or spot light the whole reflection is worked out and 0 is added (r187 `lights_fragment_begin`: `RE_Direct` is unconditional, `directLight.visible` only gates the shadow lookup), a directional light's shadow lookup runs for every lit pixel, and a shadow-casting light at 0 still draws its shadow maps every frame. Hiding the light instead changes the light count and rebuilds every lit program. The lossless ways: skip the light's shadow passes while its intensity is 0 (and redraw them when it returns), and guard the loop body on the light's colour in the shader chunk (a zero light adds exactly 0, so the picture is the same). A day and night cycle that parks the sun at intensity 0 is the usual case.

## WebGPURenderer and TSL

`import ... from 'three/webgpu'`. It falls back to a WebGL 2 backend without saying so: record `renderer.backend.isWebGPUBackend` with every number (`forceWebGL: true` forces the fallback). Do not switch a WebGL project to it as a performance fix: it is a port that changes materials and output.

| Topic | Difference from the above |
|---|---|
| Init | `await renderer.init()` before `initTexture` / `hasFeature`. `renderAsync`, `initTextureAsync` are deprecated |
| Precompile | `compileAsync` (`compile` is an alias) creates pipelines with `createRenderPipelineAsync`, yields to the main thread, reports progress. A first draw without it creates them synchronously. Set the render target / MRT first |
| Cache key | Light **identity**, not only count, and `castShadow`: swapping one point light for another rebuilds. Hiding a light still changes the set. Most material numbers are keyed as zero / non-zero. Tone mapping and output colour space live in the output pass, not in every material |
| Counters | `info.render.drawCalls` (`calls` = `render()` calls since start); resets once per animation frame, not per `render()` |
| GPU time | `new THREE.GPUTimer(renderer)`; `begin()`, render, `await end()` → `delta` ms or `null` (r188; replaces `trackTimestamp` / `resolveTimestampsAsync`) |
| Static scenes | `BundleGroup` records its draws once; set `needsUpdate = true` after changing its contents. Lossless |
| Post | `PostProcessing` was renamed `RenderPipeline` (r183) |
| Sorting | opaque objects sort by depth, not by material |
