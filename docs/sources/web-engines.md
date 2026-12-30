# Sources: web-engines.md

Checked 2026-12-30. Where a claim comes from a published package, the URL is the package file at the checked version.

## Babylon.js 9.40.0
- SceneInstrumentation counters and capture flags — https://app.unpkg.com/@babylonjs/core@9.40.0/files/Instrumentation/sceneInstrumentation.d.ts
- GPU frame time counter is in nanoseconds; instrumentation usage; freezing, instances, performancePriority, blockMaterialDirtyMechanism — https://github.com/BabylonJS/Documentation/blob/master/content/features/featuresDeepDive/scene/optimize_your_scene.md
- performancePriority sets autoClear, skipFrustumClipping, pointer-move picking — https://app.unpkg.com/@babylonjs/core@9.40.0/files/scene.pure.js
- freezeActiveMeshes signature; skipPointerMovePicking; whenReadyAsync — https://app.unpkg.com/@babylonjs/core@9.40.0/files/scene.pure.d.ts
- Frozen material and morph targets; forceCompilationAsync options; allowShaderHotSwapping — https://app.unpkg.com/@babylonjs/core@9.40.0/files/Materials/material.pure.d.ts
- WebGPU asynchronousPipelineCreation omits draws; compatibilityMode — https://app.unpkg.com/@babylonjs/core@9.40.0/files/Engines/webgpuEngine.pure.d.ts
- Parallel shader compile extension used when present — https://app.unpkg.com/@babylonjs/core@9.40.0/files/Engines/thinEngine.pure.js
- Hardware scaling level and adaptToDeviceRatio defaults — https://app.unpkg.com/@babylonjs/core@9.40.0/files/Engines/abstractEngine.pure.js
- SceneOptimizer degradation steps — https://app.unpkg.com/@babylonjs/core@9.40.0/files/Misc/sceneOptimizer.d.ts
- Thin instances draw all or none — https://github.com/BabylonJS/Documentation/blob/master/content/features/featuresDeepDive/mesh/copies/thinInstances.md
- ShowInspector export — https://app.unpkg.com/@babylonjs/inspector@9.40.0/files/lib/inspector.d.ts

## PlayCanvas 2.25.0
- AppStats getters, gpuProfiler switch, primitiveCount debug only — https://app.unpkg.com/playcanvas@2.25.0/files/build/playcanvas/src/framework/app-stats.d.ts
- app.precompile behaviour; app.preload — https://app.unpkg.com/playcanvas@2.25.0/files/build/playcanvas/src/framework/app-base.d.ts
- MiniStats creation and contents — https://developer.playcanvas.com/user-manual/optimization/mini-stats/
- Editor Launch menu Profiler and Mini stats — https://developer.playcanvas.com/user-manual/editor/interface/launch-page/
- Batching split rules, 65535 vertices — https://app.unpkg.com/playcanvas@2.25.0/files/build/playcanvas/src/scene/batching/batch-manager.d.ts
- setInstancing disables culling by default — https://app.unpkg.com/playcanvas@2.25.0/files/build/playcanvas/src/scene/mesh-instance.js
- maxPixelRatio default is min(1, devicePixelRatio) — https://app.unpkg.com/playcanvas@2.25.0/files/build/playcanvas/src/platform/graphics/graphics-device.js
- autoRender and renderNextFrame; guidelines — https://developer.playcanvas.com/user-manual/optimization/guidelines/
- Basis texture compression — https://app.unpkg.com/playcanvas@2.25.0/files/build/playcanvas/src/framework/handlers/basis.d.ts

## PixiJS 8.24.0
- Batch break causes, GC defaults, prepare, cacheAsTexture, culling, render groups, filterArea, hit testing — https://app.unpkg.com/pixi.js@8.24.0/files/skills/pixijs/references/performance.md
- ParticleContainer dynamic properties and empty bounds — https://app.unpkg.com/pixi.js@8.24.0/files/skills/pixijs/references/scene-particle-container.md
- Text update cost — https://app.unpkg.com/pixi.js@8.24.0/files/skills/pixijs/references/scene-text.md
- resolution default, autoDensity, renderer preference — https://app.unpkg.com/pixi.js@8.24.0/files/skills/pixijs/references/application/application-options.md
- KTX2 and Basis import — https://app.unpkg.com/pixi.js@8.24.0/files/skills/pixijs/references/assets/compressed-textures.md
- DevTools extension — https://github.com/pixijs/devtools

## Phaser 4.3.0
- Render nodes, batch break causes, 16384 quads, SpriteGPULayer, TilemapGPULayer — https://app.unpkg.com/phaser@4.3.0/files/docs/Phaser%204%20Rendering%20Concepts/Phaser%204%20Rendering%20Concepts.md
- autoMobileTextures, maxLights, skipUnreadyShaders — https://app.unpkg.com/phaser@4.3.0/files/src/core/Config.js
- fps limit, target, forceSetTimeOut — https://app.unpkg.com/phaser@4.3.0/files/src/core/TimeStep.js
- Render graph debug (setDebug, debugToString) — https://app.unpkg.com/phaser@4.3.0/files/src/renderer/webgl/renderNodes/RenderNodeManager.js
- Lit objects get no multi-texture batching; maxLights compiled into shaders — https://app.unpkg.com/phaser@4.3.0/files/skills/lighting/SKILL.md
- TilemapLayer culls, GPU layer limits — https://app.unpkg.com/phaser@4.3.0/files/skills/tilemaps/SKILL.md
- Only tilemap layers are culled while rendering (camera.cull has no render-path caller) — https://app.unpkg.com/phaser@4.3.0/files/src/cameras/2d/BaseCamera.js
- Blitter limits — https://app.unpkg.com/phaser@4.3.0/files/skills/sprites-and-images/SKILL.md

## Unity 6.7 web
- WebGPU opt-in, fallback, device filter — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/graphics/web-gpu/enable
- Memory size, growth, data caching, exceptions, symbols, threads setting, diagnostic overlay — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/class-player-settings-web-gl
- Recommended player settings (stripping, compression, caching) — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization/player
- Code Optimization options — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-build-settings
- Content-Encoding and decompression fallback — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/deploying
- Threads: standard C# single-threaded, headers, GC once per frame — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/web-multithreading/intro
- GC only at end of frame, temporary memory pressure — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/memory
- targetFrameRate -1, 60 fps assumption, background tabs — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/performance
- vSyncCount overrides targetFrameRate — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/application/targetframerate
- Profiler connection; Frame Debugger unsupported — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-profile
- Web shader compilation is synchronous; GraphicsStateCollection fallback — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/rendering/graphicsstatecollection/warmup
- Warm-up methods per graphics API — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/shader-troubleshooting/shader-reduce-stalling/shader-prevent-stutter/shader-prewarm-other
- devicePixelRatio template setting — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/templates/web-templates-build-configuration
- ProfilerRecorder rendering counters in release players (6000.3 page) — https://docs.unity.com/en-us/engine/6000.3/manual/analysis/profiler/counters-reference

## Godot 4.8 web
- Compatibility/WebGL 2 only, threads off by default, headers, PWA workaround, background tab pause, compression — https://docs.godotengine.org/en/4.8/tutorials/export/exporting_for_web.html
- No ubershaders, precompilation or shader baker in Compatibility or web; preload-by-drawing — https://docs.godotengine.org/en/4.8/tutorials/performance/pipeline_compilations.html
- Shader binary cache disabled on web — https://github.com/godotengine/godot/blob/4.8-stable/drivers/gles3/shader_gles3.cpp
- Web export debugger protocol is ws:// — https://github.com/godotengine/godot/blob/4.8-stable/platform/web/export/export_plugin.cpp
- Performance monitors; some return 0 in release — https://docs.godotengine.org/en/4.8/classes/class_performance.html
- JavaScriptBridge — https://docs.godotengine.org/en/4.8/tutorials/platform/web/javascript_bridge.html
- MultiMesh culls all or nothing — https://docs.godotengine.org/en/4.8/tutorials/performance/using_multimesh.html
- allow_hidpi on web — https://docs.godotengine.org/en/4.8/classes/class_projectsettings.html

## WebKit
- Near-60 fps preference default on — https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml
- 30 fps throttling reasons (low power, non-interacted cross-origin frame) — https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/AnimationFrameRate.cpp
