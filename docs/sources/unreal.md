# Sources for references/unreal.md (UE 5.9, checked 2026-12-30)

D = https://dev.epicgames.com/documentation/en-us/unreal-engine
L = https://dev.epicgames.com/community/learning

## Version, builds, launch
- 5.9 is the current release — https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5-9-release-notes
- Development / Test / Shipping definitions — https://dev.epicgames.com/documentation/en-us/unreal-engine/build-configurations-reference-for-unreal-engine
- Test needs a source-built engine — https://dev.epicgames.com/community/learning/tutorials/opWW/unreal-engine-profiling-game-memory-and-performance
- Measure GC outside PIE, LogGarbage verbose, forced full purges — https://dev.epicgames.com/community/learning/knowledge-base/xaY1/unreal-engine-primer-debugging-garbage-collection-performance
- BuildCookRun -project -clientconfig, Project Launcher prints the line — https://dev.epicgames.com/documentation/unreal-engine/build-operations-cooking-packaging-deploying-and-running-projects-in-unreal-engine
- -ini: override syntax, bSmoothFrameRate section — https://dev.epicgames.com/documentation/unreal-engine/configuration-files-in-unreal-engine
- -ExecCmds, -dpcvars, -novsync, -abslog, -benchmark, -fps, -deterministic, -csv* flags, -clearPSODriverCache, -statnamedevents — https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-commandline-arguments-reference
- Saved/Logs folder — https://dev.epicgames.com/documentation/unreal-engine/introduction-to-performance-profiling-and-configuration-in-unreal-engine

## Stats and profilers
- stat unit / unitgraph / gpu / game / rhi / scenerendering / initviews / levels / streaming / gc / anim / physics / startfile / dumphitches — https://dev.epicgames.com/documentation/unreal-engine/stat-commands-in-unreal-engine
- GPU time includes idle; ProfileGPU prints to the log — https://dev.epicgames.com/documentation/en-us/unreal-engine/graphics-programming-overview-for-unreal-engine
- t.HitchFrameTimeThreshold 60 ms, HitchDeadTimeWindow, DumpHitches.AllThreads, t.IdleWhenNotForeground, r.VSync, csv.*, r.DynamicRes.*, gc.* defaults, r.AllowStaticLighting, r.AntiAliasingMethod, r.ScreenPercentage, r.GPUCsvStatsEnabled — https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-console-variables-reference
- dumpticks, CsvProfile, CsvCategory, Trace.*, wp.Runtime.*, r.VT.DumpPoolUsage — https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-console-commands-reference
- stat dumpframe -ms (4.27) — https://dev.epicgames.com/documentation/en-us/unreal-engine/cpu-profiling?application_version=4.27
- csvprofile start/stop/frames, -csvCaptureFrames, output folder, one row per frame (4.27) — https://dev.epicgames.com/documentation/en-us/unreal-engine/csv-profiler?application_version=4.27
- CSV FrameTime differs from stat unit under a frame cap (forum, staff reply) — https://forums.unrealengine.com/t/different-frametime-metric-in-csv-profiler-and-stat-unit/2609131
- CSV FrameTime one row off GameThreadTime, csv.UseLegacyFrameTime (forum) — https://forums.unrealengine.com/t/frametime-stat-from-csv-profiler-is-one-frame-late-in-5-8-0-preview1/2729845
- PerfReportTool turns CSVs into HTML — https://dev.epicgames.com/community/learning/talks-and-demos/0zx9/unreal-engine-a-tech-artist-s-guide-to-automated-performance-testing-unreal-fest-bali-2025
- -trace, -tracefile, -tracehost, channels and dependencies — https://dev.epicgames.com/documentation/unreal-engine/unreal-insights-reference-in-unreal-engine-5
- Default channels, trace store folder — https://dev.epicgames.com/documentation/unreal-engine/trace-in-unreal-engine-5
- Headless Insights run with a response file, export commands — https://dev.epicgames.com/documentation/unreal-engine/using-the-timers-and-counters-tabs-in-unreal-insights-for-unreal-engine
- ExportTimingEvents options — https://dev.epicgames.com/community/learning/knowledge-base/lwx6/unreal-engine-unreal-insights-automated-trace-analysis-and-csv-export

## Screenshots
- HighResShot syntax, Shot, folder — https://dev.epicgames.com/documentation/en-us/unreal-engine/taking-screenshots-in-unreal-engine
- Temporal AA and oversize HighResShot (4.27) — https://dev.epicgames.com/documentation/en-us/unreal-engine/taking-screenshots?application_version=4.27
- MRQ command line, -notexturestreaming — https://dev.epicgames.com/documentation/unreal-engine/using-command-line-rendering-with-move-render-queue-in-unreal-engine
- MRQ warm-up counts — https://dev.epicgames.com/community/learning/tutorials/l4OR/unreal-engine-movie-render-queue-warmup-and-first-frame-issues
- Automation command line — https://dev.epicgames.com/documentation/en-us/unreal-engine/run-automation-tests-in-unreal-engine
- Comparison folder, noisy features, Low tolerance — https://dev.epicgames.com/documentation/en-us/unreal-engine/screenshot-comparison-tool-in-unreal-engine

## Mobile
- stat gpu unsupported on most devices, stat rhi, memreport -full — https://dev.epicgames.com/documentation/en-us/unreal-engine/optimization-and-development-best-practices-for-mobile-projects-in-unreal-engine
- UECommandLine.txt, UAFT, Saved/Traces — https://dev.epicgames.com/documentation/unreal-engine/how-to-use-unreal-insights-to-profile-android-games-for-unreal-engine
- Android platform tools, thermals — https://dev.epicgames.com/documentation/unreal-engine/profile-android-projects-with-platformnative-tools
- iOS Instruments, Thermal State — https://dev.epicgames.com/documentation/unreal-engine/profiling-ios-projects-with-platformnative-tools
- Forward default, r.Mobile.ShadingPath, no MSAA in deferred — https://dev.epicgames.com/documentation/en-us/unreal-engine/mobile-rendering-and-shading-modes-for-unreal-engine

## Hitches
- PSO cvars, validation, stat PSOPrecache, coverage limits, no runtime changes — https://dev.epicgames.com/documentation/unreal-engine/pso-precaching-for-unreal-engine
- Precaching since 5.2; consoles have no PSO hitches — https://www.unrealengine.com/tech-blog/game-engines-and-shader-stuttering-unreal-engines-solution-to-the-problem
- Enabled by default; bundled cache platforms, not D3D11; no ray tracing — https://dev.epicgames.com/documentation/unreal-engine/avoiding-runtime-shader-compilation-in-unreal-engine
- Bundled PSO cache workflow — https://dev.epicgames.com/documentation/unreal-engine/manually-creating-bundled-pso-caches-in-unreal-engine
- Blocking load calls, FlushAsyncLoading timer — https://dev.epicgames.com/community/learning/tutorials/qpll/unreal-engine-level-streaming-hitching-guide
- AddToWorld budget 5 ms, single component not split — https://dev.epicgames.com/community/learning/tutorials/qpll/unreal-engine-level-streaming-hitching-guide
- Async loading thread ini setting, race detection — https://dev.epicgames.com/documentation/unreal-engine/asynchronous-level-loading-in-unreal-engine
- Incremental GC experimental, thread safety, TObjectPtr — https://dev.epicgames.com/documentation/unreal-engine/incremental-garbage-collection-in-unreal-engine
- Incremental reachability since 5.4 — https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5.4-release-notes?application_version=5.4
- Actor clustering opt-in, cluster kept alive as a whole — https://dev.epicgames.com/documentation/en-us/unreal-engine/garbage-collection-settings-in-the-unreal-engine-project-settings
- Niagara activation timers, -statnamedevents overhead — https://dev.epicgames.com/documentation/unreal-engine/measuring-performance-in-niagara
- VT residency HUD and pool dump — https://dev.epicgames.com/documentation/unreal-engine/virtual-texture-memory-pools-in-unreal-engine
- Streaming pool cvar — https://dev.epicgames.com/documentation/unreal-engine/texture-streaming-configuration-in-unreal-engine

## Steady cost and fixes
- NaniteStats — https://dev.epicgames.com/documentation/unreal-engine/nanite-technical-details
- Nanite blend modes, SM6, fallback mesh — https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine
- VSM cost buckets, non-Nanite cost, r.Shadow.RadiusThreshold — https://dev.epicgames.com/documentation/en-us/unreal-engine/virtual-shadow-maps-in-unreal-engine
- r.Shadow.Virtual.ProjectionResolutionScale (5.9) — https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5-9-release-notes
- viewmode commands — https://dev.epicgames.com/documentation/en-us/unreal-engine/viewport-modes-in-unreal-engine
- viewmode quadoverdraw, debug views absent in Test / Shipping — https://dev.epicgames.com/community/learning/tutorials/BbwO9/unreal-engine-translucency-and-overdraw-in-unreal-why-layers-cost-how-to-see-them-and-how-to-cut-them
- Actor tick settings — https://dev.epicgames.com/documentation/en-us/unreal-engine/common-memory-and-cpu-performance-considerations-in-unreal-engine
- ISM versus HISM with Nanite — https://dev.epicgames.com/documentation/en-us/unreal-engine/instanced-static-mesh-component-in-unreal-engine
- Project rendering settings (custom depth, distance fields, permutations) — https://dev.epicgames.com/documentation/en-us/unreal-engine/rendering-settings-in-the-unreal-engine-project-settings
- Occlusion, HZB, precomputed visibility — https://dev.epicgames.com/documentation/en-us/unreal-engine/visibility-and-occlusion-culling-in-unreal-engine
- Cull distance pairs — https://dev.epicgames.com/documentation/en-us/unreal-engine/cull-distance-volumes-in-unreal-engine
- OnlyTickPoseWhenRendered — https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/EVisibilityBasedAnimTickOption
- Scalability groups and cvars — https://dev.epicgames.com/documentation/en-us/unreal-engine/scalability-reference-for-unreal-engine
- Saved GameUserSettings.ini, hardware benchmark — https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/UGameUserSettings
- "Use Less CPU when in Background" — https://dev.epicgames.com/documentation/unreal-engine/API/Editor/UnrealEd/UEditorPerformanceSettings
