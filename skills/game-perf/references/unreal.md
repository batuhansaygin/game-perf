# Unreal Engine

Checked against: UE 5.9 documentation, 2026-12-30. "(4.27 doc)" marks a command documented only on an older page: confirm it prints or writes something before relying on it.

## Measure

### Build and launch
- Time a packaged build. **Development**: console, stats, profilers. **Test**: Shipping plus some of them; needs a source-built engine, and if a `stat` shows nothing there, use Development. **Shipping** removes console commands, stats and profiling tools.
- Never time PIE or the Editor: editor objects share the process (GC cost inflates) and the editor throttles. Second best: `UnrealEditor.exe <abs .uproject> <map> -game`.
- Package: `RunUAT BuildCookRun -project=<abs .uproject> -clientconfig=Development ...`. For the remaining flags, ask for the command the Project Launcher log prints.
- Timing line: `-windowed -resx=1920 -resy=1080 -novsync -log -ExecCmds="t.MaxFPS 0,r.DynamicRes.OperationMode 0" -ini:Engine:[/Script/Engine.Engine]:bSmoothFrameRate=False`
- `-ExecCmds="cmd val,cmd val"` runs after engine init. Cvars needed earlier: `-dpcvars=a=1,b=2`, or `[ConsoleVariables]` in `DefaultEngine.ini`.
- Outputs are under the build's `Saved/` (beside the packaged project, or `%LOCALAPPDATA%\<Project>\Saved` on Windows). Logs: `Saved/Logs`; `-abslog=<file>` picks the path.

### Which thread bounds the frame
| Command | Gives |
|---|---|
| `stat unit` | Frame, Game, Draw, GPU, RHIT, DynRes ms. The longest bounds the frame. GPU includes idle: blame it only when it alone is longest |
| `stat unitgraph`, `stat fps` | graph of the same; FPS |
| `stat game` | tick time by group |
| `stat scenerendering`, `stat rhi`, `stat initviews` | draw calls and passes; RHI memory and counts; culling time and visible sections |
| `stat gpu` | GPU ms per pass |
| `ProfileGPU` | one frame's GPU tree, printed to the log (read it there) |
| `stat startfile` / `stat stopfile` | `.uestats` in `Saved/Profiling/UnrealStats` |

Overlays are on screen only: ask for a screenshot, or use CSV or Insights.

### Per-frame data for `compare.mjs`: CSV profiler
- Start: `csvprofile start` / `csvprofile stop`, `csvprofile frames=N`, or launch with `-csvCaptureFrames=N` (add `-ExitAfterCsvProfiling` to quit when done).
- More columns: `-csvCategories="A,B"`, `CsvCategory <name>`, `-csvGpuStats` or `r.GPUCsvStatsEnabled 1`.
- File: `Saved/Profiling/CSV/`. Gunzip a `.csv.gz` first.
- Columns: `FrameTime` (ms), `GameThreadTime`, and more. Run `node scripts/compare.mjs stats x.csv` without `--column` to list them, then `--column FrameTime`.
- Look at the last lines before parsing: keep frame rows only (no repeated header or metadata line).
- Engine's `PerfReportTool` (CSVTools) makes HTML reports; not needed for `compare.mjs`.

### Unreal Insights
- File at launch: `-trace=cpu,gpu,frame,bookmark -tracefile=<path.utrace>`. In console: `Trace.File [path] [channels]`, `Trace.Stop`; default folder `Saved/Profiling`.
- To a trace server: `-tracehost=<ip>`; on Windows it stores under `%LOCALAPPDATA%\UnrealEngine\Common\UnrealTrace\Store\`.
- Hitch channels: `loadtime` (needs `cpu`), `file`, `assetloadtime` (needs `cpu` and `-statnamedevents`), `task`, `contextswitch`, `region`. Memory: `-trace=default,memory`, set at launch.
- `-statnamedevents` names more timers and adds overhead: find with it, time without it.
- Read a trace without the UI: `UnrealInsights.exe -OpenTraceFile=<x.utrace> -NoUI -AutoQuit -ExecOnAnalysisCompleteCmd="@=<cmds.rsp>"`, one command per line in the file, e.g. `TimingInsights.ExportTimingEvents events.csv -columns="TimerName,Duration" -threads="GameThread" -startTime=10 -endTime=20` or `TimingInsights.ExportTimerStatistics`.

### Log-based hitch records
- `stat dumphitches` writes each hitch to the log. Threshold `t.HitchFrameTimeThreshold` (ms, default 60); `t.HitchDeadTimeWindow` (default 200 ms) suppresses hitches that follow closely; `t.DumpHitches.AllThreads` widens beyond game and render threads.
- `stat dumpframe -ms=0.1` (4.27 doc): one frame's timing hierarchy to the log.

### Screenshots for `parity.mjs`
- `HighResShot 1920x1080 filename=<path>` or `Shot`; default folder `Saved/Screenshots/<platform>`. Capture at render size: temporal AA does not work above screen size (4.27 doc).
- Repeatability: `-deterministic` (= `-UseFixedTimeStep -FixedSeed`), `-fps=60`, `-benchmark` (fixed step, no skipped frames), `-notexturestreaming` for captures only.
- `-ExecCmds` fires too early for a shot. Add a debug-only C++ counter that runs `HighResShot` at a fixed frame after load with camera and simulation frozen.
- TAA/TSR history is noise: hold the view, wait the same frame count in every run, shoot the unchanged build twice for `--a` / `--a2`. Fix exposure and motion blur off in a capture-only post-process volume. An extra set with `r.AntiAliasingMethod 0` isolates geometry but proves nothing about AA.
- Movie Render Queue: `UnrealEditor-Cmd.exe <uproject> <map> -game -LevelSequence="/Game/..." -MoviePipelineConfig="/Game/..." -windowed -resx=1280 -resy=720 -log -notexturestreaming`. Set engine and render warm-up counts. It renders with its preset and the editor binary, not your packaged settings.
- Automation: `-ExecCmds="Automation RunTest <name>;Quit"`, images in `Saved/Automation/Comparisons`. "Disable Noisy Rendering Features" turns off AA, motion blur, SSR, eye adaptation and contact shadows, and the default tolerance is Low: a pass does not prove parity.

### Mobile, handheld, console
- Measure on the device. `stat unit`, `stat rhi` work there; `stat gpu` is not supported directly on most mobile devices. `memreport -full` for memory.
- Android: arguments go in `UECommandLine.txt` (push with Unreal Android File Tool); traces in `Saved/Traces`, or `-tracehost=127.0.0.1`. GPU, power and thermals need platform tools (Android Performance Analyzer, Arm Streamline, Perfetto).
- iOS: Xcode Instruments (Time Profiler, Metal System Trace, Power Profiler; watch Thermal State), Metal frame debugger.
- Mobile renderer: forward by default; deferred with `r.Mobile.ShadingPath=1` (no MSAA). Its numbers and passes differ from desktop: never extrapolate.
- Thermals: run for many minutes, compare the first and last windows, start A and B equally cool.
- Steam Deck class: same build and tools, measured on the device. Consoles: ask the user for the platform holder's tool output.

## Hitches

Ranked by how often to suspect them; reorder on evidence.

1. **PSO compilation** (first sight of a material or effect; D3D12, Vulkan, Metal). Precaching exists since 5.2 and `r.PSOPrecaching` is on by default, where the RHI supports it. Consoles have one GPU and no such hitch.
   Confirm by: launch with `-clearPSODriverCache -dpcvars=r.PSOPrecache.Validation=2,r.PSOPrecache.Validation.TrackMinimalPSOs=1`; `stat PSOPrecache` (Missed, Too late); log lines `PSO PRECACHING MISS`; Insights timers `PSOPrecache: Missed` / `Too Late`. `r.PSO.RuntimeCreationHitchThreshold` defaults to 20 ms.
   Gaps: global-shader precaching covers only some systems; ray tracing is not precached.
2. **Synchronous load** on the game thread (`TryLoad`, `LoadSynchronous`, blocking Load Asset nodes).
   Confirm by: `-trace=default,loadtime,file`, a `FlushAsyncLoading` timer on the game thread during play.
3. **Level / World Partition streaming**: adding actors to the world, registering components, BeginPlay.
   Confirm by: `stat levels`, `wp.Runtime.ToggleDrawStreamingPerfs`, `AddToWorld` timers in Insights. The budget `s.LevelStreamingActorsUpdateTimeLimit` (5 ms) cannot split one expensive component.
4. **Garbage collection** (periodic: `gc.TimeBetweenPurgingPendingKillObjects` 61.1 s; or forced by `CollectGarbage`, `obj gc`, level unload).
   Confirm by: `-LogCmds="LogGarbage Verbose"` (ms and object counts in the log), `stat gc`, spike period.
5. **Spawn bursts**: Niagara activation, physics body creation, Blueprint construction.
   Confirm by: Insights with `-statnamedevents` (`Activate (GT)`, `System Activate [GT]`), `stat physics`, `stat game`.
6. **Texture / virtual texture pool overflow** (usually blur and pop-in before stutter).
   Confirm by: `stat streaming`, `stat streamingdetails` ("over budget"); VT: `r.VT.Residency.Show 1`, `r.VT.Residency.Notify 1`, `r.VT.DumpPoolUsage`.

### Bundled PSO cache (when misses remain)
1. `[DevOptions.Shaders] NeedsShaderStableKeys=true` (platform `Engine.ini`); `bShareMaterialShaderCode=True`, `bSharedMaterialNativeLibraries=True` under `[/Script/UnrealEd.ProjectPackagingSettings]`; `r.ShaderPipelineCache.Enabled=1`.
2. Run packaged with `-logPSO` through every level and quality setting: `Saved/CollectedPSOs/*.rec.upipelinecache`.
3. Copy the `.shk` files from `Saved/Cooked/<Platform>/<Project>/Metadata/PipelineCaches` next to them; `UnrealEditor-Cmd.exe <Project> -run=ShaderPipelineCacheTools expand <dir>\*.rec.upipelinecache <dir>\*.shk <dir>\<name>_<ShaderFormat>.spc`
4. Put the `.spc` in `Build/<Platform>/PipelineCaches`, repackage. Verify: run with `-logpso`; no `Encountered a new graphics PSO` for the same content.

Also: `r.ShaderPipelineCache.StartupMode` (1 Fast, 2 Background, 3 Precompile). One cache per platform and RHI (D3D12, Vulkan, Metal, OpenGL ES; not D3D11).

## Steady cost

Split first: at `r.ScreenPercentage 50`, GPU time falling sharply means pixel-bound. No change means CPU, or GPU geometry / shadows. A diagnostic only.

1. **GPU pixels**: Lumen, translucency overdraw, post-processing, volumetrics.
   Confirm by: `ProfileGPU` / `stat gpu` pass times, the split above; Insights `gpu` channel.
2. **GPU shadows and geometry**: Virtual Shadow Maps (non-Nanite casters cost far more than Nanite; moving sun), small triangles.
   Confirm by: Shadow Depths and Shadow Projection times; `NaniteStats` (`NaniteStats List` for views).
3. **Draw thread**: too many primitives or draws.
   Confirm by: `stat unit` Draw longest, `stat scenerendering`, `stat initviews`.
4. **Game thread**: ticking actors and components, Blueprint work, animation.
   Confirm by: `stat game`, `dumpticks` (all tick functions, to the log), `stat anim`, Insights `cpu`.

View modes (console; debug views are absent from Test and Shipping): `viewmode shadercomplexity`, `viewmode quadoverdraw`, `viewmode shadercomplexitywithquadoverdraw`, `viewmode lightcomplexity`, `viewmode lodcoloration`, `viewmode hlodcoloration`; `viewmode lit` to return.

## Fixes

One at a time, behind a switch (cvar or project flag). "Lossless" holds only after parity passes on every affected map.

| Fix | Use when | Class | Prove |
|---|---|---|---|
| `bCanEverTick = false` on actors / components with no per-frame work | `dumpticks` shows them | lossless | dumpticks count, game ms, parity, gameplay test |
| Hot Blueprint logic to C++, same order and results | Blueprint tops the game thread | lossless | behaviour test, parity |
| Pool spawned actors / effects, full state reset | spawn-burst hitches | lossless | hitch log, parity mid-effect |
| Soft references plus async preload finished before first use | sync-load hitches, oversized hard-reference chains | lossless; pop-in if late | no `FlushAsyncLoading`; shots at first use |
| Async loading thread: `[/Script/Engine.EditorStreamingSettings] s.AsyncLoadingThreadEnabled=True` | load work stalls the game thread | lossless picture; engine or plugin code may race | check the thread in a trace (the cvar reference calls the variable a placeholder); run with `-dpcvars=s.DetectRaceDuringLoading=1` |
| PSO precache coverage, bundled cache, hold the loading screen until compiled | PSO misses | lossless | zero misses on a cleared driver cache |
| Precache fallback: `r.PSOPrecache.ProxyCreationDelayStrategy` 0 skips the draw, 1 draws the default material | object not ready in time | **visible either way** | prefer waiting; shots at first sight |
| Features proven unused, off: Custom Depth-Stencil Pass, Generate Mesh Distance Fields (Lumen software tracing needs them), Support Hardware Ray Tracing, unused permutation options (stationary skylight, low-quality lightmaps, point light whole-scene shadows), `r.AllowStaticLighting=0` (no baked lighting anywhere) | cost, memory or PSO count with no consumer | lossless only if unused | search content and code, parity on every map, log warnings |
| Actor clustering (`gc.ActorClusteringEnabled=1`, default 0; actors opt in with `bCanBeInCluster`) | many long-lived static objects | lossless picture; a cluster stays alive as one | GC ms, memory over time |
| Fewer live UObjects | GC reachability is long | lossless | LogGarbage ms and counts |
| `gc.AllowIncrementalReachability=1` (since 5.4, **experimental**, not thread safe; docs advise single-threaded builds such as dedicated servers; needs `TObjectPtr` everywhere) | such a server | lossless picture, stability risk | soak test |
| Occlusion: keep on; precomputed visibility volumes; `r.HZBOcclusion=1` | visibility cost, static scenes | lossless intent | `stat initviews`, camera fly-through shots |
| ISM for repeated meshes (plain ISM with Nanite; HISM for many static non-Nanite) | draw thread bound | near-lossless (LOD selection can differ) | draw count, parity near and far |
| Enable Nanite (Opaque / Masked only; DX12 SM6; fallback mesh used for ray tracing) | dense geometry, costly VSM | near-lossless | side by side, shadows and reflections too |
| Merge actors, LOD, HLOD | many small distant meshes | near-lossless; lossy if aggressive | A/B along a path, user consent |
| Cull Distance Volume pairs (0 = never) | tiny props drawn far away | near-lossless if unresolvable, else lossy | shots at the cull distance |
| `OnlyTickPoseWhenRendered` | off-screen skeletal meshes cost game time | near-lossless (off-screen montages, shadows, root motion can change) | gameplay test, shadow shots |
| Longer `TickInterval` | periodic logic | near-lossless unless it drives nothing visible | behaviour test |
| Right-size textures; raise `r.Streaming.PoolSize` or VT pools | pool over budget | changes texture sharpness and memory: consent | stat streaming, shots |
| `r.ScreenPercentage`, TSR / DLSS / FSR, dynamic resolution, `sg.*`, `r.ViewDistanceScale`, `r.DetailMode`, `r.SkeletalMeshLODBias`, `r.Shadow.Virtual.ProjectionResolutionScale`, `r.Shadow.RadiusThreshold`, `r.VT.PoolSizeScale` < 1, `r.Lumen.DiffuseIndirect.Allow 0` | user asked to trade quality | **lossy** | user's explicit request |

## Traps
- A frame cap, VSync or `bSmoothFrameRate` flattens A and B. With a cap, CSV `FrameTime` also jitters: uncap.
- CSV columns can be offset by a frame from each other (reported for 5.8; `csv.UseLegacyFrameTime`): do not explain one spike from one row.
- Background throttling: keep `t.IdleWhenNotForeground 0` (default); in the Editor the switch is "Use Less CPU when in Background".
- A warm driver cache hides PSO hitches: `-clearPSODriverCache` on every hitch run, both A and B. A warm DDC or your dev machine does not show a player's first run.
- Dynamic resolution absorbs regressions: force it off and check the DynRes line.
- Scalability can differ per machine (hardware benchmark, saved `GameUserSettings.ini`, device profiles). Check the `sg.*` values of both runs.
- `-benchmark` / fixed step changes simulation time: use the same flags for A and B and do not quote them as player numbers.
- Overlays, `-statnamedevents`, verbose logging and tracing cost time: same instrumentation in both states.
- `r.PSOPrecache*` cvars cannot be changed at runtime: set them at launch.
- Texture streaming and temporal history make two shots differ: that is noise to mask, never proof that a change is safe.
