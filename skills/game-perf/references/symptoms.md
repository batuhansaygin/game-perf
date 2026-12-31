# Symptoms: from what the user feels to what to measure

One section per kind of problem. Each gives the first measurements, a decision path, and the usual causes in the order they are usually found. A cause counts only when its "confirm by" check came out positive; until then it is a hypothesis. Field names are from the probe's output (`tools.md`); for a native engine take the same figures from its profiler (the engine's page says how).

Contents: [A Steady low frame rate](#a-steady-low-frame-rate) · [B Hitches](#b-hitches) · [C Load and first frames](#c-load-and-first-frames) · [D Worse over time](#d-worse-over-time) · [E Uneven pacing](#e-uneven-pacing) · [F Only on weak hardware](#f-only-on-weak-hardware)

A game often has several of these at once. Split them by phase and work on each separately, because their fixes differ.

## A Steady low frame rate

Every frame is slow. `frames.p50` is well above the display's refresh interval and `p95` is close to `p50`.

**0. In which power mode did the user see it?** Ask this before the first measurement. A laptop or a phone is two machines: plugged in at full power, and on battery in a low-power or battery-saver mode that caps the GPU's and the CPU's clocks and sometimes the refresh rate. Many laptops switch between the two by themselves when the charger goes in or out. What counts is the mode at the time the user saw the problem, not the mode now. Read it where the system keeps it:

- macOS: `pmset -g custom` (per source: `powermode` or `lowpowermode`; 1 = low power, 2 = high power) and `pmset -g log | grep -E "Using (AC|Batt)"` for the times of the changes;
- Windows: `powercfg /getactivescheme`, the battery-saver switch, `powercfg /batteryreport` for the history;
- Linux: `powerprofilesctl get`, `upower -d`;
- phones: battery saver, Low Power Mode (`mobile.md`); Safari then caps animation frames at 30 a second;
- the browser itself: Chrome's Energy Saver lowers the display refresh rate the page's animation callbacks follow while it is on, and the user can set it to come on whenever the machine is unplugged. Its mark is the same longer frame interval in every view, the lightest included, however little the page does. Compare the intervals of successive `requestAnimationFrame` callbacks plugged in and unplugged, or switch the mode by hand (`web-webgl-webgpu.md`, Throttling).

Then take two baselines, one in the user's mode and one at full power, and say which figure belongs to which. A game that holds its rate at full power and falls to a third of it in the low-power mode has a real problem, because many players are on battery: its frame is too expensive for a capped GPU, and the cure is a cheaper frame or a quality governor that reacts to it (`fixes.md`), not the advice to plug in. But it is a different problem from "slow on a strong machine", and an hour of profiling at full power will not find it. (Seen: a complaint of 20 to 30 frames a second on a strong laptop. Every measurement was taken on mains, where the same view held 50 to 75. The power log showed that each complaint had been made on battery, where the system's low-power mode was on by setting; the user's own window read 23 frames a second there and 50 to 75 a few minutes later on mains. Found after six hours, in the power log. One clean pair and a correlation: treat it as a first question, not as a law.)

**0b. Was the machine under thermal pressure, and whose heat was it?** A system that runs hot limits the processor and the GPU long before anything visibly "throttles", and a laptop that carries an agent's parallel jobs (test suites, builds, other browsers) beside the game is hot for hours. Ask it with the power mode, before the first measurement. Read the level where the system keeps it:

- macOS: `notifyutil -g com.apple.system.thermalpressurelevel` (0 nominal, 1 moderate, 2 heavy, 3 trapping, 4 sleeping; no root needed). `pmset -g therm` reports a processor speed limit on Intel machines and nothing on Apple silicon. The history is in the system log, in the thermal monitor's own lines: `/usr/bin/log show --start "<date time>" --end "<date time>" --predicate 'process == "thermalmonitord"'`, the entries `mTPL = <level>` (with its full path: `log` alone is a builtin of zsh);
- Linux: a `scaling_max_freq` below `cpuinfo_max_freq` under `/sys/devices/system/cpu/cpufreq/policy*/` is a cap on the processor, set by heat, a power profile or a person (`env.mjs` shows it as `power.frequencyCapped`); the temperatures are under `/sys/class/thermal/` (from the kernel's documentation; not field-tested here);
- Windows: the frequency the processor is held to shows in the `Processor Information` performance counters (not field-tested here);
- phones: the thermal status (`mobile.md`).

`env.mjs` reads the level at every run (`power.thermalPressure`; `heavy` or worse lowers the timing verdict), and a run during which the level changed mixes two machines. Then join the times of the user's sessions with the level's history, as with the power mode, and name whose heat it was: if it was yours, the user has been judging the game on a machine that you heated.

What a level does to a frame depends on the frame's margin (1). (Seen: a display-synced view at its highest quality level cost about 10 ms a frame flat out on a laptop's 120 Hz display, so it ran at 60. The user's own session fell from 60 to between 30 and 40 frames a second within 40 s, with nothing changed in the page; the thermal monitor had gone to "heavy" 61 s earlier and returned as the session ended. Over that day, at that level: 66 frames a second and no slow stretch under "moderate", 50 with half of the stretches slow under "heavy"; the lowest level, with frames of 5 ms, held 120 through "heavy". 175 of 410 logged minutes were at "heavy", and most of the heat was the agents' own: five processor cores of jobs on average, when that was logged. An uncapped run of the same view was hardly slower in the one minute it spent at "heavy", 10.5 against 10.2 ms after it: what changed for the user was probably how the display-synced page was paced (1b), not that the chip had become too slow for the frame. One stretch of one session, and the mechanism is not proven: a first question, not a law.)

The cure in the game is the one for the low-power mode: a frame with margin, or a governor that reacts. The cure in the measurement: keep your own jobs away from the user's session, or write the level beside every figure.

**1. Is the rate quantised?** In a real window a frame lasts a whole number of refresh intervals. If the intervals cluster at 33.3 ms on a 60 Hz display, the game may need only 17 to 20 ms: a small gain doubles the frame rate. On a 120 Hz display the steps are 8.3, 16.7, 25 and 33.3 ms. Run once with `--uncapped` to see the true frame time. That flat-out time against the refresh interval is also the frame's **margin**: a frame of 10 ms on a 120 Hz display runs at 60 with 6.7 ms to spare, and whatever takes a third of the chip (heat, a low-power mode, a second program, weaker hardware) puts it at 40 or at 30. A quality level that leaves no margin on the developer's machine leaves none anywhere.

**1b. Is the page paced, and not overloaded?** A GPU that scales its clock (laptops, phones, integrated graphics) is steered by its idle time: the power controller lowers the clock until the GPU is busy nearly all the time. While frames flow through, that is harmless: the page holds its rate with the GPU at a fraction of its clock. It becomes a trap when a frame is **serial**, when something in every frame waits for the GPU: a pixel read-back, an error or status query, a `finish`, an effect that makes the browser composite the canvas itself (6). Then the GPU has nothing to do while the main thread works, the controller reads that as spare capacity and lowers the clock, the GPU's part of the frame grows, and the GPU is still not busy enough. The only resting point is the lowest clock, at a half or a third of the refresh rate. Signs:

- the same view gives two different steady rates in one session, with nothing changed in between;
- a small change doubles the rate (hiding an overlay, closing a panel);
- the GPU sits in a low clock state and is still not fully busy (80 to 90 %), and draws little power;
- the quality settings change the rate little. (This sign has a second reading: a main-thread limit that no setting touches, as where most of a frame's work is the same at every level. The clock and 2 tell the two apart.)

Confirm by reading the GPU's clock state at both rates (`proof-protocol.md` §5), and by counting what waits: the blocking queries of a steady phase (`gl.totals.blockingQueries` and `blockingQueryMs`; `--stacks` names their callers) must be zero, and each filtered or blended element over the canvas is switched off in turn (6). Lower settings do not cure this state reliably: the page draws less and the GPU slows down further. The cure is to take the wait out of the frame: read back through a pixel buffer and a fence some frames later, drop the per-frame error check, replace the effect over the canvas (that one changes the look, so it is an offer).

(Seen, with the clock logged beside the page: a scene that held 60 frames a second with the GPU at half its clock fell to 25 within one second of getting a single one-pixel read behind each frame; the GPU went to a quarter of its clock and was powered 84 % of the time. It was back at 60 within a second of losing the read. And in a real window: a 3D scene with two translucent panels over it that used `backdrop-filter` sat at 28 frames a second or at 60, by chance, with the filter on, and at 60 in every reading with it off; the GPU's work per frame differed by half a millisecond. One laptop GPU; treat it as a pattern to test for, not as a law.)

**2. Which side is the limit?**

| Observation | Limit | Go to |
|---|---|---|
| the system's GPU load is near 100 % **at its top clock** and the frame rate is under the refresh rate | the GPU, whatever `scriptMs` says: the main thread waits inside GL calls, so `scriptMs` ≈ frame time on a GPU-bound page too | 4, then 5 |
| the GPU load is high at a low clock | not the GPU's capacity. With the refresh rate held it is the resting state of a GPU that scales its clock; with the rate under the refresh rate the page is paced | 1b |
| `frames.scriptMs` ≈ frame time **and** the GPU is far from busy | the main thread: game code and draw submission | 3 |
| `scriptMs` short; frame time falls sharply at half the render resolution | fill: pixels, overdraw, post-processing, antialiasing | 4 |
| `scriptMs` short; frame time does not follow resolution; draw calls or triangles high | draw-call handling in the GPU process, or vertex load | 5 |
| none of these; the page has a DOM interface over the canvas | the compositor | 6 |

Read the GPU load and its clock first (`proof-protocol.md` §5: the operating system's counters, one browser only). It costs two commands and it settles the question that `scriptMs` cannot.

The resolution test is a test. Lowering resolution is never the fix unless the user asks for it.

**3. Main-thread limit.** Take `--cpu-profile` and read it two ways: the top functions by self time, and the same samples charged to the application function that asked for the work (`byCaller`: the nearest function outside the libraries above each sample). In an engine page most self time sits inside the library, and a self-time list charges inlined code to its innermost function. A library function at the top of that list is a place to look, not a finding, until a call count stands beside it. Two presets or two scenes compared by caller show what the heavier one adds: the scene pass, each shadow pass, each screen pass, the interface.

| Cause | Confirm by |
|---|---|
| draw submission: thousands of calls, each with its own uniform uploads and state changes | `gl.perFrame.drawCalls` in the thousands; renderer functions at the top of the profile; `--gl full` shows uniform uploads per frame |
| scene traversal: matrix updates, culling and sorting of many objects every frame | profile shows update, cull or sort functions; object count from `--three` |
| game logic, physics, pathfinding, animation | their functions lead the profile; `--ablate` by disabling a system |
| garbage produced every frame | `heap` saw-tooth; frequent minor collections in the profile |
| interface work: text and layout updated every frame | style and layout entries in `long` or the trace; the frame is fast with the HUD hidden |
| a second render loop, or the scene rendered twice | more than one frame callback per frame; twice the expected draw calls |

**4. Fill limit.**

| Cause | Confirm by |
|---|---|
| too many pixels: a high pixel ratio on a large canvas | `gl.contexts[].width × height` against the CSS size |
| multisampling on large targets | `msaaSamples[]`, context attribute `antialias` |
| full-resolution post-processing chain | hide passes one by one with `--ablate` |
| overdraw: stacked transparent layers, particles, foliage | hide the suspects with `--ablate`; an overdraw view if the engine has one |
| expensive fragment shaders on large surfaces | ablate by material |
| shadow maps: many lights, large maps, redrawn every frame | ablate the shadow pass |

**5. Draw-call or vertex limit.**

| Cause | Confirm by |
|---|---|
| many small draws of the same mesh and material, not instanced | `--three` census "shared but not instanced"; draw calls ≈ object count |
| many materials that differ only in a texture or a colour | material count in the census |
| every pass multiplies the calls: shadows, reflections, depth pre-pass | draw calls per frame against visible objects |
| huge triangle counts, no level of detail, dense meshes far away | `gl.perFrame.triangles`; census of the largest geometries |
| objects that can never be culled: one mesh spanning the world, wrong bounds | census "never culled" |
| copies of one full-detail model standing in view (parked vehicles, a crowd, props): triangles = copies × model, and again for every shadow map that sees them | census per top-level group (triangles, shadow casters); `--ablate` the group; its shadow share alone by taking `castShadow` away for the test |

A census also finds what should not be drawn at all: ask of every group in it whether the game's own state says it is on. (Seen: the glow overlays of parked vehicles' lamps, lit by day and by night because a "parked" flag was never set; found by listing whose the transparent double-sided objects of a frame were. That is a fault in the scene, and fixing it changes the picture: report it as such, apart from the lossless work.)

**6. Compositor limit.** Transparent or filtered DOM layers above the canvas, a canvas that is not opaque, a canvas scaled by CSS. Confirm by hiding the DOM interface: the frame time drops although the game draws the same. `backdrop-filter`, `filter`, `mix-blend-mode` and group opacity on elements over the canvas (or on its ancestors) are the costly kind: the browser can no longer hand the canvas to the system as a layer of its own and composites it itself, every frame. Test each by switching the one property off with a class while the elements stay in place; the cost may be small in milliseconds and still decide whether the frame fits its interval (1b). Replacing such an effect changes the look, so it is an offer, with pictures.

**"Every quality level feels the same."** Take it literally: what the user feels is then not paid per pixel. The usual members: first-use builds (B, C), a build still running in slices (C), a scene whose cost is draw calls and state changes (above), and a freeze at the switch itself (B, the row on sample counts), which makes trying the levels the worst minute of the session. Read in the code what a level changes (as a rule the pixel count, the shadow maps, the effects) and set it against what the slow scene's cost is made of (objects, draw calls, triangles): a level that scales pixels cannot lower a frame that is paid per object, and a scene that needs fewer objects at the low levels needs a level that removes them, which changes the picture and is the user's choice. Check scene by scene before concluding anything about the levels (seen: on the open scene the lowest level held the display's rate and the highest two thirds of it, as designed, while the menu scene and the slow drive out of it ran at a third of the rate at every level).

## B Hitches

Most frames are fine and some are long: `p50` is good, `p99` and the stall figures are not. Read `stalls.list[]`: each stall carries the events inside it.

| `causes` shows | Meaning | Next step |
|---|---|---|
| programs linked, `duringDraw` | a shader was compiled when its first object appeared | find what appeared (`--stacks`), then the "move work" fixes; `web-threejs.md` lists what rebuilds programs |
| programs linked in bulk right after a setting, a light or a quality change | the change invalidated every program | keep the set of shader variants stable at run time |
| blocking query time | the code waited for the GPU: a read-back, an error check, a status query straight after a link | remove it or make it asynchronous |
| upload bytes | a texture or a buffer was first used: decode, conversion, mip generation, upload | upload ahead of use, or in slices |
| a long task with a script | plain JavaScript: parsing, building geometry, a synchronous decode, a large allocation | move it to a worker, or slice it |
| a heap drop | a garbage collection pause | remove per-frame allocation in the hot path |
| nothing at all for seconds right after a quality, resolution or antialiasing switch: no program linked, no script, no upload | the graphics back end builds a pipeline per shader program for a render target of another sample count or format, inside the first draws into it (seen on Metal; once per configuration per page, so the second switch is free) | `--cold`, and every frame recorded across the switch in both directions. Two ways out. Keep one target configuration for the session: no machinery, but the edges of one quality level change, so it is an offer. Or build the other configuration's pipelines before switching, by drawing into a small target of the new configuration: find the unit first with a per-draw blame (seen on Metal: the first draw of each shader PROGRAM pays 100-300 ms cold, and another vertex layout, blend state, geometry or material of a program that has drawn once costs nothing), then one draw per unit, what the view draws first, the rest after the switch, the objects with render hooks of their own included (hooks silenced) and the passes' own programs too. That keeps the picture and is not free: a build cannot be split, so the freeze becomes a stretch of stutter as long as the freeze was. One unit per slice, the next only when a fence of the previous one is signalled, and report the gaps during the warm-up beside the gaps after it (seen: a 10 s freeze became 0.3 s after the switch with 15 s of stutter before it; a warm-up that skipped the hooked objects left 4 s). Fewer programs shorten both |
| nothing, `scriptMs` short | outside the page: the driver compiling at first draw, video memory pressure, another process, heat | repeat it; check the reference drift; watch memory; cold against warm |

Patterns that point to the cause before any tooling:

- **Only the first time** something appears, or only in the first seconds of a scene: first-use work (shaders, uploads, audio decode, fonts). Reproduce with `--cold`; a warm run will not show it.
- **At a fixed period**: a timer (autosave, polling, a debug overlay), the garbage collector's rhythm, streaming of level chunks, a search or rebuild that repeats on a timer although nothing changed (seen: a camera-occlusion ray search four times a second in a still view).
- **Not at all on your machine**: a periodic 11 to 16 ms of main-thread work fits inside a 16.7 ms frame on a fast processor and is a dropped frame on every slower one. If p95 of `scriptMs` stands near the refresh interval while p50 is a third of it, repeat with `--cpu-throttle 2`: the hitch appears.
- **At the same place in the game every time** (the finish line, a checkpoint, a level end, a pickup): the game's own bookkeeping at that event: a save, a score or a lap sent to a server, and above all the work that runs when the server ANSWERS (lists rebuilt, boards and profile cards refreshed). A test build without the backend never runs that work, so the lab stays clean while every player sees the freeze. Read it from a session that has the backend: the long animation frame's script entries name the callback (see "From the user's own session" below).
- **On camera cuts and fast turns**: a burst of newly visible objects, shadow maps redrawn, levels of detail swapped.
- **When the quality setting or the window size changes**: render targets are rebuilt, and where the scene's target changes its sample count or format, so is every pipeline that draws into it (the row above).
- **After minutes**: see D.

**From the user's own session.** Some hitches exist only there: with their account's data, their backend, their power mode, their hour of play. Where the game is a web page, a small recorder in a development build can report them without a profiler attached: a `PerformanceObserver` for `long-animation-frame` entries (Chromium) gives, per frame that took more than 50 ms, its duration and blocking time and, for each script that ran for more than 5 ms in it, the script's own duration, its invoker (a timer, an event listener, a promise that resolved), the source URL, the function name and the character position; `navigator.getBattery()` (Chromium) tells whether the machine is on its charger. Keep the three or four longest scripts of a frame, not the first one: the first script of a long frame is often a short one that only happened to run before the slow one. Post a compact record every few seconds to a collector on the developer's own machine, keep the per-frame cost at a timestamp and a counter, and stay silent in automated browsers so that test runs do not write into the same log. A promise continuation is usually an anonymous function: keep the character position and a short piece of the served source at it, or the entry cannot be mapped to the code.

**Group a session's long frames by the script that started them before choosing a fix.** "It stutters" is as a rule several faults with several owners, and the one you are working on may not be the one the user met. For each long frame take the entry with the longest script; a frame whose scripts add up to a fraction of its length waited outside the page, and no change to a function shortens it. (Seen: six minutes of a user's own session, 75 recorded long frames: the start of the page at two changes of vehicle, single frames of 2.2 to 3.5 s; a damage effect with steps of 0.23 s at one hit; the preparation of sound in single tasks of 0.4 to 0.6 s after a load; a background build in slices of 0.1 to 0.15 s; heavy single frames of the render loop itself, 50 to 140 ms; and eleven frames of 52 to 70 ms that held 8 to 21 ms of script. Six different fixes, and for the last group none in the page's functions.)

## C Load and first frames

The game takes long to start, or freezes right after it appears.

Measure the timeline with marks: navigation → first frame drawn → first interactive frame → `smoothAfterMs`. Take cold and warm runs, and a run with `--network` set to a realistic line. Split what is waiting for the network from what is the processor.

| Cause | Confirm by |
|---|---|
| downloads: large bundles and assets, no compression, no caching, requests in sequence | the network part of the trace; response headers; transfer sizes |
| script parse and compile of a large bundle | long tasks at start with the bundle's name |
| assets decoded on the main thread: images, meshes, audio | long tasks in loaders; main thread busy while a loading bar stands still |
| every shader compiled in the first frames | `programsLinked` and `frozenMs` in the first phase |
| every texture uploaded at once | `textureUploadBytes` in the first phase |
| work the first scene does not need: other levels, unused variants | compare what is loaded with what the first scene draws |
| start-up work that grew with the content: a lookup, a sort or a scan run once per item over the whole catalogue | long tasks under list fills; the helper's total time in the profile; call count × list length. Profile the start again whenever the content grows |
| a loading screen that stops moving | stalls during the loading phase: the main thread is blocked, the player thinks it hung |
| a build with a time budget per frame that still freezes | the longest single step, not the budget: a budget is looked at only between two steps. Seen: a builder with a budget of 4 ms a frame held single frames for 217 to 232 ms, because one of its steps ran that long. Time every step, then divide the longest |
| a build that runs in slices sized only against freezing | the frame rate while it works: 1000 ÷ (the frame's own work + the slice). Seen: 35 ms slices on a 12 ms frame, 20 frames a second for the half minute the objects took to arrive. A slice sized from the display's period minus the frame's measured work keeps the rate and lengthens the build (things appear later: an offer); a cheaper build shortens both |

Moving work behind the loading screen removes freezes and lengthens loading. Measure both and report the price.

Find out what a change of scene reloads. Where a new level, vehicle or mode is a page navigation, the whole start is paid again at each change: count it per session and treat it as a hitch the player meets every few minutes, not as a one-time load.

## D Worse over time

Fine at first, slower after minutes. Record a long scenario with marks and compare the first and the last minute.

| What grows | Meaning |
|---|---|
| draw calls, triangles, object counts | objects accumulate in the scene: decals, trails, debris, pooled objects never released |
| heap (`growthPerMin`), geometry and texture counts | a leak: resources created and not disposed, listeners that keep objects alive |
| programs linked, slowly and without end | materials created anew instead of reused |
| DOM nodes, audio nodes | interface or audio objects never removed |
| nothing: counts and heap are flat, frame time still rises | heat. The processor or GPU is throttling. Confirm by cooling down and repeating, or without waiting: read the thermal level's history against the times (A.0b), and take one long uncapped run with a row every few seconds, because a page that does not get dearer by itself stays flat there. Check the power state. On laptops and phones this is the normal case, so test for 10 minutes or more |

## E Uneven pacing

The frame counter looks fine and the motion still feels choppy. The intervals tell: look at the spread, not the mean.

| Observation | Cause | Remedy |
|---|---|---|
| intervals alternate between one and two refresh periods | frame time sits just at the budget, so every second frame misses | get under the budget; or offer a steady lower cap (a visible choice, so the user decides) |
| even intervals, uneven motion | the simulation runs at a fixed step that does not divide the refresh rate (60 Hz logic on a 120 or 144 Hz display), with no interpolation | interpolate the rendered state between simulation steps |
| a lurch after every stall | the step uses the raw time since the last frame | clamp the step; keep simulation time separate from frame time |
| speed of motion or smoothing changes with frame rate | per-frame constants where time-based ones belong | make smoothing a function of elapsed time |
| irregular callbacks | the loop runs from a timer or from two loops instead of one frame callback | one loop on the display's frame callback |
| rate fine, controls feel late | latency: extra buffering, input read a frame late | read input at the start of the frame; check queued frames |

To measure motion and not only frames, let the game mark an object's position each frame and look at the per-frame displacement: it should be constant at constant speed.

## F Only on weak hardware

Fine on the development machine, bad on an ordinary PC, an old laptop or a phone. First get facts from such a device: a `hooks.js` capture names the renderer and gives frame times and counts.

| Check | Why |
|---|---|
| the renderer string | a blocked or missing GPU driver puts the browser on a software renderer: everything is slow and no content fix helps. Tell the user what to update or enable. |
| pixels: screen size × pixel ratio | integrated graphics are fill-limited first. A 4K laptop panel on integrated graphics is the worst common case. |
| multisampling, post-processing, shadows | each multiplies fill cost |
| core count and memory | two to four cores: workers and the main thread compete. 8 GB shared with the GPU: textures push the system into swapping. |
| storage and network | load time |
| heat | thin laptops and phones throttle within minutes |

A strong machine hides two things. A frame rate pinned at the refresh rate says nothing about headroom: read the GPU's capacity used at that rate (busy share × clock ÷ top clock, `proof-protocol.md` §5: 60 % used at 60 fps means a GPU half as fast cannot hold 60) and where p95 of `scriptMs` stands against the frame. Both are measurable on the strong machine. The busy counter alone is not headroom: a GPU that has lowered its clock reads busy with most of its capacity unused.

What a strong machine can and cannot tell you: `--cpu-throttle` approximates a slower processor for main-thread limits. Nothing approximates a weak GPU; rendering at a much larger size stresses fill, as a stress and not as an emulation. Counts transfer; milliseconds do not.

Lossless work helps weak machines most where it removes fixed cost: fewer draw calls (processor), no redundant passes, no late shader compiles (their freezes are several times longer there), less memory. When that is not enough, the remaining levers are all visible ones (resolution, antialiasing, shadows, effects). Offer them as a separate lower tier with measured numbers from the weak device, chosen by honest detection and overridable by the player, leaving the full tier untouched.
