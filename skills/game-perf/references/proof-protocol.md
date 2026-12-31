# Proof protocol

How to take a number or a picture verdict that someone else can rely on. Read it before you quote either.

Contents: [1 Conditions](#1-conditions) · [2 Cold and warm](#2-cold-and-warm) · [3 Runs and statistics](#3-runs-and-statistics) · [4 Comparing two states](#4-comparing-two-states) · [5 Attributing cost](#5-attributing-cost) · [6 Proving the picture](#6-proving-the-picture) · [7 Mistakes that have fooled people](#7-mistakes-that-have-fooled-people) · [8 The claim line](#8-the-claim-line)

## 1 Conditions

A timing is only as good as the conditions it was taken under. Check each line once per job and write the result into the report.

| Condition | Why it matters | Check |
|---|---|---|
| Real GPU | A software renderer (SwiftShader, llvmpipe, WARP, "Basic Render Driver") is 10 to 100 times slower and spends its time elsewhere. Its milliseconds describe no player's machine. Automated browsers fall back to it silently. | `env.mjs` → `gpu.software`. The probe refuses timing runs on it unless `--allow-software`. CI runners usually have no GPU: counts only. |
| The user's kind of window | A headless browser presents to no display: no vsync, no real compositor. Its frame rate is not what anybody sees. | Reproduce a complaint with `--headed`. Use headless for counts, cold starts and A/B. |
| Display refresh | In a real window a frame lasts a whole number of refresh intervals (16.7 ms at 60 Hz, 8.3 ms at 120 Hz). A frame that needs 17 ms is shown for 33 ms at 60 Hz. | `env.mjs --headed` → `display.hz`. Read the interval histogram, not only the mean. |
| Size and pixel ratio | Fill cost follows the pixel count: CSS width × height × ratio². A ratio of 2 is four times the pixels of 1. | Fix `--size` and `--dpr` to the user's values. `gl.contexts[]` shows the real canvas size. |
| Build | A dev server ships unminified code with development checks and may reload the page when any file is saved. Debug builds of native engines are several times slower. | Measure a production build served as static files. If the complaint is about the dev build, reproduce it there first, then measure both. |
| The game's own automatic quality | A governor that lowers resolution or effects when frames get slow hides a cost as a quality loss, and spends your gain on a higher step. | Pin it. Record its level in every run. Test the governor itself separately. A pin is a pin only when the run shows it: read the drawing-buffer size at the start and at the end of every run (`gl.contexts[]`). A switch that was renamed or removed pins nothing and says nothing. |
| The game's own clock and live data | A scene lit by the real time of day, live weather or a server's state costs something else at night (lamps lit, other shadows) than at noon, and a check can lose its power when the light changes. | Pin the hour, the weather and the seed with the game's own debug switch. Name the hour next to every number. Measure day and night as two scenes. |
| Visible and focused | Hidden tabs and covered windows are throttled or stopped. Two game windows share one GPU. | One visible, focused game window. The probe switches off Chrome's background throttling for its own browser only. |
| Machine load | Other processes take CPU, GPU and memory bandwidth. | `env.mjs` → `cpu.busy`, `competing`. Every probe run is bracketed by the reference workload (`env.reference`): a drift over 10 % means the run was disturbed. |
| Power and heat | Battery and low-power modes cap the CPU, the GPU and sometimes the refresh rate. A hot machine throttles. A laptop is plugged and unplugged during a day, and many are set to a low-power mode on battery and a high-power mode on mains: the same machine is then two machines. | `env.mjs` → `power`, at every run, not once; write the source, the mode and the thermal pressure (`power.thermalPressure`) beside every figure. Find the mode in which the user saw the problem (`symptoms.md` A.0) and measure in that mode and at full power. Heat has a history too: read the level for the times of the user's sessions and ask whose jobs heated the machine (`symptoms.md` A.0b). Let a hot machine cool. Phones: `mobile.md`. |
| Automation marks | A page can see `navigator.webdriver`. Some games choose another quality tier or skip intros for bots. | The probe hides it by default. Search the game's source for `webdriver`. |
| Watching tools | Open developer tools, a profiler, a recorder, an overlay, `--cpu-profile` and `--gl full` all cost time. | Timings come from runs without them. Use them to attribute, not to time. |
| The user's browser profile | Extensions inject scripts into the page. The probe uses a clean profile. | If a number appears only in the user's profile, test there with extensions off. |

`verdict.timing` sums this up: `ok`, `interleaved-only` or `counts-only`. It rules on your measuring conditions, not on the user's complaint.

## 2 Cold and warm

**Warm** means everything that can be cached is cached: what a returning player gets after the first minute. **Cold** means a first visit after install or update: where most freezes live. Say which one every number is.

Caches on the web, from the page down:

| Layer | Holds | A fresh browser profile clears it |
|---|---|---|
| HTTP cache, service worker, Cache Storage, IndexedDB | assets, WebAssembly, the game's own caches | yes |
| Script engine code cache | compiled JavaScript and WebAssembly | yes |
| Browser shader cache | translated and compiled programs, keyed by source | yes |
| Driver and operating-system shader cache | compiled pipeline binaries, keyed by source | **no**; it survives browser restarts and often reboots |

Because of the last line, a second "cold" run with a fresh profile links its programs in a fraction of the time, and a freeze of seconds vanishes from your measurement while every new player still gets it. `--cold` therefore also salts the shaders: each source gets a term that cannot change the output but makes the source unique for that page load, so nothing is served from any cache.

- Two cold runs must agree. If the second is much faster, a cache is still in play and neither is a cold number.
- **Every figure about a first sight names the state of this cache**, and a cold and a warm run of the same round belong together. Two plain runs of one page need not find the same cache (seen on macOS: one set of cache files per browser running at the same time, so a test browser takes whichever set is free; the first look round a scene had eleven hitches, 8.4 s together, and 14 minutes later one of 51 ms, with nothing changed in the page). How much the cache files grew during a run tells which of the two it was.
- A cold run measures your machine's compiler speed. The count of programs linked late and the frozen time are the result; on slower machines the freeze is longer, never shorter.
- Native engines behave the same way (pipeline-state caches, driver caches). The honest cold test is a clean install on a device that has never run the game, or cleared engine and driver caches; see the engine's page.
- Take both for whatever loads while the game runs, not only for the first screen (seen: the same arriving object was a hitch of 0.2 s warm and a freeze of 3 s cold, and the first screen stood still for 38 s instead of 2). The cold run is the product a new player gets, and everybody again after an update of the game, the browser or the driver.

## 3 Runs and statistics

- At least three warm runs per state and two cold ones. Report the median run and the range. Never the best run.
- Leave the first seconds after a scene starts out of a "steady" phase, unless the first seconds are the complaint: then they are a phase of their own.
- Report per phase:

| Figure | Meaning |
|---|---|
| p50 | the typical frame |
| p95, p99 | the bad frames |
| 1 % low | frame rate of the slowest 1 % of frames: how stutter feels |
| stalls over 50 / 100 / 250 ms | a stall is a frame longer than 50 ms and three times the median |
| longest, `frozenMs` | the worst freeze, and the total time lost to stalls |
| `smoothAfterMs` | when the last stall over 250 ms ended: how long the scene took to become smooth |

- Averages hide stalls. 600 frames of 16.7 ms plus one freeze of 500 ms average 17.5 ms, "57 fps". The player remembers the half second.
- Use milliseconds per frame, not frames per second, for gains. From 30 to 60 fps is 16.7 ms saved; from 120 to 240 fps is 4.2 ms.
- With a frame cap the p50 is the refresh interval and anything shorter is invisible. Use `--uncapped`, `frames.scriptMs` or counts to see below it.
- A gap in which the app requested no frame (rendering on demand) is idle time, not a stall.

## 4 Comparing two states

Three designs. Choose by what the switch allows and what the conditions permit.

**Interleaved in one page**: the strongest design, valid even on a busy machine. Needs a switch that flips at run time. `--ab-off`, `--ab-on`: rounds of slices in the order off, on, on, off, each slice 20 settle frames and 120 measured. Both states meet the same disturbance within seconds, so it cancels. Verdict `improved` when the on state wins every round but at most one, of at least four, and the median difference exceeds 2 %. Check that the flip itself rebuilds nothing: `programsLinked` inside the slices must be 0.

When the change sits in front of a hot path (a wrapper around a call, a filter, a cache lookup), its off state still runs through the new code. Off against on then compares the two branches of the switch and leaves out what installing it costs. Add a third state in which the change was never installed, interleave all three, and claim never-installed against on.

When the change removes work from one function, time that function too: wrap the one call, sum its milliseconds per frame, and compare the sums in the same slices. On a frame that waits for the GPU, three milliseconds less work on the main thread leave the frame interval where it was. Then the honest claim is the function's time, or the interval on a slower processor (`--cpu-throttle 2`, said as such), not a frame rate.

**Separate runs in the order off, on, on, off**: a fresh browser each. Needed when the switch is fixed at build time or the claim is about loading or a cold start. The order cancels slow drift such as heat. `compare.mjs ab` says `improved` only when every on run beats every off run and the medians differ by more than 2 %. Overlap means `within-noise`: add runs or change design; do not argue.

**Counts**: valid everywhere, including a software renderer. Draw calls, triangles, programs linked, bytes uploaded, render passes, allocations. First run the unchanged state twice: if its counts differ, the scenario is not deterministic yet. A count claim is not a time claim. "Draw calls 2 140 → 610" is true and useful; what it buys in milliseconds must be measured where timings are valid.

Never: compare a number from another day, window size, scene, build or quality level; quote a difference from single runs; call a gain inside the noise an improvement; quote a gain while both states sit at the refresh interval (`capped: true`).

## 5 Attributing cost

- **Ablation** (`--ablate name=hide::show`): interleaved slices with one part hidden. Cost = frame time with everything minus frame time without the part.
  - A part's cost is the ceiling of what optimising it can gain.
  - Costs do not add up: passes are shared, and a hidden occluder makes what stood behind it dearer.
  - "Hidden" must mean absent from every pass (shadows, depth pre-pass, reflections). If it only leaves the main pass, say so.
  - Under a frame cap every cost reads zero: use `--uncapped`, or drained frames (below).
  - `--uncapped` has two traps. A page with little main-thread work floods the browser's GPU process and can hang. And what the browser does once per *presented* frame (compositing the page over the canvas) is done for fewer frames than the game draws, so an uncapped interval can sit well under what the same frame costs at the display's rate. Compare parts with each other inside one mode; never set an uncapped figure against one taken at the display's rate.
- **Drained frames**: stop the game's own loop and call its frame function back to back, closing each call with a one-pixel read of the canvas (`gl.readPixels(0, 0, 1, 1, ...)` on the default framebuffer). The read returns only when the GPU has finished everything before it, so the call's own duration is the time to finish one frame, main thread and GPU together, and the display's rate quantises nothing. Take the median of 20 to 30 frames per reading, alternate hidden and shown, several rounds. It is the steadiest way to price one part against another. It leaves out everything after the game's frame: the browser's own compositing, the wait for the display. And it puts the main thread's work and the GPU's work one after the other, while at the display's rate the main thread already prepares the next frame as the GPU draws this one. Use it for the difference between two states, never as a forecast of the frame rate (seen: 21 ms drained on a page that held 60 frames a second).
  - **A drained series does not run at the GPU's top clock.** While the main thread works on a drained frame the GPU has nothing to do, and a GPU that scales its clock answers idle time with a lower clock (the clock, below). The series settles in a low state, often the lowest, within a second. (Seen, with the clock logged beside it: a page that held 60 frames a second with the GPU at half its clock gave 33 drained frames a second with the GPU at a quarter of its clock; the GPU side of a drained frame read 24 ms, about 6 ms of work at the top clock by the ratio of the clocks.) Versions of this page before 0.1.3 said the opposite.
  - So: log the clock state beside every drained series and throw its first second away. Compare two states only inside one series, where both run at the same clock. Never carry a drained GPU-side time over as the GPU's cost at the display's rate. And where a part's drained cost is the sum of both sides, remember that the GPU share is stretched by the clock and the main-thread share is not: parts that are heavy on the GPU look dearer against the others than they are.
- **Splitting a drained frame**: time the frame function's own return as well as the read after it. With the GPU side drained before every call, the time until the function returns is the main thread's own work for one frame (script, the engine, the calls' own cost); what remains until the read returns is the graphics process and the GPU, at whatever clock the series has put the GPU in. The first half stands as it is: it does not depend on the GPU's clock. The second does, and can read several times the work's time at the top clock. So the split says how much main-thread work a frame holds and, with ablation, which side each part loads. It does **not** say which side binds the frame rate: read that from the page as it runs, the main thread's own work against the display's period and the GPU's capacity in use (the clock, below). (Seen: a split of 11.6 ms main thread and 15.6 ms GPU side was read as "the GPU side is the larger half"; the 15.6 ms was lowest-clock time, about 4 ms at the top clock by the ratio of the clocks, and the frame rate followed the main thread.) A call that blocks inside the frame function (a synchronous query, a full command buffer) still counts as main thread.
- **The ceiling of a candidate**: before an exact fix is built, measure the most it could save, with a probe that is allowed to be wrong about the picture. Force the cheap path for a stretch (one pass where the engine draws two, a snapshot sent in place of a value that is copied at every upload, a part left out), alternate stretches in one page (as it is, probe, probe, as it is, and once more), and time the frame's own work in each. The probe's saving is an upper bound: the exact fix must keep what the picture needs and saves less. Inside the noise: do not build. For a merge the ceiling is a count, taken before any code: how many draws could go if everything that may be merged were merged. (Seen: a profile named two candidates, each with an exact fix that would have touched every material of one kind; their ceilings were 0.6 ms and 0.5 ms of an 11 ms frame. And a merge of standing objects by equal material value was built first and counted afterwards: 6 % of the draws, where a census of the distinct values put the ceiling at 19 %.)
- **Resolution test**: render at half the linear resolution for a moment. The share of frame time that disappears is the fill share. A test, never a fix.
- **CPU profile** (`--cpu-profile`): self time per function over the phase. Use a production build with readable names or source maps. Trust the inclusive time of outer functions, not a line: sampling optimised code can put most of a frame on one innocent line (seen: 60 % of a frame on a loop that, counted in the page, ran 700 times a frame at 75 ns each). Before you name a hot line, route the native calls through plain script wrappers and profile again (time that was mis-attributed moves), or count the calls and time the suspect in the page.
- **Stalls**: `stalls.list[].causes`, and `--stacks` to name the code that linked a program late or made a blocking query.
- **Whole-machine GPU load**: the operating system's own counter of how busy the GPU is (macOS: `ioreg -r -d 1 -w 0 -c IOAccelerator`, "Device Utilization %"; Windows: the "GPU Engine" performance counters; Linux: `intel_gpu_top`, `radeontop`, `nvidia-smi`). It counts every process, so run one browser and close other GPU users. A frame rate under the refresh rate with the GPU half idle is not GPU-bound. The reverse does not hold: read the next point before you call a busy GPU the limit.
- **The GPU's clock**: busy is not the same as at its limit. Laptop, phone and integrated GPUs scale their clock with the load: the power controller lowers the frequency until the GPU is busy nearly all the time, so a counter near 100 % is also what a GPU with three quarters of its capacity unused looks like. Utilisation × frame interval is therefore not GPU work, and two readings taken at different clocks cannot be set against each other. (Seen: 91 % busy at 24 frames a second with the GPU in its lowest performance state, a quarter of its top frequency; the frame's work at the top clock was 9 ms.) Read the performance state or the power draw beside the counter: macOS on Apple silicon `sudo powermetrics --samplers gpu_power -i 1000 -n 5` (active frequency and the share of each state); Linux with Intel graphics `intel_gpu_top` (requested and actual frequency) or `/sys/class/drm/card0/gt_act_freq_mhz`; NVIDIA `nvidia-smi --query-gpu=utilization.gpu,clocks.current.graphics,power.draw --format=csv -l 1`; Android with Adreno `/sys/class/kgsl/kgsl-3d0/gpuclk` and `gpubusy`. Names differ between driver versions: check what the machine offers. Capacity used = busy share × clock ÷ top clock; it is rough, because work that waits for memory does not speed up with the clock. Call a page GPU-bound when the capacity used is near 100 %, or when the clock is at its top and the GPU is busy. A busy GPU at a low clock on a page that holds its rate is the resting state, not a limit: the controller has slowed the GPU down to fill the time it is given (seen: 60 frames a second held with the GPU powered 96 % of the time at 29 % of its top clock). The controller reads idle time as spare capacity, so a frame in which the main thread waits for the GPU is answered with a lower clock, not a higher one: `symptoms.md` A 1b.
- **GPU timer queries**: offered by some browsers, switched off in many, and where offered not always a pass's cost. On Chrome with the Metal backend (2026) a 64 × 64 pass reported as many milliseconds as a 2048 × 2048 pass of the same shader, and the passes of one frame summed to two to four times the frame interval. Before you use them anywhere, run them on a page with known costs: a tiny pass must read near zero, and the passes must not sum to more than the frame. If either fails, attribute by ablation.
- **What a profile cannot say here**: a CPU profile taken while GL calls are hooked (`--gl full`, `--stacks`) shows the hooks' cost in the hooked calls, which leave the browser's fast path. Take time shares from a run without hooks, and confirm a suspect by switching it off. And `scriptMs`, like the duration of a frame callback, contains whatever the main thread waits for inside GL calls; a profile does not show how much of it is waiting (a reading of "mostly waiting inside WebGL calls" was refuted by wrapping the calls: they were 6 % of the busy time). Split the frame by draining it (above). A profile without hooks has the same blind spot while anything else uses the GPU (a second browser, a test run, a build that draws): the page's calls then wait for the graphics process, and the sampler books the wait on whichever calls are the commonest. (Seen: "uniform uploads are 30 % of a main thread that is busy 95 % of the time", from a profile taken beside other browser jobs. With the machine to itself the frame's main-thread work was 5.5 ms, and a filter that dropped four fifths of those calls changed nothing.)
- **Which draws pay for a freeze with an idle main thread**: work the graphics process does for a draw (a pipeline built at its first use, an upload) happens after the call has returned, so no script timer sees it. For a few frames after the event, follow every draw with a synchronous round trip (`gl.getError()` in WebGL; `gl.finish()` is only a flush in Chrome and waits for nothing) and time each draw to the next: the slow ones are the builds. Group them by program, by vertex layout and blend state, by target, by object, and count the draws that are slow although their key had already been drawn: that says which key a warm-up must cover. Check the sum against the gap it explains. A diagnostic only: it changes the frame it measures.
- **How far the graphics process is behind**: set a fence at the start of every frame (`gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)`, then `gl.flush()`) and poll it without waiting (`gl.clientWaitSync(sync, 0, 0)`, from a timer as well as from the frame callback). The time until it is signalled is the backlog. A long gap with the main thread free and a backlog of seconds is back-pressure: the page could run and the browser delivers no frame. Fence the hand-overs as well (each texture, each compile, each copy) to see which one the graphics process was working on; a unit's wait contains everything queued before it, so charge it only the time after the unit before it was done. Seen: a page linked every program of an arriving object ahead and waited until they reported ready, and still froze 1 to 4 s when the object was first drawn with cold caches. Ready means linked; the pipeline is built at the first draw into each kind of target.

## 6 Proving the picture

1. **Choose three to eight scenes**: the heaviest view, a close view of the main object, a far view, a dark one, one with the UI, and whatever the change could touch.
2. **Make the frame repeatable.** `--freeze <js>` must leave the game in a state where two captures of one build are equal: clock fixed, animation, particles and physics paused or seeded, camera fixed, streaming finished, temporal effects settled. If the game has no such hook, add a debug-only one. `--settle` frames are drawn between the freeze and the shot.
3. **Measure the noise.** Capture the unchanged build twice, in two separate browser runs (`a`, `a2`). `parity.mjs check` masks the pixels that differ between them. A mask over 5 % of the picture means the scene is not frozen: fix the freeze, do not raise the limit.
4. **Capture with the change** (`b`): same build otherwise, same window, same GPU.
5. **Check**: `parity.mjs check --a a --a2 a2 --b b --report out`. `within-noise` needs three limits to hold outside the mask, because three kinds of change hide from one another:
   - at most 5 ppm of the pixels differ (summed channel difference over 24): bounds change spread over the picture;
   - no 6 × 6 window holds more than 6 differing pixels: a missing bolt or a shifted decal is a few dozen neighbouring pixels, nothing as a share of two million and unmistakable in one window;
   - no 16 × 16 block's mean colour shifts by more than one level beyond the noise: a shadow 2 % lighter or a dropped faint effect moves no single pixel past the step and still changes the picture.

   `unproven` (mask too large) is not a pass.
6. **Prove the check can fail.** `parity.mjs mutate` one capture and check against it: the verdict must be `changed`. Once per job, and again whenever a threshold is touched.
7. **Look at the pictures.** Open the captures and the heat maps. Two equally wrong pictures pass every number: both black, both a loading screen, both without the main object.
8. **Know what a still cannot show**: motion (animation, level-of-detail pops, shadow update rate, shimmer) and time-varying effects. For a change that touches those, compare a sequence captured at fixed time steps (`--virtual-clock`), or say plainly that it was judged by eye.

Reading a `changed` verdict from the heat map:

| Pattern | Likely meaning |
|---|---|
| thin outlines along geometry edges | antialiasing or coverage changed; draw order of coplanar surfaces |
| one object lighter or darker | its lighting inputs changed: light list, shadow, material variant, tone mapping |
| speckle inside one region | a noise source is not frozen (dither, stochastic effects): fix the freeze, retake `a` and `a2` |
| changes inside transparent areas | blend order changed (batching or instancing re-sorted the draws) |
| a solid block | an object or UI element is missing or extra |

A cache, a store or a skipped pass can also be proved by recomputation: in a debug mode the old path runs beside the new one every frame and every value (texel, ray result, matrix) is compared. Three rules make that a proof:

- It must be able to fail. Plant a stale value on purpose and demand a minimum effect from it ("at least 2 000 texels differ"), not merely more than zero.
- A self-check that fires in one run and not in the next is telling you that its power depends on the scene's state. Find the state and pin it. (Seen: parked objects hidden from a light on the horizon at night; the planted fault changed no texel, and "0 differences" proved nothing.)
- It must count the saved work as well as the equal result: draws, triangles or calls with the step off and on. A store keyed on a counter that another part of the engine bumps every frame is exact and saves nothing.

Thresholds may be tightened freely and never loosened to pass. A real but small difference makes the fix near-lossless: show it to the user and let them decide.

Native engines follow the same steps with their own screenshot commands, a fixed capture frame rate and seed, and enough still frames for temporal antialiasing to settle.

## 7 Mistakes that have fooled people

| Mistake | What it produced | Rule |
|---|---|---|
| Timing on a software renderer | "optimisations" tuned for a CPU rasteriser | check the renderer string in every run |
| Treating a headless figure as the player's | "it runs at 70 fps" against a user who sees 25 | reproduce in a real window first |
| A fresh profile called cold | a multi-second first-visit freeze that the second run no longer showed | salt the shaders; two cold runs must agree |
| Dev server during a run | a page reload in the middle of a measurement when another file was saved | static production build |
| A second game window open | both ran at half speed | one visible game window |
| Timing on a busy machine | a threefold swing between identical runs | reference drift, `verdict.timing`, interleave or count |
| Automatic quality left on | the gain went into a higher quality step and the timing "did not move" | pin and record the level |
| Both states at the refresh cap | a real GPU saving measured as zero | `--uncapped` or counts |
| An average frame rate | a game with half-second freezes reported as smooth | percentiles and stalls |
| The warm-up measured as steady state | compile stalls counted as steady cost | separate phases |
| On-demand rendering | idle gaps reported as freezes | `frames.idle` |
| A changed light count at run time | every shader program rebuilt mid-game, seconds of freeze | watch `programsLinked` after any quality or light change |
| A changed sample count or format of the target the scene is drawn into | 8 to 11 s without a frame after a quality pick, with no program linked and no script running: the graphics back end built a pipeline per program for the new target inside the next draws (Metal; first use only, so a second try showed nothing) | record every frame across each quality switch with `--cold`, in both directions; `programsLinked` stays flat, look at the gaps |
| An automated browser recognised by the game | a different quality tier than a player's | hidden by default; search for `webdriver` |
| A raised picture threshold | a visible change shipped as "within noise" | never loosen; offer it |
| A screenshot of the loading screen | "identical" pictures of nothing | look at every capture |
| A profiler left attached | its overhead in the baseline, not in the "after" | timings without tools |
| Time shares read from a profile with call hooks on | "uniform uploads are a third of the main thread", and a fix that was exact and gained nothing | profile without hooks; confirm by switching the suspect off |
| An exact fix that saved no work | a store redrawn every frame, keyed on a version counter the engine itself bumps every frame | the proof counts the saved work too |
| A planted fault that could not show | "0 differences" from a comparison that could not see the changed part in that light | demand a minimum effect; pin the game's clock |
| A test server that does not watch files | a proof that ran on the code of the server's first request | before a proof, find a new identifier in the code the server really serves |
| A pin that pinned nothing | figures for a canvas a third smaller than the one named, because the URL switch no longer existed | read the canvas size at the start and the end |
| The check that could not see heat | every run judged clean on a machine that spent 175 of 410 minutes under heavy thermal pressure: the check read the processor's speed limit, which that kind of chip never reports | read the system's thermal pressure level itself, at every run, and its history for the user's sessions (`symptoms.md` A.0b) |
| A first-sight freeze told as the everyday cost | eleven hitches in the first look round, told to the user as what the scene does; the next run of the same page had one | the state of the system's shader cache beside the figure, and the same round cold and warm |
| Heat of your own making | a fall from 60 to 30 frames a second in the user's window was looked for in the page; it lay inside the one heavy thermal interval of that session, and the heat came from the agent's own parallel jobs | log the machine beside the user's session (load, thermal level, the GPU's clock where it can be read) and join the times before reading code |
| A long run that cleared the page, at another setting | four minutes at a third of the pixels of the level named: the stored setting was overruled by the default of the address | the same check as for any pin: the canvas size the page reports, in the first row of the run |
| The measuring browser that never closed | a run had ended, its script then waited eleven minutes in the browser's close call and held a shared job queue for that time | bound the close (a timeout, then end the process); print the time the script ended, not only its results |
| Timer queries read as pass costs | 99 ms of "GPU time" inside a 30 ms frame | validate on a page with known costs |
| Slow frames counted per second across two frame rates | the faster state "had more frames over 25 ms" because it had more frames | compare shares, or a limit above both states' usual frame |
| A main-thread saving expected as frame rate on a GPU-bound frame | "no gain" for 3 ms of removed work | classify first; time the function; test with a slowed processor |
| Two measuring browsers at once | every timing of both invalid; the reference workload drifted 40 % | one browser; a lock file between agents |
| An uncapped figure set against one at the display's rate | "the night scene costs twice the day scene" (22.5 ms uncapped against 41 ms); held to the display they were 36 and 39 ms | compare inside one mode |
| A light page run with frames uncapped | the page hung: frames were queued faster than the GPU process drained them | drained frames |
| A drained frame time read as the frame interval | "21 ms a frame, so 47 fps at best" for a page that held 60 | drained time prices differences; the rate comes from a run at the display's rate |
| GPU utilisation read as GPU work | "91 % busy at 41 ms a frame: 38 ms of GPU work, GPU-bound" for a frame that needed 9 ms; the GPU sat in its lowest clock state | read the clock state or the power draw beside the counter |
| A measuring browser beside the user's own test | the user's window at 40 frames a second while the run beside it read 60: both figures wrong, and the user judged the game on those minutes | never measure while the user is testing; their window is the instrument, record it |
| Your own test suite, build or smoke run beside a measurement | a "clean" figure whose quartiles were five times wider than its repeat's | while a measurement runs or waits to start, nothing else of yours runs |
| Measuring in another power mode than the user's | an evening of figures taken on mains, 50 to 75 frames a second, for a complaint of 20 to 30 that was made on battery with the system's low-power mode on | read the power log for the time of the complaint before the first measurement; record source and mode with every figure; keep two baselines |
| A test build without the game's backend | a clean lab figure for a game that froze for an eighth of a second at every finish line: the long frame began in the page's own handling of its server call, and the test server had no backend, so that code never ran | measure one session with the backend, or record the user's own (`symptoms.md` B); say in the conditions line when the backend was absent |
| A library function's self time taken as a finding about that function | a profile gave one library function 3.4 ms a frame; the same list charged the bookkeeping of a single full-screen quad 43 µs a pass, a hundred times what that code can cost: inlined code is charged to its innermost function | charge every sample to the nearest application function above it (`byCaller`); name a library function only with a call count beside it |
| A guard that checks the wrong thing | a job that had to stay on the test backend compared host names; the test and the live project answered at one address and differed only by key, so the guard stopped a correct run after an hour in the queue | guard on the thing that really differs, read from what the page is served; try the guard once against the real environment before the job is left to run unattended |
| The scenario's address taken for what the page shows | an evening of "car A" figures taken with car B: the address named a key the page did not know, and it fell back to the default without a word. And from the other side: a scene's address named no object at all, so days of figures for "the player's own object" described the page's default, an object the project keeps out of its tests | read back from the page what it really loaded (ids, sizes, counts, quality) and print it beside every figure; name every input of a scene; look at one still before a series runs |
| A summary of "the seconds after the event" made from the frames that end in them | a 9 s freeze that began 0.1 s after a click reported as "longest frame 50 ms in the 4 s after it": the frame that ended it lay outside the window | a gap belongs to the moment it begins; print how many frames the window holds beside rate × length |
| A repeat counted as a miss by a tool that could not have seen a hit | "seen once, not reproduced twice" for a freeze that came every time: the repeats sampled half a second of frames every five | before a repeat counts, ask what the tool would have shown had the event happened |
| A hot line in a renderer's profile taken for a cost | "one loop is 17 ms of the frame", then "the main thread waits inside WebGL calls there"; counted in the page the loop took 0.06 ms a frame, and with the calls wrapped they were 6 % of the busy time | a hot line is a question: inclusive times, wrapped calls, or a count and a timer in the page |
| A census of the scene taken for a census of the frame | "four fifths of the triangles are the parked props" for a view in which the player's own object made 961 of 1 330 draw calls | count what a frame draws, by hiding one part at a time; a scene before culling says what could be drawn |
| A drained GPU-side time read as the GPU's cost | "the graphics side is the larger half of the frame" (15.6 ms against 11.6 ms of main thread), which withdrew a correct reading that the page was bound by the main thread. The drained series had put the GPU in its lowest clock state; at the top clock the same work was about a quarter | log the clock beside every drained series. The split's main-thread half stands; its GPU half follows the clock. Which side binds comes from the page as it runs: the capacity in use |
| A drained series taken for a series at the top clock | "the GPU never idles between drained frames, so its clock stays at its highest", written into this page from reasoning and never checked: with the clock logged, a drained series was in the lowest state within a second | a sentence about the hardware's behaviour is a measurement to take, not a deduction to write down |
| A probe that could not see the cost | a per-draw blame summed 3 799 draws to 24 ms beside a freeze of 10 s: it closed each draw with a call that only flushes in that browser | a blame carries its own check: its parts must add up to the thing it explains |
| Two page loads compared at two views | "four samples cost 20 ms more than two" from two loads that had stopped a moving scene at different places (732 draw calls against 795) while another job used the GPU | before two times are compared the counts must agree (draw calls, triangles) and so must the conditions; a moving scene needs a fixed pose |
| An exotic cause for what a partial fix left behind | half of a freeze remained after a warm-up and was put down to variants made by other passes; it was the objects the warm-up had skipped | when a fix covers part of a set, measure the skipped part first |
| The size of an upload taken for its cost | a plan to skip a texture that was uploaded again every other frame, 2 MB at a time; with the uploads dropped in alternate stretches neither side of the frame moved | drop the work for a stretch before you build a way to skip it; megabytes are not milliseconds |
| A profile's time shares taken while something else used the GPU | "uniform uploads are 30 % of the main thread" from a profile without hooks, taken beside other browser jobs; a filter that dropped four fifths of those calls gained nothing | profile with the GPU to yourself; confirm by switching the suspect off, with a never-installed state beside off and on |
| Start-up work that grew with the content, not with the code | half a second of every page start once the catalogue had grown eightfold: a lookup walked the full list for each label it formatted. No line of it had changed, so nobody had profiled it again | profile the start again when the content grows; under the list fills, read small helpers by total time, not by self time |
| A scene change filed under loading | start-up work counted as paid once a session, on a page that reloads at every change of scene: the player paid it every few minutes | find out what a scene change reloads; what is paid again at each change belongs with the hitches, with its count per session |
| An outer function's inclusive time read as a description of the work | "repainting the badges is half of the build", and a cache of the painted textures was planned; by function the time was mesh surgery (cutting, flattening, re-fitting geometry) and the painting a tenth of it | an inclusive time says where to look; read the functions under it before a fix is named |
| A count a frame taken while the scene was still building | "178 kB of new vertex data in every frame", and a search for the object that uploads itself again; the loader was still at work, and the count was zero once it had finished | a count a frame is a standing count only when it repeats: take it twice, some seconds apart |
| Two page loads compared pixel by pixel while a texture is drawn with a random source | thousands of differing pixels between two loads of one build on a close-up (a procedural grain made with `Math.random`), read at first as the change's effect | pin the random source before the application loads, or compare inside one page through a run-time switch |
| The settled best case timed as the game | 100 to 120 frames a second on a warmed scene with a rolling start, reported while the user had freezes of 8 to 12 s and 30 to 70 frames a second: their first two minutes (a new page, the menu scene, the slow drive out of it, another vehicle, another quality level) were in no timed row | build the scenario list from the user's own session, in their order; the settled scene is one row of it, and every timed scene gets a first-visit row |
| A callback that grew with the resolution read as "the main thread waits for the GPU" | a finding written down and sent on; then the counts a frame turned out equal at both resolutions, a trace showed the callback's wall time equal to its thread time, and a fixed loop of arithmetic took between 156 and 298 µs within one minute on that machine | wall against thread time from a trace (`waits.mjs`) names waiting; a fixed-work meter beside the figures (`--meter`) names a thread that merely ran slower; until one of them has spoken it is a hypothesis |
| Quality levels profiled one after another, the dearest first | "the high level costs 3 ms more of main thread": every function was slower by the same factor, code that never calls the browser included; the first profile had been taken while the machine was busiest | a slowdown spread evenly over unrelated functions is the thread, not the work: alternate the order, repeat, carry the meter |
| Fewer calls counted as time saved | a filter that removed two thirds of the uniform calls and 85 % of their bytes: 0.15 ms less on the GPU process's main thread, 0.16 ms more on the page for the compares | time the thread that pays, and there are two: the page's and the GPU process's (`waits.mjs` gives both a frame); in that case the time followed the draws, not the uniform traffic |
| Cold runs that left their work behind | the operating system's shader cache at 6.5 GB on a disk that was running full: every salted run had left a complete set of compiled programs in a cache that the user's own browser shares | count your salted runs, keep them for the proofs that need them, and say what they leave behind and where |
| A check that had started a minute before the user sat down | the user's first 40 seconds in the window, the ones with the freezes, recorded beside a background browser of ours | a rule that stops new jobs does not stop running ones: keep background runs short while the user may come back, and mark every interval they overlap |

## 8 The claim line

Every number in a report carries its conditions, in one line next to it or once per table:

```
steady-drive: p50 12.4 ms, p99 19.8 ms, 1 % low 48 fps, no stall over 50 ms
(median of 3 warm runs; 1728 x 1000 at ratio 2; real window, 120 Hz; Apple M3 Max GPU;
production build; vsync on; machine otherwise idle, reference drift 2 %)
```

If a condition was not met, the line says so: "busy machine: counts only", "software renderer", "emulated 4 × CPU slowdown". A number without its conditions is not a result.
