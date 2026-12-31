# Tools reference

Five plain Node.js scripts (Node 22 or newer, no dependencies, nothing to install). Run them from the skill directory: `node scripts/<tool>.mjs ...`. Each prints a short human summary to stderr and JSON to stdout, or to `--out <file>`. `--help` lists every flag.

Exit codes, the same for all five: `0` done, `1` a check failed (a regression, a changed picture, a budget exceeded), `2` usage or environment error (bad flag, no browser found), `3` the measurement is not valid for what was asked (for example timings asked for on a software renderer).

Contents: [env.mjs](#envmjs) · [probe.mjs](#probemjs) · [waits.mjs](#waitsmjs) · [compare.mjs](#comparemjs) · [parity.mjs](#paritymjs) · [hooks.js on its own](#hooksjs-on-its-own)

## env.mjs

Answers one question before anything is timed: can milliseconds measured on this machine, right now, be trusted?

```
node scripts/env.mjs [--headed] [--chrome <path>] [--no-browser] [--out env.json]
```

It reports the operating system, CPU, core count and memory; the share of CPU that was busy over a one-second sample and the load per core; the busiest other processes; power source, low-power mode, thermal limit and thermal pressure level where the system exposes them (`power.thermalPressure`: on macOS the system's own level from nominal to sleeping, the only sign of heat on Apple silicon; `power.frequencyCapped`: on Linux, a processor held below its maximum frequency by heat, a power profile or a setting); the browser's product and version; the GPU vendor and renderer strings (from CDP `SystemInfo.getInfo` and from a WebGL2 context) and whether that renderer is a software one (SwiftShader, llvmpipe, WARP, "Basic Render"); WebGL2 and WebGPU availability; and a **reference workload**: a fixed built-in WebGL2 scene timed to completion (a one-pixel read-back forces the GPU to finish), giving `reference.fillMs` (fragment-heavy) and `reference.drawMs` (draw-call-heavy), in milliseconds per frame. With `--headed` it also measures the display refresh rate and device pixel ratio in a real window.

`verdict.timing` is one of:

| Value | Meaning |
|---|---|
| `ok` | Timings from separate runs may be compared. |
| `interleaved-only` | Busy or power-limited machine, or a renderer that could not be identified (also `--no-browser`). Trust only counts and interleaved A/B (both states alternating inside one page). |
| `counts-only` | Software renderer or a loaded machine. Milliseconds mean nothing here; use counts. |

`verdict.reasons` says why. The verdict describes the measuring conditions. It is never an explanation of the user's complaint: a user who reports low frame rates on their own machine is describing something real.

## probe.mjs

Runs a scenario in a real browser through the Chrome DevTools Protocol and records what happened in every frame.

```
node scripts/probe.mjs --url <url> [flags]            one phase
node scripts/probe.mjs --scenario <file> [flags]      several steps (JSON or .mjs)
node scripts/probe.mjs --attach <endpoint> [flags]    a browser that is already running
```

`--attach http://127.0.0.1:9222` reaches anything that speaks CDP: Chrome or Edge started with `--remote-debugging-port`, an Electron app started the same way, WebView2, or Chrome on an Android phone after `adb forward tcp:9222 localabstract:chrome_devtools_remote`. `--target <text>` picks the page whose URL or title contains the text. The page is reloaded so the hooks are in place from the first script; `--no-reload` keeps the running page and records from now on.

**An attached browser is left as it was found.**

- With `--url` and no `--target`, the address opens in a new tab that is closed at the end: no tab that was open is navigated. With `--target`, that tab is the one navigated.
- On every way out (done, error, Ctrl+C) a page held by `__gameperf.pause()` or `holdAt()` runs again, a feature switched off by `--ab-off` or `--ablate` is switched on, and the probe's scripts are removed. The hooks already in the document stay until the page is reloaded.
- `--virtual-clock`, `--cold`, `--salt-seed`, `--init`, `--init-file` and `--freeze` (also `init` and `freeze` of a scenario) change the page until it is reloaded: they are refused unless `--attach-may-reload` is given, and then the tab is reloaded at the end (`attach.reloaded: true`).
- Flags that set up a browser cannot be applied to a running one and are refused (exit 2): `--headed`, `--size`, `--dpr`, `--fullscreen`, `--gpu`, `--uncapped`, `--chrome`, `--flag`, `--profile`, `--keep-automation-flag`. `--cpu-throttle`, `--mobile` and `--network` are emulation and end with the connection.
- The refresh rate of its display is not measured (that would take another tab): `capped` is `null` and timings are `interleaved-only` unless `--refresh-hz <n>` is given.
- With `--no-reload` on a page that already has the hooks, the earlier `--gl` and `--stacks` settings stay (warned). Extension objects the page fetched before the hooks are not counted.

### Browser

| Flag | Effect |
|---|---|
| `--headed` | A real window on the real display. Use it whenever the user's own experience is the question: a headless frame rate is not what a player sees. Default is headless with the real GPU. |
| `--attach-may-reload`, `--refresh-hz <n>` | For `--attach`, see above. `--refresh-hz` also replaces the measured refresh rate of a launched browser. |
| `--size <WxH>`, `--dpr <n>`, `--fullscreen` | Viewport in CSS pixels and device pixel ratio. Match the user's window. |
| `--gpu <auto\|metal\|d3d11\|vulkan\|gl\|swiftshader>` | Graphics backend. `auto` picks the platform's real one. The run records the renderer string and fails with exit 3 if timings were asked for and it is a software renderer, unless `--allow-software`. |
| `--uncapped` | No vsync, no frame-rate limit. Needed to see a GPU-side gain when both states already hit the display's refresh rate. |
| `--chrome <path>`, `--flag <chrome flag>`, `--profile <dir>` | Browser binary, extra flags, profile. The default profile is a fresh temporary one, deleted afterwards. |
| `--cpu-throttle <n>`, `--mobile <WxH@dpr>`, `--network <down,up,latency>` | Emulate a slower CPU, a phone screen, a slower line (kbit/s, kbit/s, ms). Emulation is a proxy and is labelled as such in the output. |
| `--keep-automation-flag` | By default the probe hides `navigator.webdriver`, so the game behaves as it does for a player (some games pick another quality tier for automated browsers). This flag leaves it visible. |
| `--no-reference` | Skip the reference workload that brackets the run. |
| `--out <file>`, `--out-dir <dir>` | Where the JSON and the pictures go. Default directory: `./game-perf-out/<timestamp>/`. |

### Before the page starts

| Flag | Effect |
|---|---|
| `--init <js>`, `--init-file <path>` | Repeatable. A script that runs on every new document before the page's own scripts, after the hooks: pin settings in `localStorage`, set flags the app reads at boot. Scripts run in the order of the command line, after those of the scenario file. With `--no-reload` they run once, now. |
| `--mock <url substring>=<file>` | Repeatable. Every request whose URL holds the substring is answered with the file's bytes, status 200 and a content type by extension (`json`, `js`, `txt`, `png`, `bin`; anything else is sent as bytes); all other requests continue untouched. For remote configuration or weather a game fetches at boot. The split is at the last `=`. Requests made by workers and service workers are not intercepted. `env.mocks` counts the hits, and a mock that matched nothing is warned about. |

### One phase

| Flag | Effect |
|---|---|
| `--ready <js>` | Expression polled in the page until truthy: "the thing to measure is on screen". Default: page loaded and a canvas has drawn. |
| `--ready-timeout <s>` | Default 120. |
| `--before <js>` | Run once after ready (start the level, pick the camera). May be async. |
| `--warmup <s>`, `--duration <s>` | Seconds discarded, then seconds recorded. Defaults 2 and 10. |
| `--end-wait <s>` | At the end of a recorded phase, wait this long for the next frame, so that a freeze still running is counted. Default 10. |
| `--name <text>` | Phase name in the output. |

**Where a phase begins and ends.** Both happen at a frame, so no interval is split. The interval that was running when a phase was asked to start belongs to what came before: it is left out of the figures and reported as `frames.cutAtStart`. At the end the probe waits for one more frame, so a freeze that is still on belongs to the phase. A page whose main thread is blocked answers nothing until it is free, so such a freeze is measured whole, however long (the run gives up after two minutes more). If the page answers but a frame it has asked for has not come within `--end-wait`, `frames.openAtEnd = { ms }` counts as a stall of at least that length. A page that has asked for no frame is idle, not stalled.

### What is collected

| Flag | Effect |
|---|---|
| `--gl <light\|full\|off>` | WebGL counters. `light` (default): draw calls, triangles, instances, programs compiled and linked, blocking queries, texture and buffer uploads, MSAA allocations. `full` adds uniform uploads, texture and framebuffer binds (more overhead: use for count runs, not timing runs). WebGPU calls are not counted: a WebGPU page shows its context under `gl.contexts.other[]` with `type: "webgpu"`, a warning that says so and zeros in `gl.perFrame`; frames, stalls, long tasks and heap are recorded as usual. |
| `--three` | three.js census without touching the app (uses three's own devtools hook): objects, meshes, materials, programs, lights and shadow maps, largest geometries and textures, never-culled meshes, meshes that share geometry and material and are not instanced. Taken after the last step, into the top-level `three`. It sees the scenes and renderers made after the hooks (not with `--no-reload`, not in a worker), and only what hangs under a `Scene`. |
| `--cpu-profile` | CDP sampling profile of each recorded phase: `phases[].profile` lists the top functions by self time and by total time and the same time charged to the application function that asked for it (`byCaller`), and `<phase>.cpuprofile` (next to `--out`, else in `--out-dir`) opens in the developer tools. It covers the page's main thread only: workers and the audio thread are not in it. Seen in testing: a long loop in a rarely called function, compiled while it was running, had most of its time filed under "(program)" (`programMs`) instead of its own name; a large `programMs` next to high `frames.scriptMs` is the sign. |
| `--profile-interval <us>` | Sampling interval of `--cpu-profile`. Default 200 microseconds. |
| `--cpu-app <regex>` | Which script URLs count as application code in `byCaller`. Default: everything except dependency folders, the common engine and bundler file names, browser extensions and the probe's own hooks. Give it when the game's own code is bundled into a file that looks like a library, or a library sits among the game's sources. |
| `--stacks` | Records where GL work comes from: the JavaScript stack of texture uploads and allocations, texture copies, buffer uploads of 64 KB or more, `generateMipmap`, `linkProgram`, blocking queries and context creation, in `phases[].stacks`; program links in `events.programs[]` carry their stack too. WebGL only: WebGPU work is not recorded. |
| `--trace <file>` | Full Chrome trace of the steps (not of the comparisons that follow them), for `waits.mjs`, `chrome://tracing`, Perfetto or the performance panel. Large, and tracing slows the page: a few seconds of the steady scene are enough. |
| `--meter` | Times one fixed loop of plain arithmetic every fourth frame, in a frame callback of its own (about 0.07 ms a frame, never inside the page's `scriptMs`). `frames.meterUs` says how long the loop took over the phase and `spread` (p95 ÷ p05) how far the speed of the main thread itself moved: other work on the machine, a core of another kind, a clock that came down. Above 1.25 the phase carries a warning, and its main-thread milliseconds are not to be compared with another phase or run, whatever the frame rate says; counts stay good. The limit is a starting value, not yet measured across machines. A spread needs about 10 s of frames. |
| `--raw` | Keep every frame interval in the output (needed by `compare.mjs ab`). |

`--cpu-profile`, `--stacks`, `--gl full` and `--trace` cost time on the page, and `--virtual-clock` replaces its clock. A run with any of them is for counts and attribution, never a timing baseline: `validity.timing` becomes `counts-only`, `validity.warnings` says why, and `compare.mjs ab` gives no timing verdict for it.

A **blocking query** is a call that waits for the GPU. The forms that only ask are not counted: `COMPLETION_STATUS_KHR`, `clientWaitSync` with no time-out, `SYNC_STATUS`, `QUERY_RESULT_AVAILABLE`, and `readPixels` into a `PIXEL_PACK_BUFFER`. `copyTexImage2D` and `copyTexSubImage*` copy on the GPU: they are not upload bytes (`--stacks` lists them as `textureCopy`). Allocated storage is sized by internal format, block compressed ones included; a format the table does not know is counted as 4 bytes a pixel and named once in the warnings.

In the profile, `totalMs` is everything sampled and splits into `idleMs`, `programMs` (the browser's own native work), `gcMs` and the functions. `topSelf` ranks time inside a function itself; `topTotal` also counts what it calls, each function once per sample, so recursion is not counted twice. Functions are told apart by name, URL, line and column (minified code puts many on one line). `pct` is the share of the time the thread was not idle, `msPerFrame` is the figure divided by `profile.frames`, the frames drawn while the profile ran (those of the phase and the two or so before it, because the sampler is started and stopped outside the phase so that doing so is no stall). `byCaller` charges every sample that was not idle to the nearest application function at or above it on the stack, so a library's time appears under the game code that called it; `libraryMs` is the part of an entry's time that lies below it in library code, and time with no application function above it (the engine's own loop, the browser's work, garbage collection) keeps a line of its own. Read it beside `topSelf`: a self-time list charges inlined code to its innermost function. Frames named `game-perf-hooks.js` are the probe's own cost. Source maps are not applied, and V8 may inline a small function into its caller, whose name then carries its time.

A call site's `bytes` are what the counters of `gl.totals` added during its calls, and `ms` is the time inside the call itself: `linkProgram` returns before the link is done, so its cost shows at the first blocking query or draw. Per kind the ten largest sites are listed (by bytes, then time, then calls); at most 300 distinct stacks are kept per kind, and `stacks.capped` names the kinds that hit that. What happened before the first recorded phase is in `loadStacks`.

### Cold start

| Flag | Effect |
|---|---|
| `--cold` | First-visit conditions. A fresh profile is not enough: the operating system and the driver keep compiled shaders between runs. `--cold` also salts every shader (a never-taken branch on a per-run constant in `main()`), so no compiled shader is found in any cache. `env.cold { sources, salted }` counts what was salted. WebGL only: WebGPU shaders and shaders made in workers are not salted. It does not empty the HTTP cache of an attached browser or a `--profile`. |
| `--salt-seed <n>` | For tests: the salt to use (1 to 8388607) instead of a new one in every run. |
| `--virtual-clock <fps>` | Feeds the page a fixed-step clock (`performance.now`, `Date.now`, the rAF timestamp), so time-driven animation is the same in every run. Time moves one step per frame, and a microsecond per call so that a loop waiting for it still ends; `Date.now` starts at 1 January 2025; `new Date()`, timers, CSS and audio keep real time. To capture one moment use `--freeze "__gameperf.holdAt(600)"`: the page draws up to its frame 600, counted from page start, and stops there. An app that starts its animation when loading ends can still differ, because loading takes a varying number of frames. For captures, not for timing. |

A run with `--cold` can push the unsalted shaders out of the system's cache: on macOS the next plain run compiled them again, once. Discard the first warm run after a cold one.

### Pictures

| Flag | Effect |
|---|---|
| `--shot <name>` | PNG of the page at the end of the phase (what the player sees, HUD included). |
| `--shot-canvas` | Canvas pixels only, read in a frame that drew on that canvas. If none does within 3 frames (a frozen or on-demand page, or a canvas whose context was made before the hooks), the canvas area of the page is taken instead, with `via: "page"` in `shots[]` and a warning. |
| `--freeze <js>` | Run before the shot to stop time in the app (pause the simulation, fix the clock, stop particles). The better the freeze, the smaller the same-build noise. |
| `--settle <frames>` | Frames to wait after the freeze. Default 3. |

### Comparing inside one page

| Flag | Effect |
|---|---|
| `--ab-off <js>`, `--ab-on <js>` | Interleaved A/B: the two snippets switch a feature off and on; the probe alternates slices in the order off, on, on, off and reports the median frame time and counts of each state per round. Survives a busy machine because both states share the same disturbance. Runs after the steps; `--duration 0` leaves the recorded phase out. The page is left switched on. |
| `--rounds <n>`, `--slice-frames <n>` | Defaults 6 and 120 (after 20 settle frames per slice). A verdict needs at least 6 rounds. |
| `--ablate <name>=<hideJs>::<showJs>` | Repeatable. Cost attribution: each named part is hidden and shown in interleaved slices; the output gives its cost in milliseconds and in draw calls and triangles (shown minus hidden). The part is left shown. |

If both states take the same whole number of display refreshes per frame, the probe says so (`capped: true`) and asks for `--uncapped` (`capped: null` when the refresh rate is not known, under `--attach`). A comparison needs a page that draws continuously: when no frame comes for 10 s it is dropped with a warning. A warning also says when programs were linked inside the slices, which means that the switch itself rebuilds shaders.

### Scenario file

```js
export default {
  url: 'http://localhost:4173/',
  ready: 'window.game?.state === "menu"',
  init: 'localStorage.setItem("quality", "high")',
  size: { width: 1728, height: 1000, dpr: 2 },
  steps: [
    { name: 'menu', recordS: 5 },
    { name: 'into-level', run: 'game.start(3)', waitFor: 'game.state === "playing"', recordS: 30 },
    { name: 'still', freeze: 'game.pauseAt(12.5)', shot: 'level3-gate' },
  ],
}
```

`init` at the top level (a script or a list of scripts) does what `--init` does.

A step may have `run`, `waitFor` (+ `waitTimeoutS`), `warmupS`, `recordS` or `untilMark`, `freeze`, `settleFrames`, `shot`, `shotCanvas`. The app may place its own marks with `window.__gameperf?.mark('level-loaded')`.

### Output

```
validity   { timing, warnings[] }                 same meaning as env.mjs, plus run-specific warnings
attach     { newTab, reloaded }                                                       with --attach
env        browser, flags, renderer, size (the inner size the page got), sizeAsked, dpr, headed,
           uncapped, init (number of --init scripts), mocks[] { match, file, hits }, load before and after,
           power and powerAfter { source, lowPowerMode, thermalPressure, ... } (a change between the two is a warning;
           `validity.timing` is judged by the worse of the two),
           cold { sources, salted }, virtualClockFps,
           reference { beforeMs, afterMs }         the reference workload bracketing the run
phases[]   name, durationMs
  frames   count, fps, mean, p50, p90, p95, p99, max, low1pct, low01pct, intervals[] with --raw,
           scriptMs { p50, p95, max }              time inside the page's own frame callbacks
           meterUs { count, p05, p50, p95, max, spread, loopsPerBlock, timerStepUs, iterations }   with --meter:
                                                   the fixed loop in microseconds; p05 to p95 over means of
                                                   blocks of loops (the page's clock moves in coarse steps),
                                                   max the longest single loop, spread null with too few blocks
           idle { count, totalMs }                 gaps in which the app asked for no frame
           idleShare                               idle time / phase time
           drawing { count, share, fps }           callbacks in which something was drawn or cleared
           cutAtStart { ms, causes[] }             the interval running when the phase began
           openAtEnd { ms }                        a requested frame that had not come at the end
  stalls   over50 / over100 / over250 { count, totalMs }, longestMs, frozenMs, smoothAfterMs,
           list[] { atMs, ms, open?, causes[] }    open: the frame had not come (openAtEnd)
  gl       perFrame { over: "all" | "drawing", drawCalls, triangles, instances, ... each { p50, max } },
           totals { programsLinked, linkedDuringDraw, shadersCompiled, blockingQueryMs,
                    textureUploadBytes, bufferUploadBytes, msaaSamples[] },
           contexts {
             webgl[] { type, width, height, attributes }
             canvas2d { count, pixels, bySize[] { width, height, count },   at the end of the phase
                        created { count, pixels, bySize[] } }               given a context in it
             other[]                                   WebGPU, bitmaprenderer
           }
  long     longest tasks and long animation frames with the scripts they name
  heap     start, end, peak, growthPerMin
  profile  { file, samplingIntervalUs, totalMs, idleMs, programMs, gcMs, frames,      with --cpu-profile
             topSelf[] { function, url, line, column, selfMs, pct, msPerFrame },      40 of them
             topTotal[] { function, url, line, column, totalMs, pct, msPerFrame },    40 of them
             byCaller[] { function, url, line, column, ms, pct, msPerFrame, libraryMs },  20 of them
             byScript[] { url, selfMs, pct, msPerFrame } }                            15 of them
  stacks   { sites[] { kind, fn, count, bytes, ms, perFrame, stack[] }, capped[] }    with --stacks
events     programs[] { atMs, phase, duringDraw, stack? }, marks[]
three      { revision, renderers[], scenes[] },                                       with --three
             renderers: type, drawingBuffer, pixelRatio, shadowMap, programs, geometries, textures, lastRender
             scenes (10 largest): objects, visibleObjects, meshes, visibleMeshes, instancedMeshes, skinnedMeshes,
             points, lines, sprites, lights[], materials { count, byType, transparent, doubleSideTransparent },
             geometries { count, triangles, largest[] }, textures { count, largest[] },
             neverCulled { count, list[] }, notInstanced[] { meshes, triangles, geometry, material }
loadStacks like phases[].stacks, for the loading before the first phase, with --stacks
trace      path of the trace file, with --trace
ab         rounds[] { offMs, onMs, off, on }, offMedian, onMedian, medianDiffMs (on minus off:
           negative = on is faster), diffPct, wins, losses, capped, sliceFrames, settleFrames, refreshMs;
           off / on of a round: { frames, drawCalls, triangles, scriptMs, programsLinked }
ablation   parts[] { name, costMs, drawCalls, triangles, capped, rounds[] }, sliceFrames, settleFrames
shots[]    { name, file, width, height, via: "page" | "canvas" }
errors[]   console errors and uncaught exceptions seen during the run
```

The JSON holds no absolute paths: files (`shots[].file`, `profile.file`, `trace`, `env.mocks[].file`) are named relative to the folder of `--out`, or to the current folder without it, and the home folder is written `~` everywhere.

A "frame" is a turn of the page's `requestAnimationFrame` callbacks. A page that renders only some of them (a fixed 30 updates on a 120 Hz display) has a `drawing.share` below 1: below 0.9 the summary prints the drawing frame rate and warns, and `gl.perFrame` is taken over the drawing frames (`over: "drawing"`). A page that does not ask for the next frame at once (a timer-paced loop) has a high `idleShare`: above 0.1 a warning says that frame intervals under-report stalls there.

All frame figures are in milliseconds; `fps` is 1000 / mean. `low1pct` is the frame rate of the slowest 1 % of frames, `low01pct` of the slowest 0.1 %.

`frames.scriptMs` close to the frame interval means the main thread is the limit: game logic, scene traversal, draw submission. A short `scriptMs` with long frames means the time goes elsewhere: the GPU, the browser's GPU process working through the frame's calls, or the compositor. A gap in which the app requested no frame (rendering on demand, a paused game) is counted in `frames.idle` and is not a stall.

A **stall** is a frame that lasted longer than both 50 ms and three times the phase median. `frozenMs` is the time the picture stood still beyond normal frames, summed over the stalls. `smoothAfterMs` is when the last stall over 250 ms ended. Each stall lists what happened inside it: programs linked (and whether a draw call triggered the link), time spent in blocking GL queries, bytes uploaded, long tasks with their script, a sudden heap drop (garbage collection suspected).

If the reference workload differs by more than 10 % between `beforeMs` and `afterMs`, something else used the GPU during the run; `validity.warnings` says so and the timings should be repeated.

## waits.mjs

Reads a Chrome trace (`probe.mjs --trace`) and answers two questions that a CPU profile cannot: inside its frame callbacks, did the page's main thread run or was it off the processor; and how much processor time did the browser's GPU process spend carrying out the page's commands.

```
node scripts/waits.mjs <trace.json> [--top 12] [--out <file>]
```

Every slice of a trace has a wall time and the time its thread really ran on a processor; the difference is time off the processor. The tool groups the animation-frame callbacks into frames (at the browser's own frame marks; in a trace without them, callbacks less than 2 ms apart count as one frame) and gives, per frame:

```
frames     count, callbacks, splitBy, fps (traced), withThreadTime,
           wallMs / threadMs / offCpuMs { median, mean, p95 }   the frame callbacks of one frame
           offCpuShare                                         of the callbacks' wall time
inside     byOffCpu[], byWall[]      slices of the main thread inside the callbacks
outside    byOffCpu[]                slices of the main thread outside them
           rows: name, category, wallMs, threadMs, offCpuMs, callsPerFrame, longestMs
gpu        task { wallMs, threadMs }             scheduler tasks of the GPU process's main thread, a frame
           commands { WebGL | WebGL2 | WebGPU }  the part of them that executes the page's commands
           threads { CrGpuMain, VizCompositorThread } each byThread[], byOffCpu[]
verdict[]  sentences
```

A slice holds the slices nested in it, so the rows of a table do not add up. The figures are averages over the whole trace: record the steady scene only, a few seconds of it.

How to read it:

- **Off the processor for less than a tenth of the callbacks' wall time**: the main thread computes. The frame's cost is script; profile it.
- **More, and a few named slices hold it** (a pixel read, a finish, a synchronous query, a context call): the thread waits there. That call is the finding (`symptoms.md`, step 1b: a page that is paced, not overloaded).
- **More, and spread over every slice in proportion**: the machine pushed the thread aside. Nothing in the page waits. Run the same scene with `probe.mjs --meter` and repeat on a calm machine before anything is concluded.
- **The GPU process's main-thread time** is processor time spent decoding and issuing the page's commands. It grows with the number of commands (draws, uniform calls, binds, uploads), not with the number of pixels, and it is not the time the graphics chip needs to draw them. A page whose callbacks are short and whose frames still come late, with this figure near the display's period, is limited by the number of commands: fewer draws and fewer state changes help, a lower resolution does not.

Tracing slows the page: read shares and names here, never the frame rate. Exit code 3 when the trace cannot answer (no frame callbacks, no GPU process); the message names the missing piece. A trace of more than about 500 MB does not fit in memory.

## compare.mjs

Frame-time statistics from any source, and verdicts that do not call noise an improvement.

```
node scripts/compare.mjs stats  <file...> [--phase <name>] [--column <name>] [--unit ms|s|us|ns]
node scripts/compare.mjs ab     --a <files...> --b <files...> [--phase <name>] [--min-effect 2] [--same <files...>]
node scripts/compare.mjs ab     --run <probe-run.json> [--min-effect 2] [--same <probe-run.json...>]
node scripts/compare.mjs budget --run <run.json> --budget <budget.json>
node scripts/compare.mjs budget --run <run.json> --write <budget.json> [--headroom 5]
```

Inputs: a probe run (`--raw` for `ab`); a `hooks.js` capture; a text file with one frame time per line; a CSV with a header (`--column`, for example an engine's per-frame profiler export); an Android `dumpsys gfxinfo <package> framestats` dump (`--format gfxinfo`). The last one covers only apps that draw with Android's own view toolkit: a game that renders to its own surface is not in it, and `mobile.md` shows how to get its frame times into a text file.

`stats` prints the same frame and stall figures as the probe; a `hooks.js` capture is computed from its timestamps, with idle gaps left out and stalls at their real times. A CSV row with more cells than the header is refused with its line number.

`ab` gives a timing verdict only when the difference is both significant (p ≤ 0.05) and large enough:

| Input | Test | Needed for `improved` / `regressed` |
|---|---|---|
| an interleaved probe run (`--run`) | exact two-sided sign test on the rounds' paired differences | p ≤ 0.05 (6 of 6 rounds, 8 of 8, 9 of 10) and a median difference of at least `minEffect` |
| separate runs (`--a`, `--b`) | exact two-sided permutation rank-sum test | p ≤ 0.05 and a median change of at least `minEffect`, with at least 4 + 4 runs |

`minEffect` is `--min-effect` percent (default 2), or the spread of `--same` where that is larger. `--same` takes measurements of one unchanged build: separate runs (their range as a share of their median), or with `--run` interleaved runs whose two states were the same (the largest difference of a round). Anything else is `within-noise`; with fewer than 4 + 4 runs a change above `minEffect` is `too-few-runs`. Each verdict carries `p`, `n`, `wins` (rounds the on state won; for separate runs, pairs of one A and one B run that B won) and `minEffect`.

`counts` compares draw calls, triangles, programs linked and upload bytes (`lower`, `higher`, `same` or `mixed`): counts hold on any machine, and they do not change the exit code. `ab` exits 1 when a timing metric regressed and 3 when the runs cannot carry a timing verdict: any run marked `counts-only`, or separate runs marked `interleaved-only`. The timing verdicts then read `not-valid`; the counts are still given.

`budget` checks a run against limits on any output field by dotted path and exits 1 on a breach; a phase or value named in the budget and missing from the run is a breach too. `--write` makes a budget from a baseline run, with headroom on counts. Budgets on counts hold on any machine, including CI on a software renderer; budgets on milliseconds do not.

## parity.mjs

Proves that the picture did not change, against the noise of the unchanged build.

```
node scripts/parity.mjs diff   <a.png> <b.png> [--mask <mask.png>] [--heat <out.png>] [--ignore x,y,w,h]
node scripts/parity.mjs check  --a <dir> --a2 <dir...> --b <dir> [--report <dir>]
node scripts/parity.mjs mutate <in.png> --out <out.png> [--kind patch|shift|dim]
```

Three figures describe a difference, because three kinds of change hide from one another:

| Figure | Catches | Definition |
|---|---|---|
| `diffPpm` | change spread over the picture | pixels whose summed absolute difference of R, G and B exceeds `--step` (default 24), per million |
| `window.max` | a small concentrated change, such as a missing part: nothing as a share of the frame | the largest number of differing pixels inside any `--window` square (default 6 × 6) |
| `tone.max` | a faint change over an area, such as a region 2 % darker: no single pixel passes the step | the largest shift of the mean colour of any `--block` square (default 16 × 16, placed at half-block steps), in 8-bit levels of one channel. The mean is signed, so noise around zero cancels. |

`diff` reports them together with `diffPixels`, `maxDelta`, `meanDelta` and the bounding box `bbox`.

`check` takes three sets of captures with matching file names: `--a` and `--a2` from the unchanged build (taken twice; more sets allowed), `--b` from the changed one. Per scene it builds a noise mask from the pixels that differ between the unchanged captures (at step 8, dilated 2 px), then compares A with B outside the mask.

A picture of one single colour is an error (`blank`, exit 3), in `check` and in `diff`: it is usually a capture that failed, and failed captures look identical. `--allow-blank` accepts it where the scene really is one colour. A scene that is in `--a2` or `--b` and not in `--a` fails the check (`unchecked`, exit 3).

| Verdict | Meaning |
|---|---|
| `identical` | no pixel differs at all |
| `within-noise` | outside the mask: at most `--ppm-slack` (5) ppm differ, no window holds more than `--window-max` (6), and no block's tone shift exceeds the same block's shift between the unchanged captures by more than `--tone-slack` (1.0). Each block is held against its own noise, so a lively corner does not loosen the limit elsewhere; `toneExcess { max, at, change, noise }` names the worst block. |
| `changed` | one of the three limits is exceeded outside the mask |
| `unproven` | nothing is exceeded, but the mask covers more than `--mask-max` (5) % of the picture: the scene is too lively to prove anything. Freeze it better and capture again. |

Exit 1 if any scene is `changed` or could not be read, otherwise 3 if any is `unproven` or `blank` or a scene is missing from `--a`, otherwise 0.

`mutate` makes a small known change: `patch` (a 6 × 6 square, 40 levels), `shift` (a 64 × 64 region moved one pixel), `dim` (the brightest 128 × 128 region made 2 % darker, which only the tone limit can catch). Run `check` with a mutated set as `--b` once per scene list: a check that cannot fail proves nothing. Exit 2 when the picture cannot carry the mutation, for example `dim` on a black frame.

PNG input: 8-bit greyscale, RGB, palette or RGBA, non-interlaced, any filter; 16-bit is read by its high byte. Screenshots from any engine work, not only from the probe.

## hooks.js on its own

`scripts/inject/hooks.js` is the in-page half of the probe and works without it. Load it before the game's own scripts (a script tag behind a debug switch) and it records frames and WebGL counters into `window.__gameperf`. It can also be pasted into the console of a running page: it then records from that moment, and only the contexts and frame requests made afterwards. A pasted script does not survive a reload.

| Call | Result |
|---|---|
| `__gameperf.mark(name)` | A named mark in the timeline. |
| `__gameperf.snapshot()` | The raw data of the current phase: frame timestamps (`frames`), `intervals` and `intervalStarts`, per-frame arrays (`cbMs`, `drawCalls`, `triangles`, `drew`), `totals`, `events`, long tasks and heap samples. No statistics and no list of stalls: those are computed outside the page. |
| `__gameperf.download(name?)` | Saves that data as a JSON file. |

This is how to capture a session on a machine you cannot drive: a player's weak laptop, a phone, a console browser. Send the file back and read it with `compare.mjs stats`, which computes frame and stall figures from the timestamps.
