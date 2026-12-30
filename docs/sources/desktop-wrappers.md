# Sources: desktop-wrappers.md

Checked 2026-12-30.

## Electron 45.8.3
- Chromium version per Electron release — https://releases.electronjs.org/releases.json
- appendSwitch, remote-debugging-port — https://github.com/electron/electron/blob/v45.8.3/docs/api/command-line.md
- force_high_performance_gpu, disable-renderer-backgrounding, inspect switches — https://github.com/electron/electron/blob/v45.8.3/docs/api/command-line-switches.md
- disableHardwareAcceleration, getGPUFeatureStatus, getGPUInfo, child-process-gone, 3D API blocking, isPackaged — https://github.com/electron/electron/blob/v45.8.3/docs/api/app.md
- GPU feature status values — https://github.com/electron/electron/blob/v45.8.3/docs/api/structures/gpu-feature-status.md
- backgroundThrottling, offscreen options, v8CacheOptions — https://github.com/electron/electron/blob/v45.8.3/docs/api/structures/web-preferences.md
- Offscreen modes, GPU to CPU copy, 240 fps — https://github.com/electron/electron/blob/v45.8.3/docs/tutorial/offscreen-rendering.md
- contentTracing, Perfetto UI — https://github.com/electron/electron/blob/v45.8.3/docs/api/content-tracing.md
- Occlusion and page visibility — https://github.com/electron/electron/blob/v45.8.3/docs/api/browser-window.md
- sendSync blocks the renderer — https://github.com/electron/electron/blob/v45.8.3/docs/api/ipc-renderer.md
- nodeCliInspect fuse — https://github.com/electron/electron/blob/v45.8.3/docs/tutorial/fuses.md
- Info.plist sets NSSupportsAutomaticGraphicsSwitching — https://github.com/electron/electron/blob/v45.8.3/shell/browser/resources/mac/Info.plist

- powerPreference context attribute is a hint — https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext

## Chromium
- disable-frame-rate-limit implies disable-gpu-vsync; VRR note — https://github.com/chromium/chromium/blob/156.0.8078.159/components/viz/common/switches.cc
- ignore-gpu-blocklist switch — https://github.com/chromium/chromium/blob/156.0.8078.159/gpu/config/gpu_switches.cc
- Automatic SwiftShader WebGL fallback deprecated — https://github.com/chromium/chromium/blob/156.0.8078.159/docs/gpu/swiftshader.md

## Tauri 2 / wry
- Web view per OS and how it updates — https://v2.tauri.app/reference/webview-versions/
- Inspector in release builds, devtools feature, per-OS inspector — https://v2.tauri.app/develop/debug/
- Linux graphics variables and their cost; "Apple GPU" string; software WebGL2 — https://v2.tauri.app/develop/debug/linux-graphics/
- additionalBrowserArgs default flags, backgroundThrottling platforms, devtools option — https://docs.rs/tauri-utils/2.11.1/tauri_utils/config/struct.WindowConfig.html
- initialization_script — https://docs.rs/tauri/2.13.1/tauri/webview/struct.WebviewWindowBuilder.html
- ipc::Response for array buffers — https://v2.tauri.app/develop/calling-rust/

## WebView2
- Environment variable arguments are appended to the app's — https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/webview2-idl
- remote-debugging-port flag; no flags in production; elevated apps ignore the variable — https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/webview-features-flags

## WebKit
- WEBKIT_INSPECTOR_SERVER and WEBKIT_INSPECTOR_HTTP_SERVER — https://github.com/WebKit/WebKit/blob/main/Source/WebKit/glib/environment-variables.md.in
- Remote inspector needs developer extras; http client — https://github.com/WebKit/WebKit/blob/main/Source/WebKit/glib/remote-inspector.md.in
- WKWebView inspectable from Safari — https://webkit.org/blog/13966/enabling-the-inspection-of-web-content-in-apps/
- WebGPU build option off outside Apple platforms — https://github.com/WebKit/WebKit/blob/main/Source/cmake/WebKitFeatures.cmake
- WebGPU default on from macOS 26 and on iOS — https://github.com/WebKit/WebKit/blob/main/Source/WTF/wtf/PlatformEnable.h
- Near-60 fps preference — https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml
- 30 fps in low-power mode — https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/AnimationFrameRate.cpp

## NW.js 0.123.0
- Current version and its Chromium — https://nwjs.io/versions.json
- chromium-args, NW_PRE_ARGS — https://github.com/nwjs/nw.js/blob/nw-v0.123.0/docs/References/Manifest%20Format.md
- disable-raf-throttling — https://github.com/nwjs/nw.js/blob/nw-v0.123.0/docs/References/Command%20Line%20Options.md
- Remote debugging, DevTools only in SDK flavor — https://github.com/nwjs/nw.js/blob/nw-v0.123.0/docs/For%20Users/Debugging%20with%20DevTools.md
- process.versions fields — https://github.com/nwjs/nw.js/blob/nw-v0.123.0/docs/References/Changes%20to%20Node.md

## Overlays, OS
- Steam overlay hooks games launched from Steam; not in software-rasterized games — https://partner.steamgames.com/doc/features/overlay
- Per-game overlay setting — https://help.steampowered.com/en/faqs/view/3978-072C-18DF-FBF9
- Windows per-app GPU preference and windowed-game optimizations — https://support.microsoft.com/en-us/windows/hardware/display-graphics/optimizations-for-windowed-games-in-windows-11
- Apple graphics switching key — https://developer.apple.com/library/archive/qa/qa1734/_index.html
