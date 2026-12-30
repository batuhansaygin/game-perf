# Sources for references/unity.md

Checked 2026-12-30 against Unity 6.7 LTS (6000.7). Fix classes (lossless / near-lossless / lossy), the hitch ranking and the measuring protocol (10 minutes, A-B-A) are judgement, not documentation.

## Versions, status

- Unity 6.7 LTS released 2026-12-09, two years of support — https://unity.com/blog/unity-6.7-lts-is-now-available
- 6.7 changes: culling-mask pass skipping, GTAO, GRD exclusion reasons, occlusion deprecation — https://docs.unity.com/en-us/engine/6000.7/manual/whats-new/unity67
- 6.7 deprecations, including baked occlusion culling — https://docs.unity.com/en-us/engine/6000.7/manual/upgrade-guides/upgrade-guide-unity67
- Built-In Render Pipeline deprecated — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/reduce-draw-calls/optimizing-draw-calls-choose-method
- HDRP deprecated (package 17.7) — https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.7/manual/index.html
- HDRP 17.7 is the package version for 6000.7 — https://docs.unity.com/en-us/engine/6000.7/manual/packages-list/packages-all/pack-core/com-unity-render-pipelines-high-definition

## Builds and measuring

- Play mode shares the Editor main thread and affects timings — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/profiling-applications/profiling-collect-data-introduction
- Editor uses WaitForTargetFPS to simulate vsync; marker meanings — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/markers
- GetComponent allocates in the Editor only — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/track-garbage-collection
- backgroundLoadingPriority has no effect in the Editor; 2/4/10/50 ms caps — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/application/backgroundloadingpriority
- Managed Code Variant; Development Build no longer means Checked since 6.6; Script Debugging = Debug — https://docs.unity.com/en-us/engine/6000.7/manual/building-and-publishing/managed-code-variants
- Batch mode build with -executeMethod — https://docs.unity.com/en-us/engine/6000.7/manual/unity-editor/command-line-arguments/editor
- BuildPipeline.BuildPlayer and BuildPlayerOptions — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/buildpipeline/buildplayer
- extraScriptingDefines — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/buildplayeroptions/extrascriptingdefines
- PlayerSettings.enableFrameTimingStats — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/playersettings/enableframetimingstats
- Player arguments: -screen-*, -screen-quality, -logFile, -batchmode shows nothing — https://docs.unity.com/en-us/engine/6000.7/manual/unity-editor/command-line-arguments/player
- Run In Background — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/application/runinbackground
- targetFrameRate and vSyncCount interaction; mobile default 30 fps — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/application/targetframerate
- vSyncCount ignored on Android and iOS — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/qualitysettings/vsynccount
- FrameTimingManager: always on in development, release needs Frame Timing Stats, 4 frame delay, zero GPU result — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/frametimingmanager
- FrameTiming fields are in ms — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/frametiming
- Present wait and main / render thread time definitions — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profile-rendering/frame-timing-manager/counter-reference
- Platform support, Metal GPU time, OpenGL ES cost — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profile-rendering/frame-timing-manager/manager
- ProfilerRecorder works in release players; "Main Thread" counter — https://docs.unity.com/en-us/engine/6000.7/script-reference/unity/profiling/profilerrecorder
- Listing available counters — https://docs.unity.com/en-us/engine/6000.7/script-reference/unity/profiling/lowlevel/unsafe/profilerrecorderhandle/getavailable
- Counter names; GC Allocated In Frame unavailable in release — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/counters-reference
- Rendering counters; no total Batches Count listed — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profile-rendering/profiler-rendering
- Rendering Statistics window is a Game view overlay — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profiling/rendering-statistics
- Profiler command line arguments — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/command-line-arguments
- Profiler.logFile, relative path base — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/profiling/profiler/logfile
- Profiler.enableBinaryLog writes .raw — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/profiling/profiler/enablebinarylog
- Profiler holds 600 to 4000 frames — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/preferences-reference
- Profile Analyzer: Pull Data, Compare view, .pdata — https://docs.unity3d.com/Packages/com.unity.performance.profile-analyzer@1.5/manual/collecting-and-viewing-data.html
- Development Build, Autoconnect Profiler — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/profiling-applications/profiling-target-device
- Deep Profiling cost — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler/deep-profiling
- Call Stacks for GC.Alloc — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/track-garbage-collection
- Frame Debugger in a player needs Development Build — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profile-rendering/frame-debugger/attach
- Frame Debugger copy event info — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profile-rendering/frame-debugger/share-event-information
- MemoryProfiler.TakeSnapshot — https://docs.unity.com/en-us/engine/6000.7/script-reference/unity/profiling/memory/memoryprofiler/takesnapshot
- Project Auditor from the command line — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/project-auditor/programming/run-from-command-line
- GPU Usage module unsupported on Vulkan, Metal, Graphics Jobs — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/profile-rendering/profiler-gpu

## Screenshots

- captureDeltaTime; unscaledTime unaffected — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/time/capturedeltatime
- Random.InitState — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/random/initstate
- Particle system seed — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/particlesystem/useautorandomseed
- randomSeed set while stopped — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/particlesystem/randomseed
- FindObjectsByType<T>() signature (older versions take FindObjectsSortMode) — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/object/findobjectsbytype
- CaptureScreenshotAsTexture after WaitForEndOfFrame — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/screencapture/capturescreenshotastexture
- WaitForEndOfFrame does not run in batch mode Editor — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/waitforendofframe

## Hitches

- Shader load markers, first-use driver stall — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/shader-troubleshooting/shader-reduce-stalling/shader-loading
- PSO warmup markers, WarmUp, cache miss tracing — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/shader-troubleshooting/shader-reduce-stalling/shader-prevent-stutter/shader-pso-trace-warming/shader-prewarm
- Log Shader Compilation is development / debug only; Collection Startup Behavior — https://docs.unity.com/en-us/engine/6000.7/manual/unity-editor/editor-settings-reference/comp-manager-group/class-graphics-settings
- GraphicsStateCollection since 6.0, supported APIs — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/shader-troubleshooting/shader-reduce-stalling/shader-prevent-stutter/shader-pso-trace-warming/shader-pso-introduction
- Tracing only in development builds; per API and platform — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/shader-troubleshooting/shader-reduce-stalling/shader-prevent-stutter/shader-pso-trace-warming/shader-pso-trace
- Namespace UnityEngine.Rendering (6000.4 on) — https://docs.unity.com/en-us/engine/6000.4/script-reference/unityengine/rendering/graphicsstatecollection
- Namespace UnityEngine.Experimental.Rendering (6000.0 to 6000.4) — https://docs.unity.com/en-us/engine/6000.3/script-reference/unityengine/experimental/rendering/graphicsstatecollection
- WarmUpProgressively, parallel PSO creation fallback — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/rendering/graphicsstatecollection/warmupprogressively
- Fallback to shader warmup since 6.1; ShaderVariantCollection warmup not for DX12 / Vulkan / Metal — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/shader-troubleshooting/shader-reduce-stalling/shader-prevent-stutter/shader-prewarm-other
- Collections differ per platform, API, quality level; WaitForCompletion — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/mobile-performance-optimization/mobile-loading-stalls-hitches
- InstantiateAsync integration and Awake on the main thread — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/object/instantiateasync
- allowSceneActivation — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/asyncoperation/allowsceneactivation
- Incremental GC default; idle time used only with vsync or target frame rate — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/incremental-garbage-collection
- GCMode, disabling incremental GC — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/disabling-garbage-collection
- Array-returning APIs allocate — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/optimizing-code-managed-memory/arrays
- Strings, closures, boxing, params — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/optimizing-code-managed-memory/reference-types
- ObjectPool — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/performance-memory/managed-memory/optimizing-code-managed-memory/reusable-code
- Parent passed to Instantiate — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/mobile-performance-optimization/mobile-optimize-scripts
- Fixed timestep 0.02 default, Maximum Allowed Timestep — https://docs.unity.com/en-us/engine/6000.7/manual/physics-section/physics-overview/physics-optimization/cpu/frequency
- reuseCollisionCallbacks default on — https://docs.unity.com/en-us/engine/6000.7/manual/physics-section/physics-overview/physics-optimization/memory/collision-callbacks
- NonAlloc queries — https://docs.unity.com/en-us/engine/6000.7/manual/physics-section/physics-overview/physics-optimization/memory/raycasts-queries
- asyncUploadTimeSlice range — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/qualitysettings/asyncuploadtimeslice
- asyncUploadBufferSize range — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/qualitysettings/asyncuploadbuffersize

## Steady cost and fixes

- SRP Batcher — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/reduce-draw-calls-urp/srpbatcher/srpbatcher
- SRP Batcher compatibility rules — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/reduce-draw-calls-urp/srpbatcher/srpbatcher-materials
- SRP Batcher can be slower on low-end devices — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/reduce-draw-calls-urp/srpbatcher/srpbatcher-enable
- GPU instancing needs SRP Batcher off — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/reduce-draw-calls/gpuinstancing/gpu-instancing-enable
- Static batching incompatible with BRG / GRD — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/reduce-draw-calls/optimizing-draw-calls-choose-method
- GPU Resident Drawer requirements and unsupported features — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/reduce-draw-calls-urp/reduce-rendering-work-on-cpu/gpu-resident-drawer
- GRD needs compute shaders; cameras repeat work — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/mobile-performance-optimization/mobile-optimize-rendering
- GPU occlusion culling, can add cost — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/gpu-culling
- Baked occlusion deprecated — https://docs.unity.com/en-us/engine/6000.7/manual/cameras/occlusion-culling/occlusion-culling
- Depth / Opaque Texture, Store Actions, MSAA settings — https://docs.unity.com/en-us/engine/6000.7/manual/render-pipelines/universal-render-pipeline/urp-reference/universalrp-asset
- Intermediate Texture, Native RenderPass — https://docs.unity.com/en-us/engine/6000.7/manual/render-pipelines/universal-render-pipeline/urp-reference/urp-universal-renderer
- CopyColor, CopyDepth, RenderSingleCameraInternal markers — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/understand-performance/analyze-your-project
- Lower-quality URP settings — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/optimize-for-better-performance
- TAA cannot be used with MSAA — https://docs.unity.com/en-us/engine/6000.7/manual/render-pipelines/universal-render-pipeline/anti-aliasing
- Rendering Debugger Overdraw view — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/understand-performance/rendering-debugger/reference
- Rendering Debugger in players needs Debug / Checked — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/in-urp/understand-performance/rendering-debugger/use
- HDRP Frame Settings — https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.7/manual/Frame-Settings.html
- Canvas rebuild on any change; sub-canvases — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/mobile-performance-optimization/mobile-optimize-ui
- Cull Completely and Update When Offscreen — https://docs.unity.com/en-us/engine/6000.7/manual/animation-section/animation-mecanim/mecanim-peformanceand-optimization
- Mesh LOD — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/graphics-performance-profiling/lod/mesh-lod/mesh-lod-introduction
- Mipmap streaming lowers mips under budget — https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/textures/texture-loading/texture-streaming/configure
- Burst FloatMode: default Strict, Fast alters results — https://docs.unity3d.com/Packages/com.unity.burst@1.8/api/Unity.Burst.FloatMode.html

## Mobile

- Adaptive Performance providers — https://docs.unity.com/en-us/engine/6000.7/manual/analysis/runtime-performance-scaling/adaptive-performance/get-started/providers/introduction
- Thermal metrics names — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/adaptiveperformance/thermalmetrics
- persistentDataPath on Android — https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/application/persistentdatapath
- SurfaceFlinger timestats for game frame times — https://developer.android.com/games/optimize/framerate
- gfxinfo doubt: game frame rate comes from surfaces (OpenGL / Vulkan), UI toolkit is measured separately (inference) — https://developer.android.com/games/optimize/vitals/slow-session
- Fixed performance mode, Android 11 — https://developer.android.com/games/optimize/adpf/fixed-performance-mode
- adb -e unity arguments (Activity entry point) — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/android/developing/application-entries/activity/unity-player-activity/custom-activity-command-line
- GameActivity is the default entry point — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/android/developing/application-entries/game-activity
- Xcode frame capture, FrameCapture, -enable-metal-capture — https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/cross-platform-features/xcode-frame-debugger-integration
