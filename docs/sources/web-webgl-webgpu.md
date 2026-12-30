# Sources for skills/game-perf/references/web-webgl-webgpu.md (checked 2026-12-30)

## Blocking calls, compile
- Blocking entry points, compile-all-then-link order, parallel compile pattern, fence read-back, texStorage, mipmaps, VAOs, batching, device-pixel canvas size, alpha false, invalidateFramebuffer — https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
- `COMPLETION_STATUS_KHR` only adds a non-blocking query — https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile/
- Parallel compile availability (survey) — https://web3dsurvey.com/webgl2/extensions/KHR_parallel_shader_compile
- `clientWaitSync` timeout limit — https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/clientWaitSync
- ANGLE backends — https://chromium.googlesource.com/angle/angle/+/main/README.md
- D3D path calls D3DCompile — https://chromium.googlesource.com/angle/angle/+/main/src/libANGLE/renderer/d3d/HLSLCompiler.cpp
- Chrome shader disk cache — https://chromium.googlesource.com/chromium/src/+/900d25159ac083fda1702706cfc8da4c09087411/gpu/ipc/host/shader_disk_cache.cc
- Driver cache independent of Chrome's (Chromium graphics-dev thread) — https://groups.google.com/a/chromium.org/g/graphics-dev/c/a-dIhkhKwl0

## Textures
- Blink decodes synchronously for WebGL uploads — https://gist.github.com/addyosmani/ffa9706d8d354e5354a33ac9f17e9689
- Main-thread `createImageBitmap` may decode on that thread — https://developer.chrome.com/blog/createimagebitmap-in-chrome-50
- `createImageBitmap` options — https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap
- texStorage immutability — https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/texStorage2D
- generateMipmap fails on compressed formats — https://registry.khronos.org/OpenGL-Refpages/es3.0/html/glGenerateMipmap.xhtml
- Compressed texture extension names — https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/Compressed_texture_formats
- BPTC block size — https://developer.mozilla.org/en-US/docs/Web/API/EXT_texture_compression_bptc
- ETC2 should not be exposed when emulated — https://registry.khronos.org/webgl/extensions/WEBGL_compressed_texture_etc/
- Emulated ETC / ASTC exposed on Linux anyway — three.js examples/jsm/loaders/KTX2Loader.js (r188)
- WebGPU compression feature names — three.js examples/jsm/loaders/KTX2Loader.js (r188)

## Draw calls, fill, early depth
- `WEBGL_multi_draw` functions — https://registry.khronos.org/webgl/extensions/WEBGL_multi_draw/
- Multi-draw availability (survey) — https://web3dsurvey.com/webgl2/extensions/WEBGL_multi_draw
- invalidateFramebuffer — https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/invalidateFramebuffer
- renderbufferStorageMultisample — https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/renderbufferStorageMultisample
- discard and depth export defeat early depth; coverage export like discard — https://therealmjp.github.io/posts/to-earlyz-or-not-to-earlyz/
- Alpha-to-coverage and discard as modifiable coverage (Arm) — https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/immortalis-g925-the-fragment-prepass
- Order opaque, alpha-tested, blended on hidden-surface-removal GPUs — https://docs.imgtec.com/starter-guides/powervr-architecture/html/topics/rules/do-not-use-discard.html

## Timing, throttling
- rAF timestamp meaning, paused in background, high refresh — https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
- Long Animation Frames — https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Long_animation_frame_timing
- WebGL2 timer query usage — https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/
- Timer query availability (survey) — https://web3dsurvey.com/webgl2/extensions/EXT_disjoint_timer_query_webgl2
- WebGPU timestamp queries, 100 µs quantization — https://developer.chrome.com/blog/new-in-webgpu-121
- Hidden-page timer throttling — https://developer.chrome.com/blog/timer-throttling-in-chrome-88
- Occluded window treated as background; anti-throttling flags — https://github.com/GoogleChrome/chrome-launcher/blob/main/docs/chrome-flags-for-tools.md
- Energy Saver lowers refresh rate, rAF follows it, how to switch it for a test (no figure for the lowered rate is given there) — https://developer.chrome.com/blog/memory-and-energy-saver-mode
- Long animation frames: 50 ms threshold, script entries from 5 ms, invoker, source position, what is not attributed — https://developer.chrome.com/docs/web-platform/long-animation-frames
- iOS low-power mode caps rAF at 30 — https://bugs.webkit.org/show_bug.cgi?id=215745

## Context, software rendering, worker
- Context attributes — https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext
- preserveDrawingBuffer cost, antialias default, failIfMajorPerformanceCaveat — https://registry.khronos.org/webgl/specs/latest/1.0/
- desynchronized may tear — https://developer.chrome.com/blog/desynchronized
- preventDefault on context loss — three.js src/renderers/WebGLRenderer.js (`onContextLost`, r188)
- WEBGL_lose_context — https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_lose_context
- GPUDevice.lost — https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/lost
- Renderer info extension — https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info
- Software renderer strings — skills/game-perf/references/tools.md; WARP is D3D11 software rasterization — https://chromium.googlesource.com/chromium/src/+/main/ui/gl/gl_switches.cc
- SwiftShader fallback deprecation and opt-in flag — https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md
- OffscreenCanvas — https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas

## WebGPU
- Support by browser and platform — https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- requestAdapter, powerPreference, null — https://developer.mozilla.org/en-US/docs/Web/API/GPU/requestAdapter
- isFallbackAdapter — https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapterInfo/isFallbackAdapter
- createRenderPipelineAsync — https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipelineAsync
- Bind group grouping, explicit layouts — https://toji.dev/webgpu-best-practices/bind-groups
- writeBuffer, mappedAtCreation, staging rings — https://toji.dev/webgpu-best-practices/buffer-uploads.html
- Render bundle limits — https://developer.mozilla.org/en-US/docs/Web/API/GPURenderBundleEncoder
- Spec draft date — https://gpuweb.github.io/gpuweb/

## Chrome flags
- disable-frame-rate-limit implies disable-gpu-vsync — https://chromium.googlesource.com/chromium/src/+/main/components/viz/common/switches.cc
- disable-gpu-vsync, use-angle values — https://chromium.googlesource.com/chromium/src/+/main/ui/gl/gl_switches.cc
- ignore-gpu-blocklist — https://chromium.googlesource.com/chromium/src/+/main/gpu/config/gpu_switches.cc
- enable-gpu in headless, X or ANGLE Vulkan on Linux — https://chromium.googlesource.com/chromium/src.git/+/main/docs/gpu/using-gpu-hardware-in-headless-chrome.md
- Unified headless, old mode as chrome-headless-shell — https://developer.chrome.com/docs/chromium/headless
- `--headless=new`, chrome://gpu — https://developer.chrome.com/blog/supercharge-web-ai-testing
