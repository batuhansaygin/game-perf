# Sources for skills/game-perf/references/mobile.md (checked 2026-12-30)

AOSP paths are on `main`. Nothing was run on a device; no Xcode was available.

## Android frame timing
- `dumpsys gfxinfo <pkg> [framestats|reset]` arguments — https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/view/ThreadedRenderer.java
- `dumpsys` usage, gfxinfo, meminfo rows — https://developer.android.com/tools/dumpsys
- Last 120 frames, PROFILEDATA block, jank flags — https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/libs/hwui/JankTracker.cpp
- framestats column order and labels — https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/libs/hwui/FrameInfo.cpp
- Column enum order (label swap), duration and GPU time definitions — https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/libs/hwui/FrameInfo.h
- No render statistics for Vulkan, OpenGL, Unity, Unreal — https://developer.android.com/topic/performance/vitals/render
- SurfaceFlinger timestats for games, layer naming, FrameTimeline query, P99 reading — https://developer.android.com/games/optimize/framerate
- `--list` output form — https://android.googlesource.com/platform/frameworks/native/+/refs/heads/main/services/surfaceflinger/FrontEnd/RequestedLayerState.cpp
- `--latency`, `--latency-clear` — https://android.googlesource.com/platform/frameworks/native/+/refs/heads/main/services/surfaceflinger/SurfaceFlinger.cpp
- Latency row fields, 128-record ring — https://android.googlesource.com/platform/frameworks/native/+/refs/heads/main/services/surfaceflinger/FrameTracker.cpp
- FrameTimeline data source, Android 12+, no SurfaceView app timelines — https://perfetto.dev/docs/data-sources/frametimeline
- Perfetto on Android, simple mode, config over stdin — https://perfetto.dev/docs/learning-more/android
- Perfetto command line flags — https://perfetto.dev/docs/reference/perfetto-cli

## Android tools
- Android Performance Analyzer requirements — https://developer.android.com/android-performance-analyzer
- Debuggable rule for Vulkan data — https://developer.android.com/android-performance-analyzer/quickstart
- APA 1.0.0 stable — https://developer.android.com/android-performance-analyzer/release-notes
- AGI status, ANGLE for GLES — https://developer.android.com/agi/start
- AGI frame profiler contents — https://developer.android.com/agi/frame-trace/frame-profiler
- Profileable builds, debuggable cost — https://developer.android.com/studio/profile
- Wireless debugging, `screencap` — https://developer.android.com/tools/adb

## Chrome on Android, emulation
- `adb forward`, chrome://inspect, screencast cost — https://developer.chrome.com/docs/devtools/remote-debugging
- Port forwarding to a local server — https://developer.chrome.com/docs/devtools/remote-debugging/local-server
- Command line flags on unrooted devices — https://www.chromium.org/developers/how-tos/run-chromium-with-flags/
- Device mode is a first-order approximation — https://developer.chrome.com/docs/devtools/device-mode

## Android heat, power, pacing
- `thermalservice` dump, `override-status`, `reset` — https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/power/ThermalManagerService.java
- Thermal status levels, headroom, 10 s polling advice — https://developer.android.com/games/optimize/adpf/thermal
- PowerManager thermal API, about 1/s polling — https://developer.android.com/reference/android/os/PowerManager
- Fixed performance mode — https://developer.android.com/games/optimize/adpf/fixed-performance-mode
- Performance Hint API — https://developer.android.com/games/optimize/adpf/performance-hint-api
- Game Mode downscaling, `game_overlay`, `cmd game mode` — https://developer.android.com/games/optimize/adpf/gamemode/gamemode-interventions
- Game Mode FPS throttling — https://developer.android.com/games/optimize/adpf/gamemode/fps-throttling
- Battery saver commands — https://developer.android.com/about/versions/pie/power
- Charging changes power management — https://developer.android.com/topic/performance/power/power-details
- Thermal throttling lowers CPU and GPU clocks — https://developer.android.com/games/optimize/power
- Frame Pacing library, supported rates — https://developer.android.com/games/sdk/frame-pacing
- Vulkan pre-rotation — https://developer.android.com/games/optimize/vulkan-prerotation

## Android memory and textures
- LMK kills look like crashes — https://developer.android.com/topic/performance/vitals/lmk
- Android 17 memory limiter, exit reasons, `am memory-limiter` — https://developer.android.com/about/versions/17/behavior-changes-all
- `dumpsys activity exit-info` — https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/am/ActivityManagerService.java
- ETC2 / ASTC support, lossy compression, mipmap memory — https://developer.android.com/games/optimize/textures

## iOS
- Game Performance template, counter sets — https://developer.apple.com/documentation/xcode/analyzing-the-performance-of-your-metal-app
- Game Performance Overview template — https://developer.apple.com/videos/play/wwdc2026/388/
- Game Memory template, `xctrace record` usage — https://developer.apple.com/videos/play/wwdc2022/10106/
- `xctrace` command line — https://developer.apple.com/documentation/xcode/xcode-command-line-tool-reference
- `xctrace export --toc` / `--xpath` — https://developer.apple.com/forums/thread/700733
- Metal HUD switches, log line format — https://developer.apple.com/documentation/xcode/monitoring-your-metal-apps-graphics-performance
- Metal HUD metrics — https://developer.apple.com/documentation/xcode/understanding-metal-performance-hud-metrics
- Metal HUD insights — https://developer.apple.com/documentation/xcode/gaining-performance-insights-with-metal-performance-hud
- thermalState notification — https://developer.apple.com/documentation/foundation/processinfo/thermalstatedidchangenotification
- thermalState levels — https://developer.apple.com/documentation/foundation/processinfo/thermalstate-swift.enum
- Induced thermal state device condition — https://developer.apple.com/videos/play/wwdc2019/422/
- Low Power Mode — https://developer.apple.com/documentation/foundation/processinfo/islowpowermodeenabled
- 60 Hz cap under Low Power Mode — https://developer.apple.com/videos/play/wwdc2021/10147/
- ProMotion plist key, preferredFrameRateRange, targetTimestamp — https://developer.apple.com/documentation/quartzcore/optimizing-iphone-and-ipad-apps-to-support-promotion-displays
- Sustained execution entitlement, increased memory limit — https://developer.apple.com/documentation/metal/improving-your-games-graphics-performance-and-settings
- Device Hub screenshots — https://developer.apple.com/documentation/xcode/capturing-screenshots-and-videos-from-devices
- `simctl io booted screenshot` — https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/InteractingwiththeiOSSimulator/InteractingwiththeiOSSimulator.html
- Simulator GPU is the Mac's — https://developer.apple.com/documentation/metal/developing-metal-apps-that-run-in-simulator
- Per-process memory limit — https://developer.apple.com/documentation/xcode/reducing-your-app-s-memory-use
- Jetsam event reports — https://developer.apple.com/documentation/xcode/identifying-high-memory-use-with-jetsam-event-reports

## iOS browser
- Web Inspector from a Mac — https://developer.apple.com/documentation/safari-developer-tools/inspecting-ios
- Enabling Web Inspector — https://webkit.org/web-inspector/enabling-web-inspector/
- WebGL 2 since Safari 15 — https://webkit.org/blog/11989/new-webkit-features-in-safari-15/
- WebGPU since Safari 26 — https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
- Safari 27 release — https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes
- WebKit requirement, guideline 2.5.6 — https://developer.apple.com/app-store/review/guidelines/
- Alternative engines, EU — https://developer.apple.com/support/alternative-browser-engines/
- Alternative engines, Japan — https://developer.apple.com/support/alternative-browser-engines-jp/
- Tab killed for memory and reloaded (user report) — https://bugs.webkit.org/show_bug.cgi?id=304810

## Tile-based GPUs
- Load/store actions, memoryless, resolve — https://developer.apple.com/documentation/metal/setting-load-and-store-actions
- Apple draw order, no opaque sorting needed — https://developer.apple.com/videos/play/wwdc2020/10602/
- Apple TBDR guidance — https://developer.apple.com/documentation/metal/tailor-your-apps-for-apple-gpus-and-tile-based-deferred-rendering
- Arm: passes, clear/invalidate, MSAA, overdraw, mediump, discard, triangles, textures — https://documentation-service.arm.com/static/67a62b17091bfc3e0a947695?token=
- Adreno GMEM loads, clears, readback — https://docs.qualcomm.com/doc/80-78185-2/topic/gmem_loads.html
- Adreno LRZ, MSAA, precision, compression — https://docs.qualcomm.com/doc/80-78185-2/topic/mobile_best_practices.html
- PowerVR discard — https://docs.imgtec.com/starter-guides/powervr-architecture/html/topics/rules/do-not-use-discard.html
- PowerVR clear and invalidate — https://docs.imgtec.com/starter-guides/powervr-architecture/html/topics/rules/do-perform-clear.html
- PowerVR Z pre-pass — https://docs.imgtec.com/performance-guides/graphics-recommendations/html/topics/z-pre-pass-and-powervr.html
- PowerVR geometry sorting — https://docs.imgtec.com/performance-guides/graphics-recommendations/html/topics/sorting-geometry-effectively-on-powervr.html
- PowerVR dependent texture reads — https://docs.imgtec.com/performance-guides/graphics-recommendations/html/topics/texture-sampling.html
- PowerVR precision — https://docs.imgtec.com/performance-guides/graphics-recommendations/html/topics/demystifying-precision.html
- PowerVR MSAA cost — https://docs.imgtec.com/performance-guides/graphics-recommendations/html/topics/msaa-performance.html
- WebGL 2 `invalidateFramebuffer` — https://registry.khronos.org/webgl/specs/latest/2.0/
- `preserveDrawingBuffer` cost — https://registry.khronos.org/webgl/specs/latest/1.0/
