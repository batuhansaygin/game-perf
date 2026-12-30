# Sources for skills/game-perf/references/web-threejs.md (checked 2026-12-30, three.js r188, npm three@0.188.0)

Paths are relative to the three.js repository at tag r188 (https://github.com/mrdoob/three.js/tree/r188).

## Version
- r188 is the current release (published 2026-12-21) — https://registry.npmjs.org/three and https://github.com/mrdoob/three.js/releases

## Info, devtools hook
- `info.render` / `info.memory` fields, `info.reset` — src/renderers/webgl/WebGLInfo.js
- Reset happens at the start of each `render()`, before the shadow pass; `info.programs` — src/renderers/WebGLRenderer.js
- Multi-draw counts as one call — src/renderers/webgl/WebGLIndexedBufferRenderer.js
- `observe` event code — src/renderers/WebGLRenderer.js, src/scenes/Scene.js, src/renderers/webgpu/WebGPURenderer.js, src/animation/AnimationMixer.js, src/loaders/Loader.js
- `register` event with revision — src/Three.Core.js

## Programs
- Parameters and cache key contents, variants by target colour space and tone mapping, light counts — src/renderers/webgl/WebGLPrograms.js
- Light state version changes only with per-type and shadow counts; lights with zero intensity stay counted — src/renderers/webgl/WebGLLights.js
- Invisible or layer-excluded lights are not pushed; `visible = false` prunes, layers do not — src/renderers/WebGLRenderer.js (`projectObject`)
- Programs kept per material until dispose; `onBeforeCompile` only on a new key; `needsUpdate` path; instancing / skinning / fog / env checks — src/renderers/WebGLRenderer.js (`getProgram`, `setProgram`)
- `customProgramCacheKey` default, `alphaTest` version bump, `needsUpdate` — src/materials/Material.js
- clearcoat, sheen, iridescence, anisotropy, dispersion, transmission version bumps — src/materials/MeshPhysicalMaterial.js
- Shadow type change sets `needsUpdate` on all materials; `autoUpdate` / `needsUpdate` global and per light; depth materials — src/renderers/webgl/WebGLShadowMap.js, src/lights/LightShadow.js
- Transmission pass: separate target, samples max(4, canvas), tone mapping off, redraws opaque objects — src/renderers/WebGLRenderer.js (`renderTransmissionPass`)
- Transparent double-sided two passes with `needsUpdate` per pass — src/renderers/WebGLRenderer.js (`renderObject`, `prepareMaterial`)
- `compile` (visible lights, all objects, no shadow depth programs, current render target), `compileAsync` polling — src/renderers/WebGLRenderer.js
- `checkShaderErrors` scope, first-use uniform and attribute queries, ready flag without the extension — src/renderers/webgl/WebGLProgram.js, src/renderers/webgl/WebGLUniforms.js
- Mapping of `outputBufferType` to an internal target — src/renderers/WebGLRenderer.js

## Textures, loaders
- Dimensions / format fixed after first use — src/textures/Texture.js
- Upload conditions, immutable storage, update ranges — src/renderers/webgl/WebGLTextures.js
- `texture.dispose` does not close the bitmap — src/renderers/webgl/WebGLTextures.js (`deallocateTexture`)
- `initTexture` — src/renderers/WebGLRenderer.js
- Bitmap option notes — src/loaders/ImageBitmapLoader.js
- GLTFLoader uses ImageBitmapLoader — examples/jsm/loaders/GLTFLoader.js
- KTX2 pool, `detectSupport`, Linux emulated formats — examples/jsm/loaders/KTX2Loader.js, examples/jsm/utils/WorkerPool.js
- Draco worker limit and preload — examples/jsm/loaders/DRACOLoader.js
- Meshopt workers only after `useWorkers` — examples/jsm/libs/meshopt_decoder.module.js

## Scene, draw calls, loop
- Opaque sort order (material id before depth) — src/renderers/webgl/WebGLRenderLists.js
- WebGPU opaque sort by depth — src/renderers/common/RenderList.js
- `setOpaqueSort`, mirrored winding from object matrix, BatchedMesh fallback loop — src/renderers/WebGLRenderer.js
- Instanced bounding sphere computed once — src/objects/InstancedMesh.js
- BatchedMesh culling / sorting — src/objects/BatchedMesh.js
- `mergeGeometries` failure and groups — examples/jsm/utils/BufferGeometryUtils.js
- `updateMatrixWorld` recursion, matrix flags — src/core/Object3D.js
- Changing `samples` needs re-setup (targets set up only once) — src/renderers/WebGLRenderer.js (`setRenderTarget`)
- EffectComposer half-float target without samples — examples/jsm/postprocessing/EffectComposer.js
- Buffer attribute resize throws, update ranges — src/renderers/webgl/WebGLAttributes.js
- Logarithmic depth writes `gl_FragDepth` — src/renderers/shaders/ShaderChunk/logdepthbuf_fragment.glsl.js
- `Clock` deprecated r183 — src/core/Clock.js
- `Timer` with `connect(document)` — src/core/Timer.js
- Animation loop on requestAnimationFrame — src/renderers/webgl/WebGLAnimation.js

## WebGPURenderer
- Fallback to the WebGL 2 backend, `forceWebGL` — src/renderers/webgpu/WebGPURenderer.js
- `compileAsync`, `compile` alias, init requirements, deprecations — src/renderers/common/Renderer.js
- Sync vs async pipeline creation — src/renderers/webgpu/utils/WebGPUPipelineUtils.js
- Light id and `castShadow` in the key — src/nodes/lighting/LightsNode.js, src/renderers/common/nodes/NodeManager.js
- Numbers reduced to on/off in the material key — src/renderers/common/RenderObject.js
- Output pass holds tone mapping and colour space — src/renderers/common/nodes/NodeManager.js
- Info fields and per-animation-frame reset — src/renderers/common/Info.js, src/renderers/common/Animation.js
- GPUTimer, r188 removal of timestamp resolve — src/renderers/common/GPUTimer.js, src/renderers/common/Backend.js
- BundleGroup — src/renderers/common/BundleGroup.js
- PostProcessing renamed RenderPipeline — src/renderers/common/PostProcessing.js
