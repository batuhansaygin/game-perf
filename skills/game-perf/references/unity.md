# Unity
Checked against: Unity 6.7 LTS (6000.7), 2026-12-30. Older projects: check the "since" notes; web export is covered elsewhere.

## Measure

Time a **player build** on the target device, never Play mode: the Editor shares the main thread, emulates vsync with `WaitForTargetFPS`, adds allocations (`GetComponent`) and ignores `Application.backgroundLoadingPriority`. Find pipeline (URP, HDRP, Built-In), Unity version, scripting back end (Mono or IL2CPP; compare like with like) and graphics API first. HDRP and Built-In are deprecated (no reason to switch pipeline in a perf task).

Two builds: **release** for timings; **Development** for markers, Profiler, Frame Debugger and GC counters. Since 6.6 Development Build no longer implies "Checked" managed code: set **Managed Code Variant** (Release / Instrumented / Checked / Debug) deliberately. **Script Debugging** equals Debug, which is unoptimized: keep it off.

Build from the command line: `Unity -batchmode -quit -projectPath <dir> -executeMethod PerfBuild.Build -logFile -`
```csharp
// Assets/Editor/PerfBuild.cs
using System.Linq; using UnityEditor; using UnityEditor.Build.Reporting;
public static class PerfBuild {
    public static void Build() {
        PlayerSettings.enableFrameTimingStats = true;   // project setting: revert afterwards
        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions {
            scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray(),
            locationPathName = "Builds/perf/Game.exe",  // match the platform
            target = BuildTarget.StandaloneWindows64,
            options = BuildOptions.Development,         // None for the release timing build
            extraScriptingDefines = new[] { "PERF" } });
        if (report.summary.result != BuildResult.Succeeded) EditorApplication.Exit(1);
    }
}
```
Recorder (screenshot class below). Run: `<player> -screen-fullscreen 0 -screen-width 1920 -screen-height 1080 -logFile run.log -perfOut <abs>/a1.csv -warmup 10 -seconds 60`. Add `-uncap 0` for hitch runs (as shipped). Enable Player > **Run In Background**.
```csharp
// PerfRecorder.cs
using System; using System.Globalization; using System.IO; using System.Text;
using Unity.Profiling; using UnityEngine;
public sealed class PerfRecorder : MonoBehaviour {
    const int Max = 200000, Cols = 11;
    readonly double[] rows = new double[Max * Cols];        // preallocated: no per-frame garbage
    readonly FrameTiming[] ft = new FrameTiming[1];
    ProfilerRecorder draws, setPass, tris, gc, main;
    float t, warmup, seconds; int n;
    public static string Arg(string key, string def) {      // also use for A/B switches
        var a = Environment.GetCommandLineArgs(); int i = Array.IndexOf(a, key);
        return i >= 0 && i + 1 < a.Length ? a[i + 1] : def;
    }
#if PERF
    [RuntimeInitializeOnLoadMethod] static void Boot() => DontDestroyOnLoad(new GameObject("Perf",
        Arg("-shots", null) == null ? typeof(PerfRecorder) : typeof(PerfShots)));
#endif
    void Start() {
        warmup = float.Parse(Arg("-warmup", "10"), CultureInfo.InvariantCulture);
        seconds = float.Parse(Arg("-seconds", "60"), CultureInfo.InvariantCulture);
        if (Arg("-uncap", "1") == "1") {
            QualitySettings.vSyncCount = 0;                 // ignored on Android / iOS
            Application.targetFrameRate = Application.isMobilePlatform   // -1 there means 30 fps
                ? (int)Math.Round(Screen.currentResolution.refreshRateRatio.value) : -1;
        }
        draws = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count");
        setPass = ProfilerRecorder.StartNew(ProfilerCategory.Render, "SetPass Calls Count");
        tris = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Triangles Count");
        gc = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "GC Allocated In Frame"); // not in release
        main = ProfilerRecorder.StartNew(ProfilerCategory.Internal, "Main Thread");       // nanoseconds
    }
    void Update() {
        FrameTimingManager.CaptureFrameTimings();
        t += Time.unscaledDeltaTime;
        if (t < warmup || n >= Max) return;
        var f = FrameTimingManager.GetLatestTimings(1, ft) > 0 ? ft[0] : default;
        int o = n++ * Cols;
        rows[o] = Time.unscaledDeltaTime * 1000.0; rows[o + 1] = f.cpuFrameTime;
        rows[o + 2] = f.cpuMainThreadFrameTime; rows[o + 3] = f.cpuRenderThreadFrameTime;
        rows[o + 4] = f.cpuMainThreadPresentWaitTime; rows[o + 5] = f.gpuFrameTime;
        rows[o + 6] = draws.LastValue; rows[o + 7] = setPass.LastValue; rows[o + 8] = tris.LastValue;
        rows[o + 9] = gc.LastValue; rows[o + 10] = main.LastValue / 1e6;
        if (t >= warmup + seconds) { Save(); enabled = false; Application.Quit(); }
    }
    void OnDestroy() { draws.Dispose(); setPass.Dispose(); tris.Dispose(); gc.Dispose(); main.Dispose(); }
    void Save() {
        var s = new StringBuilder("frame_ms,cpu_ms,cpu_main_ms,cpu_render_ms,present_wait_ms,gpu_ms,draws,setpass,tris,gc_bytes,main_ms\n");
        for (int i = 0; i < n * Cols; i++)
            s.Append(rows[i].ToString("0.###", CultureInfo.InvariantCulture)).Append(i % Cols == Cols - 1 ? '\n' : ',');
        File.WriteAllText(Arg("-perfOut", Path.Combine(Application.persistentDataPath, "perf.csv")), s.ToString());
    }
}
```
- Analyze: `compare.mjs stats a1.csv --column frame_ms`; A/B: `compare.mjs ab --a a*.csv --b b*.csv --column frame_ms`.
- `FrameTiming` values are ms, arrive 4 frames late, and `gpu_ms` = 0 means no result (drop those rows). No GPU time on Linux OpenGL; on Metal it can exceed the frame time. An all-zero counter column means unavailable, not zero.
- There is no total "Batches Count" counter; use draw and SetPass calls, plus `SRP Batcher Draw Calls Count`, `BRG Draw Calls Count`, `Shadow Casters Count`. List all names with `ProfilerRecorderHandle.GetAvailable`.

Deeper captures (Development player):
- Startup: `-profiler-enable -profiler-log-file <abs>/cap.raw -profiler-capture-frame-count 2000`. In code: `Profiler.logFile` (absolute), `enableBinaryLog = true`, `enabled = true`; then `enabled = false; logFile = ""`.
- Ask the user: Profiler > Load `cap.raw` (holds 600 to 4,000 frames); Profile Analyzer package > Pull Data, Compare view, Save `.pdata`; send screenshots of the Hierarchy (GC.Alloc column) at the worst frame.
- Live: Build Profiles > Development Build + Autoconnect Profiler. **Deep Profiling** instruments every method and slows the game heavily: use to locate, never to time. Call Stacks on `GC.Alloc` is cheaper.
- Frame Debugger attaches to Development players: ask for right-click event > Copy Event Info. Stats button (Game view, Editor) is for counts only.
- Memory: `Unity.Profiling.Memory.MemoryProfiler.TakeSnapshot(path, callback)`; user opens it in the Memory Profiler package.
- Static check without UI: an Editor script calling `new ProjectAuditor().Audit().Save(path)`, run with `-batchmode -executeMethod`.

**CPU or GPU** (read uncapped):

| Evidence | Bound by |
|---|---|
| `gpu_ms` ≈ `frame_ms`, high present wait; main in `Gfx.WaitForPresentOnGfxThread` while render thread sits in `Gfx.PresentFrame` | GPU |
| `cpu_main_ms` ≈ `frame_ms`; render thread in `Gfx.WaitForCommands` | main thread |
| `cpu_render_ms` ≈ `frame_ms`; main in `Gfx.WaitForRenderThread` | render thread (draw submission) |
| `WaitForTargetFPS` | a frame cap or vsync: uncap and re-read |

The GPU Usage Profiler module does not work on Vulkan or Metal, or with Graphics Jobs in the Editor; use `FrameTiming` or a vendor tool (Xcode on Apple).

**Screenshots for `parity.mjs`:** run the same build twice (`-shots <abs>/a`, `<abs>/a2`), the changed one once (`b`), then `parity.mjs check --a a --a2 a2 --b b`. Needs a display: no `-batchmode`.
```csharp
// PerfShots.cs
using System.Collections; using System.IO; using UnityEngine;
public sealed class PerfShots : MonoBehaviour {
    IEnumerator Start() {
        var dir = PerfRecorder.Arg("-shots", null);
        // wait here until the level has finished loading
        Time.captureDeltaTime = 1f / 60f;                   // game time only; unscaledTime still runs free
        Random.InitState(12345);
        foreach (var p in FindObjectsByType<ParticleSystem>()) {   // 6.3 and older: pass FindObjectsSortMode.None
            p.Stop(false, ParticleSystemStopBehavior.StopEmittingAndClear);
            p.useAutoRandomSeed = false; p.randomSeed = 1; p.Play(false);
        }
        Directory.CreateDirectory(dir);
        for (int frame = 0; frame <= 600; frame++) {
            // pose camera and scripted objects from `frame` only, never wall time or physics; hide FPS HUD
            yield return new WaitForEndOfFrame();
            if (frame % 200 != 0) continue;
            var tex = ScreenCapture.CaptureScreenshotAsTexture();
            File.WriteAllBytes(Path.Combine(dir, $"f{frame:D4}.png"), tex.EncodeToPNG());
            Destroy(tex);
        }
        Application.Quit();
    }
}
```

## Hitches
Likely order (a judgement; confirm before fixing).
1. **Shader variant / PSO first use.** Confirm: `Shader.CreateGPUProgram`, `CreateGraphicsGraphicsPipelineImpl` inside the spike; or Graphics > **Log Shader Compilation** (development) and read the player log. Seen on a clean install, hidden once the driver has cached.
2. **Synchronous load, big `Instantiate`, scene activation.** `Resources.Load`, `LoadScene`, Addressables `WaitForCompletion`; `Awake` / `OnEnable` of async loads still run on the main thread. Confirm: the sample under the spike in Hierarchy view; async integration shows as `Application.Integrate Assets in Background` (per-frame cap by `backgroundLoadingPriority`: Low 2, BelowNormal 4, Normal 10, High 50 ms).
3. **Garbage collection.** Confirm: `GC.Collect` in the spike, `gc_bytes` > 0 in steady play. Sources: array-returning Unity APIs (a copy per access), string concatenation, closures, boxing, `params`, growing lists, allocating physics queries.
4. **Physics catch-up.** Confirm: several `FixedBehaviourUpdate` / physics steps in the long frame. Default step 0.02 s; **Maximum Allowed Timestep** caps the spiral.
5. **Uploads.** Confirm: `AsyncUploadManager.AsyncBufferResized`; texture / mesh upload after a load.

## Steady cost
CPU bound:
1. **Draw submission** (SetPass, draws). Confirm: counters, Frame Debugger. SRP Batcher breakers: `MaterialPropertyBlock`, particles, shaders without `UnityPerMaterial` / `UnityPerDraw` buffers; many shader variants shorten batches.
2. **Scripts**: many `Update` calls, hot managed loops. Confirm: `BehaviourUpdate`, self time.
3. **Cameras and culling**: every active camera repeats culling and passes. Confirm: URP `RenderSingleCameraInternal` marker once per camera.
4. **Animation, skinning, physics, UI rebuild**: `Animators.*`, physics markers, UI / UI Details Profiler modules (any moved or recolored element rebuilds its Canvas).

GPU bound (find which by toggling one feature behind a switch):
1. **Fill**: overdraw, transparent layers, full-screen effects, resolution. Confirm: Rendering Debugger > Overdraw (player needs Managed Code Variant Debug / Checked); GPU time falls with a smaller window.
2. **Shadows and real-time lights**: casters x lights x cascades. Confirm: `Shadow Casters Count`, toggle.
3. **Unused passes and copies**: `CopyDepth`, `CopyColor`, idle renderer features, MSAA. Confirm: Frame Debugger.
4. **Geometry**: vertex count, skinned meshes, missing culling / LOD. Confirm: `Triangles Count`.

## Fixes
Classes: **lossless** (by construction or proven) · **near-lossless** (side-by-side proof **and user consent**) · **lossy** (only on explicit request). Prove every row: `parity.mjs check` (include views that exercise it) plus `compare.mjs ab`. A changed picture demotes a lossless row.

| Fix | Use when | Class | Also prove |
|---|---|---|---|
| Trace and warm `GraphicsStateCollection` (`WarmUpProgressively` on a loading screen, or Graphics > Shader Loading > Collection Startup Behavior) | PSO hitches | lossless | clean install. Since 6.0; namespace `UnityEngine.Rendering` since 6.4 (`.Experimental.Rendering` before). Trace only in development, one per platform / API / quality level |
| `ShaderVariantCollection.WarmUp` / Preload Shaders | DX11, OpenGL, before 6.1 | lossless | not on DX12, Vulkan, Metal (wrong PSOs) |
| `LoadSceneAsync`, `Resources.LoadAsync`, `InstantiateAsync`, Addressables async | load hitches | lossless (near-lossless if pop-in shows) | activation spike |
| `ObjectPool<T>`; pass parent to `Instantiate` | spawn spikes | lossless | reused state reset |
| `backgroundLoadingPriority`, `QualitySettings.asyncUploadTimeSlice` (1-33 ms), `asyncUploadBufferSize` (2-2047 MB, fit largest asset) | streaming hitches | lossless | load time, memory |
| Remove allocations; `*NonAlloc` queries; reused buffers; `Physics.reuseCollisionCallbacks` (default on) | GC spikes | lossless | buffer size; no kept `Collision` |
| Incremental GC (default) on / off; `GarbageCollector.GCMode` off during play | GC spikes / write-barrier cost | lossless | memory growth |
| SRP Batcher on; property blocks to materials / Material Variants | SetPass cost | lossless | some low-end devices run faster without |
| Static batching | non-moving, shared material, no GRD | lossless | memory |
| GPU instancing checkbox | many copies, outside SRP Batcher | lossless | that it beats SRP Batcher |
| GPU Resident Drawer (needs Forward+ / Deferred+, SRP Batcher, BRG Variants = Keep All, compute; static batching off) | many mesh renderers | near-lossless | lights, probes, LOD cross-fade differ; older devices |
| GPU occlusion culling (needs GRD) | heavy occlusion | lossless after parity | can cost more than it saves |
| Baked occlusion culling | existing setups only | lossless after parity | **deprecated in 6.7**; hidden in new projects |
| Tight camera culling masks (6.7 URP skips empty passes) | HUD / extra cameras | lossless | |
| URP Depth Texture, Opaque Texture off (asset and camera overrides) | nothing samples them | lossless | refraction, depth effects |
| Remove unused renderer features; Intermediate Texture = Auto; Store Actions Auto / Discard; Native RenderPass on | idle passes, mobile bandwidth | lossless | Render Graph Viewer |
| HDRP: disable unused effects in camera Frame Settings | effect not visible anywhere | lossless after parity | |
| MSAA off where a post AA also runs | edge cost | near-lossless (edges change) | TAA cannot be combined with MSAA |
| Split static and animated UI into sub-canvases | rebuild spikes | lossless | sort order |
| Burst + Jobs | hot loops | lossless for picture if outputs match | keep `FloatMode` default (Strict); `Fast` alters results |
| Mono to IL2CPP | script-bound | lossless for picture | plug-ins, reflection, behaviour |
| LOD Group / Mesh LOD | geometry-bound | near-lossless | transitions in motion |
| Animator Cull Completely; Update When Offscreen off | many offscreen characters | near-lossless | events, root motion, shadows |
| Mipmap streaming | texture memory / load | near-lossless (lossy if budget is tight) | pop-in |
| Change graphics API (Vulkan / OpenGL ES, D3D11 / 12) | API overhead | near-lossless | parity across devices |
| Fixed Timestep up, Maximum Allowed Timestep down | physics-bound | lossy (changes behaviour) | |
| Shadow distance / resolution / cascades / soft shadows, additional light shadows | GPU | lossy | |
| Render Scale, upscalers, `Screen.SetResolution`, dynamic resolution | fill-bound | lossy | |
| LOD Bias, mipmap limit, Skin Weights, lower quality tier, post effects off, far plane / `layerCullDistances` | GPU / CPU | lossy | |
| Adaptive Performance scalers, 30 fps cap | thermals | lossy | |

**Mobile sustained test:** run 10 minutes or more from a cool device, record the whole run, compare first and last minute. `AdaptivePerformance.Holder.Instance.ThermalStatus.ThermalMetrics` (provider package for the platform) gives `TemperatureLevel` / `WarningLevel`.
- Android: pull `perf.csv` from `/storage/emulated/0/Android/data/<package>/files`. Cross-check: `adb shell dumpsys SurfaceFlinger --timestats -clear -enable`, play, `-dump`, `-disable` (present-to-present histogram per layer). Do not assume `gfxinfo` sees Unity's surface. For A/B clocks (Android 11+): `adb shell cmd power set-fixed-performance-mode-enabled true` (still heats; reset after).
- Android args: `adb shell am start -n <pkg>/<activity> -e unity "<args>"` is documented for the Activity entry point; new projects default to GameActivity, so verify they arrive (the recorder's defaults work without).
- iOS / macOS: ask for an Xcode GPU frame capture (macOS: Build Profiles > Create Xcode Project; scheme GPU Frame Capture = Metal), or call `FrameCapture.BeginCaptureToFile` and launch with `-enable-metal-capture` (not on iOS without Xcode).

## Traps
- Editor numbers. Vsync left on: `targetFrameRate` is ignored while `vSyncCount` > 0; mobile ignores `vSyncCount` and defaults to 30 fps.
- Uncapped runs give incremental GC no idle slot (it uses leftover time only with vsync or a target rate): judge hitches capped, steady cost uncapped.
- Profiler, Deep Profiling, Call Stacks and Debug / Checked code all cost time. A/B within one build type.
- OpenGL ES: frame timing itself can slow the GPU. Release players lack `GC Allocated In Frame`.
- Startup seconds mixed into steady state; or cut off when hitches at startup are the question.
- Different quality level or resolution between runs: pin with `-screen-quality <name>` and the `-screen-*` args, and log both.
- Shader stutter measured on a warmed device. Reinstall or clear app data, and state whether the driver cache was cold.
- Unfocused player pauses without Run In Background. Laptop on battery, hot phone: rerun baseline last (A, B, A).
