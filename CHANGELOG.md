# Changelog

## 0.1.5 (2026-12-31)

- **`env.mjs` and `probe.mjs` read heat on Apple silicon**: earlier versions read only the processor speed limit of `pmset -g therm`, which that hardware never reports, so a machine under heavy thermal pressure passed as clean. The new field `power.thermalPressure` is the system's own level (nominal, moderate, heavy, trapping, sleeping); from heavy up the verdict falls to `interleaved-only`, and a level that changed during a run is a warning. On Linux a processor held below its maximum frequency shows as `power.frequencyCapped`, whatever its cause (from the kernel's documentation, not field-tested).
- **`probe.mjs` judges a run by the worse of its two power readings**: a run that ended on battery, in low-power mode or under heavy thermal pressure kept the verdict of its start.
- **Symptoms**: "was the machine under thermal pressure, and whose heat was it" as a first question beside the power mode (A.0b), with the commands for the level and its history; the margin of a frame (its flat-out time against the refresh interval), and why a quality level without margin on the developer's machine has none anywhere; a session's long frames grouped by the script that started them before a fix is chosen; a build whose time budget is smaller than its longest step.
- **Proof protocol**: the thermal level beside every figure; every figure about a first sight names the state of the system's shader cache (two plain runs of one page need not find the same cache); five more mistakes that have fooled people: the check that could not see heat, heat of your own making, a long run at another setting than the one named, a measuring browser that never closed, a first-sight freeze told as the everyday cost.

## 0.1.4 (2026-12-31)

- **New tool, `waits.mjs`**: reads a trace of the probe and gives, per frame, the wall time of the page's frame callbacks against the time their thread really ran, the slices that hold the difference, and the processor time the browser's GPU process spent on the page's commands. For the question a CPU profile cannot settle: a callback that got longer without more script.
- **Probe, `--meter`**: one fixed loop timed every fourth frame shows how steady the speed of the main thread itself was (`frames.meterUs`); a spread above 1.25 marks the phase's main-thread milliseconds as not comparable.
- **Method**: the scenarios are taken from what the user does, in their order (the page that opens, the first change of scene, a change of quality level, the slow pass through the densest place); a settled, repeated scene alone is the best case, which nobody meets first.
- **Symptoms**: "every quality level feels the same" as a finding of its own (what a level changes against what the scene's cost is made of); a build that runs in slices sized only against freezing, with the frame rate while it works; a census also finds what should not be drawn at all; a second reading of "the settings change little".
- **Proof protocol**: the ceiling of a candidate, measured before the exact fix is built; nine more mistakes that have fooled people (the settled best case timed as the game; a callback that grew with the resolution read as waiting for the GPU; quality levels profiled one after another; fewer calls counted as time saved; cold runs that left their work behind; a check that was running when the user sat down; an inclusive time read as a description of the work; a count taken while the scene was still building; two page loads compared while a texture is drawn with a random source).

## 0.1.3 (2026-12-31)

- **Correction, proof protocol**: a drained series does not run at the GPU's top clock. Earlier versions said that the GPU never idles between drained frames and so keeps its highest clock; with the clock logged beside a series, the GPU was in its lowest state within a second, because the main thread's part of a serial frame is idle time for the GPU. A drained GPU-side time is therefore a low-clock time (several times the work's time at the top clock), the split of a drained frame says how much main-thread work a frame holds and not which side binds the frame rate, and the row of 0.1.2 that taught the opposite ("a callback's duration read as main-thread work", with a GPU side that was "the longer half") is replaced by the mistake it was.
- **Symptoms**: the paced page, with its mechanism measured: one call a frame that waits for the GPU took a page from 60 to 25 frames a second within a second, with the GPU at a quarter of its clock, and back within a second of removing it. What to count (the blocking queries of a steady phase must be zero), what cures it, and that a busy GPU at a low clock on a page that holds its rate is the resting state.
- **Method**: "GPU near 100 % busy" means GPU-bound only at the top clock.
- **Proof protocol**: a third state for changes that sit in front of a hot path (never installed, beside off and on); a profile without hooks also books waiting on the commonest calls while anything else uses the GPU; four more mistakes that have fooled people (the size of an upload taken for its cost, time shares from a profile on a shared GPU, start-up work that grew with the content and not with the code, a scene change filed under loading).
- **Symptoms**: start-up work that grows with the content; a change of scene that reloads the page pays the start again.

## 0.1.2 (2026-12-31)

- **Proof protocol**: a drained frame split into the main thread's own work and the graphics side (time the frame function's return as well as the read after it); a sampling profile's hot line is a question, not a cost (inclusive times of outer functions, wrapped native calls, or a count and a timer in the page); what `scriptMs` and a callback's duration cannot say.
- **Proof protocol**: which draws pay for a freeze with an idle main thread (a synchronous round trip after each draw for a few frames, grouped by program, vertex layout and state, with the sum checked against the gap).
- **Proof protocol**: how far the graphics process is behind the page (a fence at the start of every frame and after every hand-over, polled without waiting; a free main thread with no frame is back-pressure; ready means linked, not built); cold and warm for whatever loads during play, not only for the first screen.
- **Proof protocol**: nine more mistakes that have fooled people: a changed sample count or format of the scene's target (seconds without a frame, no program linked, no script), a summary of "the seconds after the event" made from frames that end in them, a repeat counted as a miss by a tool that could not have seen a hit, a hot profile line taken for a cost, a census of the scene taken for a census of the frame, a callback's duration read as main-thread work, a probe that could not see the cost, two page loads compared at two views, an exotic cause for what a partial fix left behind; and the row about a scenario's address gains its other side (an input that was never named).
- **Symptoms**: a freeze of seconds right after a quality switch with nothing linked and nothing running: pipelines per render-target configuration, and the two ways out with what each costs (one configuration for the session changes one level's edges; building the other configuration first keeps the picture and trades the freeze for stutter).
- **Fixes**: warming where pipelines depend on the target's configuration, by drawing and not by compiling, also for objects that arrive during play.

## 0.1.1 (2026-12-31)

- **Evals** (`evals/`): 16 trigger cases and 14 outcome cases for `claude plugin eval`, each outcome case a small project with one planted cause, one tempting distractor and hand-written measurement files; the results of the first rounds are in `evals/README.md`.

- **Symptoms**: the browser's own energy saver beside the system's power modes; hitches that come at the same place in the game every time (the page's own handling of a server call, which a test build without the backend never runs); how to record the user's own session with long-animation-frame entries.
- **Proof protocol**: two more mistakes that have fooled people: a test build without the game's backend, and a scenario address that falls back to a default without a word.
- **Web page**: how to switch Chrome's Energy Saver for a test.
- **Symptoms**: the main-thread step reads a CPU profile by calling function as well as by self time.
- **three.js page**: the shadow pass walks the whole root it is given, every time it is drawn.
- **Proof protocol**: two more mistakes: a library function's self time read as a finding, and a guard that checks the wrong thing.
- **Report**: a short form for when the cause is not established (no change plan before a cost is measured in the user's state); every proof written out in words; the length follows what is established.
- **Tools**: the profile summary of `probe.mjs --cpu-profile` gains `byCaller` (each sample charged to the nearest application function above it; `--cpu-app <regex>` says what application code is); the probe reads the power source and mode again at the end of a run and warns when they changed.

## 0.1.0 (2026-12-30)

First public version.

- **Method** (`skills/game-perf/SKILL.md`): agree what must not change, check the measuring conditions, take a baseline, classify the problem, rank the causes by measured cost, make one change behind one switch with proof of the gain and of the unchanged picture, then guard and report. Three modes: `audit`, `fix`, `guard`.
- **References**: proof protocol, symptoms, fixes, report template, tools; engine pages for three.js, raw WebGL2 and WebGPU, other web engines, desktop wrappers, Unity, Unreal, Godot and mobile.
- **Tools** (Node.js 22 or newer, no dependencies): `env.mjs`, `probe.mjs`, `compare.mjs`, `parity.mjs`, and the in-page recorder `hooks.js`.
- **Tests**: `npm test`. Continuous integration runs them on a software renderer, where only counts are checked and never timings.
- **How far it is proven**: used in the field on one three.js application in Chrome on macOS. The pages for the other engines are written from their documentation and have not been used on a real project yet. The README's status table says which is which.
