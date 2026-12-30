# Mobile
Checked against: Android 17 (API 37; 37.2 = QPR2) and AOSP `main`, Android Performance Analyzer 1.0.0, iOS 27 / Xcode 27 / Safari 27, Arm GPU Best Practices 3.4, Qualcomm 80-78185-2, PowerVR and Perfetto docs, 2026-12-30. Commands were checked against documentation and source, not run on a device: confirm each one produces rows before relying on it.

Engine advice is in the engine pages. On a phone, render resolution, upscalers, a 30 fps cap, texture resolution and fewer effects often are what reaches a sustainable rate. They are lossy: offer them with measured numbers, let the user decide, never apply them as a default.

## Measure
Time a release build, on a real phone, at a known refresh rate (first line of `SurfaceFlinger --latency` = vsync period, ns). With no phone, report counts and CPU logic only; no mobile frame-time verdict.

### Android native (USB debugging; Android 11+ can use `adb pair <ip:port>` instead of a cable)
`dumpsys gfxinfo` covers HWUI (View / Canvas) only. Unity, Unreal, OpenGL and Vulkan frames are not in it, even when it prints rows. For games start with SurfaceFlinger or Perfetto.

| Question | Command | To a file |
|---|---|---|
| UI-toolkit frames (not GL / Vulkan) | `adb shell dumpsys gfxinfo <pkg> reset`, exercise, then `... gfxinfo <pkg> framestats` | `> gfx.txt`; `compare.mjs stats gfx.txt --format gfxinfo` |
| Game FPS and present-to-present histogram | `adb shell dumpsys SurfaceFlinger --timestats -clear -enable`, play, `... --timestats -dump`, then `... --timestats -disable` | `> stats.txt`; read the block of the layer `SurfaceView[<pkg>/...](BLAST)#N` (`averageFPS`, `presentToPresent`; buckets, not frames) |
| Per-frame present times of one layer | `... SurfaceFlinger --list`, then `adb shell "dumpsys SurfaceFlinger --latency '<layer>'"` | polling loop below |
| CPU scheduling, GPU / display timeline | `adb shell perfetto -o /data/misc/perfetto-traces/t.pftrace -t 20s sched freq idle am wm gfx view binder_driver hal dalvik` | `adb pull` it; open in ui.perfetto.dev |

- gfxinfo rows: CSV between `---PROFILEDATA---` lines, last 120 frames; do not concatenate overlapping dumps. Parse by header name (older releases have fewer columns). AOSP `main`: `Flags, FrameTimelineVsyncId, IntendedVsync, Vsync, InputEventId, HandleInputStart, AnimationStart, PerformTraversalsStart, DrawStart, FrameDeadline, FrameInterval, FrameStartTime, SyncQueued, SyncStart, IssueDrawCommandsStart, SwapBuffers, FrameCompleted, DequeueBufferDuration, QueueBufferDuration, GpuCompleted, SwapBuffersCompleted, DisplayPresentTime, CommandSubmissionCompleted`.
- Duration = `FrameCompleted - IntendedVsync` (ns); GPU roughly `GpuCompleted - SwapBuffers`. The `FrameInterval` / `FrameStartTime` labels are swapped against their values in `main`. `compare.mjs` skips rows with nonzero `Flags` and reports durations, not frame gaps.
- `--list` prints `RequestedLayerState{<name> parentId=...}`: the layer is `<name>`, exact, quoted for both shells. Only a period line back means the name is wrong. Each dump holds 127 frames (desired, actual, ready; about 1 s at 120 Hz), so poll faster than it wraps:
```
adb shell dumpsys SurfaceFlinger --latency-clear
for i in $(seq 120); do adb shell "dumpsys SurfaceFlinger --latency '$LAYER'"; sleep 0.5; done > lat.txt
awk 'NF==3 && $2>0 && $2<9e18 && $2>p {if(p) printf "%.3f\n",($2-p)/1e6; p=$2}' lat.txt > frames.txt
node scripts/compare.mjs stats frames.txt
```
A gap from slow polling looks like a long frame: check that consecutive dumps overlap.
- Perfetto FrameTimeline (Android 12+, data source `android.surfaceflinger.frametimeline`, via a config: `cat cfg.pbtx | adb shell perfetto -c - --txt -o <path>`): `actual_frame_timeline_slice` rows of the `surfaceflinger` process give display presents. App-side timelines do not support SurfaceView.
- Android Performance Analyzer (GUI; device 12+; macOS Apple silicon, Windows, Linux) is Google's system profiler. Vulkan data needs `debuggable=true` on an optimised build. Android GPU Inspector still does frame profiling (passes, draws, shaders); app must be debuggable, and GLES goes through ANGLE, so it is not the native GLES driver.
- Android Studio profiler: use a profileable release build (`<profileable android:shell="true"/>`, API 29+), not a debuggable one.
- Screenshot: `adb exec-out screencap -p > shot.png`; then `parity.mjs diff a.png b.png --ignore <status bar x,y,w,h>`.

### Android browser (USB debugging, Chrome on the phone)
```
adb forward tcp:9222 localabstract:chrome_devtools_remote
node scripts/probe.mjs --attach http://127.0.0.1:9222 --target <url text> --duration 60 --raw --out a1.json
```
- Dev server on the computer: `chrome://inspect#devices` > Port forwarding (device port to `localhost:<port>`). The same page opens DevTools on the phone's tab.
- Attaching sets no launch flags, so vsync stays on: a gain under the refresh budget does not show; compare CPU/GPU time and missed frames. (A user can set flags by hand on an unrooted phone through `chrome://flags` "Enable command line on non-rooted devices" plus `/data/local/tmp/chrome-command-line`; say so if a run used it.)
- Turn screencast off while timing; it lowers the frame rate.

### iOS native (Mac with Xcode; a device for any number that matters)
- Instruments: **Game Performance Overview** (long sessions), **Game Performance** (hitches: system load, thread states, thermal state; add the "Performance Limiters" GPU counters in Recording Options), **Metal System Trace**, **Game Memory**.
- CLI: `xcrun xctrace record --template "Game Memory" --device-name "<name>" --attach <process> --time-limit 30s --output run.trace`; `xcrun xctrace export --input run.trace --toc`, then `--xpath '<table>'` to XML. Check flags in `man xctrace`.
- Metal HUD: `MTL_HUD_ENABLED=1` (scheme environment or Diagnostics "Show Graphics Overview"; on device Settings > Developer > Graphics HUD; Info.plist `MetalHudEnabled`). Shows FPS, GPU time, frame interval chart, memory, resolution, direct or composited, thermal state.
- Frames to a file: add `MTL_HUD_LOG_ENABLED=1`, save the Xcode console or Console text to `console.log`. Lines read `metal-HUD: <first frame>,<gfx mem>,<process mem>,<interval>,<gpu>,<interval>,<gpu>,...`. The doc states no unit: check against the on-screen value.
```
grep 'metal-HUD:' console.log | sed 's/.*metal-HUD: *//' | awk -F, '{for(i=4;i<=NF;i+=2) print $i}' > frames.txt
```
- Also: `MTL_HUD_LOG_SHADER_ENABLED=1` (compiles), `MTL_HUD_INSIGHTS_ENABLED=1` (encoder misuse).
- Screenshot: Xcode 27 Device Hub > Screenshot (full device resolution, to Desktop). Simulator: `xcrun simctl io booted screenshot shot.png`. The Simulator renders on the Mac GPU: never quote its performance or memory.

### iOS browser (Mac + cable + Safari; or nothing but the phone)
- iPhone: Settings > Apps > Safari > Advanced > Web Inspector. Mac Safari: Develop menu > the device > the page; Timelines tab. Home Screen web apps are inspectable too.
- No CDP, so `probe.mjs --attach` cannot reach it. Load `scripts/inject/hooks.js` before the game scripts in a test build, call `__gameperf.download()` after the run, then `compare.mjs stats <file>`.
- WebGL 2 since Safari 15, WebGPU since Safari 26. Browser apps on iOS use WebKit; alternative engines need an Apple entitlement (EU, iOS 17.4+; Japan, iOS 26.2+). Do not treat another installed browser as a second engine without checking.

### Emulation on a desktop (nothing needed)
`probe.mjs --url <url> --mobile 390x844@3 --cpu-throttle 4` (also `--network`). Good for layout, pixel count, touch paths, draw and upload counts, relative CPU hot spots. Says nothing about the mobile GPU or driver, tile behaviour, shader speed or precision, memory kills, heat or real CPU speed. Label every number a proxy.

## Heat and power
The first minute runs at peak clocks on a cool device. A sustainable rate is what holds after 10 to 20 minutes of real play.
1. Test on battery over wireless debugging (charging changes power-management limits), usual brightness, room temperature noted, cool start.
2. Record frame times and thermal level per minute for 10 to 20 minutes. Compare minute 1 with the last 5 minutes (median and P99).

| Platform | Soak recording |
|---|---|
| Android native | each minute: `dumpsys thermalservice` (`Thermal Status: N`), `SurfaceFlinger --timestats -dump`, then `--timestats -clear -enable`; append to `soak.txt` |
| Android browser | repeated `probe.mjs --attach ... --no-reload --warmup 0 --duration 60 --raw --out soak-N.json` beside the same thermal line; `compare.mjs stats soak-*.json` |
| iOS native | Game Performance Overview, or HUD log; log `ProcessInfo.thermalState` changes |
| iOS browser | hooks.js capture; no thermal reading available to the page: note device warmth by hand |

- Android status: 0 NONE, 1 LIGHT, 2 MODERATE (no significant impact), 3 SEVERE, 4 CRITICAL, 5 EMERGENCY, 6 SHUTDOWN. In app: `PowerManager.getCurrentThermalStatus()`, `addThermalStatusListener`, `getThermalHeadroom(0..60 s)` (1.0 = SEVERE; NaN = unsupported; poll at most once per 10 s per the guide, though the API reference allows about 1/s). Some devices always report NONE.
- iOS: `thermalState` nominal / fair / serious / critical; read it once before registering for `thermalStateDidChangeNotification`. Shed load from serious.
- Test the app's reaction without heat: `adb shell cmd thermalservice override-status 3` (undo `reset`); an Xcode device condition for thermal state on a connected device. Both only report a state; neither throttles.
- Stable A/B on Android 11+: `adb shell cmd power set-fixed-performance-mode-enabled true` (undo `false`). Fixes clocks at a sustainable level, not core choice; heat can still build. It is not what players get: run the soak with it off.
- iOS accurate measurement: the sustained execution entitlement (`com.apple.developer.sustained-execution`, app category Games).
- Battery saver case: `adb shell dumpsys battery unplug`, `adb shell settings put global low_power 1`; undo `low_power 0` and `dumpsys battery reset`. iOS: Low Power Mode lowers CPU/GPU performance and caps ProMotion at 60 Hz (`isLowPowerModeEnabled`, `NSProcessInfoPowerStateDidChange`); test with it on.
- ADPF: thermal API to scale before throttling; Performance Hint API (Android 12+, `PerformanceHintManager`) reports target against actual work time to the CPU scheduler.

## Hitches
| Rank | Cause | Confirm by |
|---|---|---|
| 1 | Shader / pipeline compiled on first use | spike only on first sight of an effect or first run; HUD shader log / `com.apple.metal.hud` signposts; Perfetto slices on the render thread; browser: probe link counter |
| 2 | Asset read, decompression, GPU upload on the frame | spike at spawns and level edges; trace shows I/O or upload in the long frame; probe upload bytes |
| 3 | Garbage collection (managed runtimes, JS) | periodic spikes that scale with allocation; GC slices in the trace or CPU profile |
| 4 | Thermal step-down (often looks like new stutter or a lasting halving) | appears only after minutes; lines up with the status or `thermalState` change |
| 5 | Frame pacing: a target the panel cannot divide, or unpaced 30 on 60 | intervals alternate between multiples of the vsync period while CPU and GPU times are steady |
| 6 | Memory pressure | spikes before a kill; memory readings below climbing |

- Pacing: hold a rate that divides the refresh (60 Hz: 60/30/20; 90: 90/45/30; 120: 120/60/40/30...). 45 on 60 Hz alternates 16.7 and 33.3 ms. Android: Frame Pacing library (Swappy) sets a swap interval and presents by timestamp for GL and Vulkan; in Unity, "Optimized Frame Pacing".
- ProMotion: iPhone needs Info.plist `CADisableMinimumFrameDurationOnPhone` = true for above 60 Hz. Ask with `CADisplayLink.preferredFrameRateRange`, animate to `targetTimestamp`; the system may give less (Low Power Mode, heat).

## Steady cost
Phone GPUs bin geometry, then shade tile by tile in on-chip memory. Traffic to main memory (load, store, resolve, readback) costs time and heat.

| Rank | Cause | Confirm by |
|---|---|---|
| 1 | Too many pixels × shader work | render scale 50% as an ablation only: frame time follows pixels |
| 2 | Attachments loaded at pass start or stored at end with no need; one target bound more than once | frame capture: load / store actions per pass; Snapdragon Profiler "GMEM load"; missing clear / invalidate |
| 3 | Overdraw: blended layers, particles, full-screen passes | hide the layer; GPU overdraw counters |
| 4 | Defeated hidden-surface removal: `discard`, alpha test, alpha-to-coverage, depth writes in the fragment shader, blending early in the frame | disable or reorder that material; counters |
| 5 | Stored or blitted MSAA | capture shows a multisample store or a separate resolve blit |
| 6 | Expensive fragment maths, `highp` everywhere, dependent texture reads (UVs computed in the fragment shader) | replace the shader with a flat one; offline shader compiler or counters |
| 7 | Texture bandwidth: uncompressed, no mipmaps, trilinear, anisotropy | force tiny textures as an ablation; bandwidth counters |
| 8 | Vertex and tiling load: dense meshes, tiny or sliver triangles (aim for 10+ fragments per triangle) | halve geometry as an ablation |
| 9 | Readback or forced flush mid-frame (`glReadPixels`, `glFlush`, `glFinish`) | call trace; probe blocking queries |

Vendors differ. Overdraw order: front-to-back opaque helps Mali and Adreno; PowerVR and Apple remove hidden opaque pixels themselves, so sorting opaque by distance buys nothing there. Mali and PowerVR advise against a depth pre-pass. MSAA 4x: Arm calls it not expensive, Imagination calls it noticeably costly on most PowerVR; measure.

## Fixes
| Fix | Use when | Class | How to prove it |
|---|---|---|---|
| Clear or discard all attachments at pass start; invalidate depth/stencil at end, before unbinding (GLES, WebGL 2 `invalidateFramebuffer`; Vulkan `loadOp` / `storeOp`; Metal load / store actions) | cause 2 | lossless if nothing read the old contents | parity on device, in motion |
| One pass per render target per frame | target rebound | lossless | capture + parity |
| Resolve MSAA in-tile, same sample count (`EXT_multisampled_render_to_texture`; `pResolveAttachments`; Metal `multisampleResolve`); transient / memoryless samples | cause 5 | lossless | parity |
| Remove mid-frame readback and flush | cause 9 | lossless | call counts + parity |
| `preserveDrawingBuffer: false` (WebGL) | set true without need | lossless if nothing relies on it | parity, screenshot features |
| Vulkan pre-rotation (match `preTransform`, render rotated) | compositor rotates each frame | lossless | parity (check screen-space derivatives) |
| Order opaque, then alpha-tested, then blended | cause 4 | lossless unless coplanar surfaces; keep blended order | parity |
| Remove a depth pre-pass | Mali, PowerVR | lossless | parity + GPU time on each GPU family |
| Trim transparent area from blended quads; cull off-screen work | cause 3 | lossless | parity |
| Move UV maths to the vertex shader (linear cases only) | cause 6 | near-lossless (precision) | parity, side by side |
| `mediump` in fragment maths (keep positions 32-bit) | cause 6 | near-lossless | side by side on device: desktop GPUs ignore `mediump`, so desktop parity proves nothing |
| Add mipmaps (+33% memory) | cause 7 | near-lossless (changes minification) | side by side in motion |
| ASTC (ETC2 fallback) | cause 7, memory kills | near-lossless at best, else lossy | per-texture pictures; check normals and UI |
| Compile shaders and create pipelines at load; cache pipelines | hitch 1 | lossless | first-run spike gone on a fresh install |
| Stream and upload ahead, pool objects, no per-frame allocations | hitches 2, 3 | lossless | spike count over equal runs |
| Frame pacing; performance hint session | hitch 5 | lossless picture; a lower cap is lossy | interval histogram |
| Release unused assets and GPU objects | memory kills | lossless | memory reading + play-through |
| Lower render resolution, upscaler, dynamic resolution, 30 fps cap, smaller textures, fewer effects, lower MSAA / anisotropy / filtering, mesh LOD | sustained budget still missed | **lossy, user's decision** | measured sustained gain + screenshots |

### Memory
Over the limit, the system kills the app (looks like a crash); Safari reloads a tab whose content process is killed (user report on WebKit's tracker; no official figure). Textures and render targets are the usual lever.
- Android: `adb shell dumpsys meminfo <pkg>` (`TOTAL PSS`, `Gfx dev`, `EGL mtrack`, `GL mtrack`) `> mem.txt`; after a death, `adb shell dumpsys activity exit-info`. Android 17 adds a per-app limit by device RAM: exit reason `REASON_MEMORY_LIMITER` (37.2) or `REASON_OTHER` with `MemoryLimiter:AnonSwap` (37.0, 37.1); `adb shell am memory-limiter status`.
- iOS: Game Memory template; `os_proc_available_memory`; jetsam event report (`per-process-limit`; bytes = `rpages` × page size). The increased-memory-limit entitlement raises the limit on supported devices.

## Traps
- Measuring only a flagship: use the slowest device the user supports, and name device, OS and GPU in the result.
- Peak numbers from a cool phone reported as sustained; or a warm B run compared with a cool A run. Alternate A/B and cool between.
- Charging during the run; battery saver or Low Power Mode left on.
- Game Mode: the device maker may downscale or cap a game silently. Check `adb shell device_config get game_overlay <pkg>` and set `adb shell cmd game mode standard <pkg>` (restart the game); note whether players will have it.
- Debuggable, development or Simulator builds; an attached profiler, GPU capture or validation layer changing timing. Confirm the headline number with the light method.
- First run after install (compiles, caches) mixed with later runs. Measure both, separately.
- Screen recording or screencasting while timing.
- Assuming 60 Hz: on 90 / 120 Hz the budget is 11.1 / 8.3 ms, and the panel may switch rate mid-run.
- Equal FPS at the vsync cap read as "no gain": compare CPU and GPU time.
- `gfxinfo` rows from a game's menus read as gameplay.
