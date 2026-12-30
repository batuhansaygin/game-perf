# Desktop wrappers: Electron, Tauri, NW.js

Checked against: Electron 45.8.3 (Chromium 156), Tauri 2.13.1 with wry 0.58.3, NW.js 0.123.0 (Chromium 160), WebKit main; 2026-12-30.

The engine page still applies (web-engines.md or the three.js pages). This page covers what the shell changes: which browser engine, which GPU, which flags, how to attach.

| Shell / OS | Engine | `probe.mjs --attach` | Numbers otherwise |
|---|---|---|---|
| Electron, all | bundled Chromium | yes | |
| NW.js, all | bundled Chromium | yes (SDK flavor) | |
| Tauri, Windows | WebView2 (updates itself: record its version) | yes | |
| Tauri, macOS | WKWebView (updates with the OS) | no, not CDP | `hooks.js` + Safari Web Inspector |
| Tauri, Linux | WebKitGTK (distro's version) | no, not CDP | `hooks.js` + WebKit inspector |

## Measure

First prove the GPU is in use (`env.mjs` describes its own Chrome, not the app): read the WebGL renderer string inside the app. `SwiftShader`, `llvmpipe`, `Basic Render` = software; timings of the game are meaningless until that is fixed (and that may be the whole bug).

### Electron

```
<app> --remote-debugging-port=9222
node scripts/probe.mjs --attach http://127.0.0.1:9222 --target <title> --duration 20 --raw
```

or in the main process, before `ready`, behind a debug switch: `app.commandLine.appendSwitch('remote-debugging-port', '9222')`.

- GPU state, after the `gpu-info-update` event: `app.getGPUFeatureStatus()` (`webgl`, `webgl2`, `gpu_compositing`, `rasterization`; anything `*_software`, `disabled_*`, `unavailable_*` is a finding), `app.getGPUInfo('complete')`, `app.isHardwareAccelerationEnabled()`.
- Uncapped runs: `appendSwitch('disable-frame-rate-limit')` (also disables GPU vsync). Measuring only.
- Cross-process: `contentTracing.startRecording({included_categories:['*']})`, `stopRecording()` → file for the Perfetto UI. `app.getAppMetrics()` for CPU per process.
- Chromium version: `process.versions.chrome`.
- `--inspect` debugs the main process (Node), not the renderer; a fuse (`nodeCliInspect`) can disable it in packaged builds.

### Tauri

Windows: set before launch, in the environment the app inherits:

```
set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222
```

WebView2 appends it to the app's own arguments. Close every running instance first; elevated apps ignore the variable. Never ship the flag.

macOS / Linux: no CDP. Load `scripts/inject/hooks.js` before the app's scripts (script tag behind a debug switch, or `WebviewWindowBuilder::initialization_script`), then `__gameperf.snapshot()` / `download()` and `compare.mjs stats`.

- Inspector: on by default in debug builds; release builds need the Cargo feature `devtools` on `tauri` (private API on macOS: not for App Store builds). `tauri build --debug` is the alternative.
- macOS: Safari > Develop menu > the app's web view.
- Linux: right-click > Inspect Element, or remote: start with `WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:5000` (developer extras enabled) and open `http://127.0.0.1:5000`; `inspector://` from a WebKitGTK browser with `WEBKIT_INSPECTOR_SERVER`.

### NW.js

Use the SDK flavor (DevTools is only there; `process.versions['nw-flavor']`). `nw <app> --remote-debugging-port=9222`, or put flags in `package.json` `"chromium-args"`. `NW_PRE_ARGS` is prepended to them. `process.versions.chromium`.

## Hitches

Check the engine page's list first. Added by the shell:

1. **Synchronous IPC** (`ipcRenderer.sendSync`) in the frame loop. Confirm by long tasks naming the calling script.
2. **Large IPC payloads** (saves, assets) serialized per call. Tauri commands return JSON unless they return `tauri::ipc::Response` (raw bytes). Confirm by long task at load/save, size of payload.
3. **Blocked main process** (sync file I/O, heavy work) delaying input, IPC and window events. Confirm by `contentTracing` showing the browser process main thread busy.
4. **Cold shader cache** after install or driver update. Confirm by `--cold` probe (Chromium) and `programsLinked` inside stalls.
5. **GPU process crash and restart.** Confirm by the `child-process-gone` event (`type: 'GPU'`) and a lost WebGL context. Repeated crashes make Chromium block 3D APIs for the domain until restart.
6. **Overlays** (below). Confirm by repeating with each one off.
7. **Window hidden or occluded** then resumed: timers and rAF throttled. Confirm by `visibilitychange` marks around the stall.

## Steady cost

1. **Software rendering.** Causes: `app.disableHardwareAcceleration()` left in the main process (often added for a driver or overlay bug), `--disable-gpu`, a blocklisted driver, a VM, Linux without working GL. Confirm by renderer string and `getGPUFeatureStatus()`. Current Chromium is removing the automatic SwiftShader fallback for WebGL: context creation may fail instead.
2. **Wrong GPU on a two-GPU laptop.** Confirm by renderer string.
3. **Offscreen rendering** (`webPreferences.offscreen`): without `useSharedTexture` every frame is copied GPU → CPU (`paint` event); max 240 fps, set by `setFrameRate`. Confirm by trace or by comparing with a normal window.
4. **Linux WebKitGTK slow path**: DMA-BUF renderer or compositing disabled by a workaround variable, or software GL. Confirm by the variables in the launch script and by frame time with the variable removed. The renderer string is not proof here: WebKitGTK can report "Apple GPU" on Linux, and WebGL2 contexts succeed on software rasterizers.
5. **Window size and pixel ratio** differ from the browser build: fill cost. Confirm by canvas backing size.
6. **Dev run versus packaged run** (dev server, unminified code, source maps, DevTools open, different switches). Confirm by measuring the packaged app (`app.isPackaged`); state which one.

## Fixes

Classes: **lossless**, **near-lossless** (needs side-by-side proof and consent), **lossy** (only on request). "Proof" includes `parity.mjs check` on the same machine.

| Fix | Wrapper | Use when | Class | How to prove |
|---|---|---|---|---|
| Remove `app.disableHardwareAcceleration()`; make it a user setting for the machines that need it | Electron | software rendering | near-lossless: software and GPU pixels differ; show both | `getGPUFeatureStatus`, renderer string, frame times; test the machine the line was added for |
| `appendSwitch('force_high_performance_gpu')` before `ready` | Electron | integrated GPU picked | lossless; more power draw | renderer string before/after |
| `powerPreference: 'high-performance'` on the WebGL context / WebGPU adapter | all | same | lossless; a hint only | renderer string |
| Windows Settings > System > Display > Graphics > the app > High performance | Windows | user-side check, any wrapper | lossless (user's choice) | renderer string |
| `appendSwitch('ignore-gpu-blocklist')` (NW.js: `chromium-args`) | Electron, NW.js | blocklisted GPU | near-lossless: the driver was blocked for a reason | crashes, artefacts, on that driver only |
| `webPreferences.backgroundThrottling: false` / `setBackgroundThrottling(false)` | Electron | game must run hidden | lossless; battery; `visibilityState` stays `visible` | pause logic still works |
| `--disable-renderer-backgrounding` | Electron | renderer priority drops when hidden | lossless; all renderers | frame log while hidden |
| `--disable-raf-throttling` | NW.js | rAF must run minimised | lossless; battery | frame log |
| Window `backgroundThrottling` = `disabled` / `throttle` | Tauri | suspended when hidden | lossless; macOS 14+ / iOS 17+ only | log ticks while hidden |
| `sendSync` → `invoke`; batch; work in a worker or utility process | Electron | IPC stalls | lossless | long tasks gone; game logic tests |
| Return `tauri::ipc::Response` for binary data | Tauri | load stalls | lossless | same bytes; load time |
| `useSharedTexture: true` | Electron offscreen | copy cost | lossless after proof (experimental, needs a native module) | captures |
| `v8CacheOptions: 'bypassHeatCheckAndEagerCompile'` | Electron | script compile at start | lossless | second-start time |
| Upgrade Electron / NW.js major | | engine fix needed | near-lossless until proven | full parity set and timings |
| `additionalBrowserArgs` (replaces wry's defaults: keep its `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection` if wanted); browser flags are unsupported for production | Tauri Windows | diagnosis | near-lossless until parity proves lossless | A/B |
| Linux graphics workarounds, least destructive first: `nvidia_drm.modeset=1` → `__NV_DISABLE_EXPLICIT_SYNC=1` → `WEBKIT_DISABLE_DMABUF_RENDERER=1` → `WEBKIT_DISABLE_COMPOSITING_MODE=1` | Tauri Linux | blank window or crash | near-lossless (different render path): stability fixes, not speed; the last two cost performance. Never set for all users without need | parity and frame times, with and without |
| Lower window resolution, disabling effects | all | | lossy | |

## Traps

- **Overlays draw inside or over the game.** The Steam overlay hooks any game launched from Steam (not software-rasterized ones). For baselines: disable it per game (Properties > General), or launch outside Steam; also close other FPS/recording overlays and record what stayed on. Then measure once as the player runs it, overlay on.
- **Window mode and display.** Compare in the same mode (fullscreen, borderless, windowed, size, monitor). Record refresh rate, vsync and whether VRR is on: intervals do not snap to one period with VRR, and Chromium's `--disable-frame-rate-limit` notes VRR support as incomplete. On Windows 11 record "Optimizations for windowed games" (changes windowed/borderless presentation for DX10/11 games).
- **WebKit frame rate.** WKWebView/Safari update near 60 fps on 120 Hz displays by default, and 30 fps in low-power mode. A steady 60 there is a cap, not a slow game. Do not compare it with Chromium on the same screen without saying so.
- **WebGPU differs per engine.** WebKitGTK builds have it off; WKWebView enables it by default only from macOS 26 / iOS builds; WebView2 and Electron depend on their Chromium and driver. Test `navigator.gpu` and `requestAdapter()` in the app, never assume from the browser.
- **macOS dual GPU.** Electron's Info.plist sets `NSSupportsAutomaticGraphicsSwitching` = true, so on two-GPU Macs it may run on the integrated GPU. Without the key an OpenGL app gets the discrete GPU. Check the built app's plist, especially after custom packaging.
- **Occlusion.** macOS marks a fully covered Electron window `hidden`; keep it uncovered while measuring. Do not measure minimised windows.
- **Debug builds** of Tauri and SDK builds of NW.js are not the shipped binary: use them to find causes, confirm the gain on the release build (hooks.js on its own).
- **Cross-platform claims.** A Tauri game is three different browser engines. A gain or a parity verdict on one OS says nothing about the others; run each, compare screenshots only within one OS.
