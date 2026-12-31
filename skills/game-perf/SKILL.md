---
name: game-perf
description: Measure, diagnose and fix low frame rate, stutter, hitches, freezes and long load times in games and real-time 3D or 2D apps (browser games on three.js, WebGL, WebGPU, Babylon.js, PlayCanvas, PixiJS or Phaser; Electron and Tauri; Unity, Unreal and Godot; Android and iOS) without changing how the game looks. Use it whenever the user says a game is slow, laggy, choppy, janky, stuttering, freezing, dropping frames or has low FPS, asks to optimise rendering or performance, to profile draw calls, shaders, GPU or memory, to make it run on weak PCs, laptops or phones, or to set a performance budget, even when they only describe the symptom. Every change is measured before and after and proven not to alter the picture; quality cuts are offered, never applied silently.
license: MIT
compatibility: The bundled scripts need Node.js 22 or newer and a Chromium-based browser (web, Electron and Android Chrome targets). For native engines the scripts read frame times and screenshots exported by the engine's own tools.
metadata:
  version: "0.1.4"
---

# game-perf: more frames, same picture

Find out why a game or real-time app runs slowly or stutters, and make it faster without changing how it looks. The skill is a method plus four small tools. The method matters more than any single optimisation: most wasted performance work comes from fixing something nobody measured, from numbers taken under the wrong conditions, or from "optimisations" that quietly lowered the quality.

## The contract

Four rules hold for the whole job. They are why the user can trust the result.

1. **What the user sees is the ground truth.** If they report 25 fps and you measure 70, your measurement is the wrong one: another window size, a headless browser, another build, another scene, a 60 Hz cap against their 120 Hz display. Reproduce their number before anything else. Never explain a complaint away with "the machine was busy" or "it is fast here".
2. **The picture is not yours to trade.** By default apply only *lossless* changes: the image stays the same within the noise of the unchanged build, and you prove it. A *near-lossless* change (differences only where the eye cannot resolve them) or a *lossy* one (visible quality for speed) is an offer to the user, with the measured gain and side-by-side pictures. Lower resolution or pixel ratio, weaker antialiasing, shadows, draw distance or LOD bias, smaller textures, fewer effects or lights, a frame-rate cap: all lossy, however common the advice.
3. **A number is a claim, so say how it was taken.** Real GPU or software renderer, which build, which scene, cold or warm, how many runs, what else the machine was doing. One run proves nothing. Under poor conditions compare counts (draw calls, shader programs, bytes uploaded) or interleave both states in one session instead of quoting milliseconds.
4. **One change, one switch, one proof.** Each optimisation sits behind a switch, is measured off against on, has its picture proven equal, is kept or reverted, and is written down. A batch of changes cannot be attributed and cannot be partly reverted.

## Pick the mode

| The user wants | Mode | Steps |
|---|---|---|
| to know why it is slow; an analysis; a profile | **audit** | 1 to 5, no source changes |
| it fixed, optimised, playable on weak machines | **fix** | 1 to 7 |
| regressions prevented; a budget; a CI check | **guard** | 3, then 7 |

## Tools

Five scripts in `scripts/` next to this file (in Claude Code: `${CLAUDE_SKILL_DIR}/scripts/`). Node 22+, nothing to install.

| Tool | Use |
|---|---|
| `env.mjs` | Can timings on this machine be trusted right now? |
| `probe.mjs` | Run a scenario in a real browser (or attach to Electron, WebView2, Android Chrome) and record frames, stalls and their causes, GPU counters, pictures. |
| `waits.mjs` | Read a trace of the probe: inside its frame callbacks, did the main thread run or was it off the processor, and how much processor time did the browser's GPU process spend on the page's commands. |
| `compare.mjs` | Frame-time statistics from any source; A/B verdicts that do not call noise a gain; count budgets. |
| `parity.mjs` | Prove that pictures did not change, against the noise of the unchanged build. |

Flags and output fields: `references/tools.md`. Read it before the first run. For a native engine there is no probe: use the engine's own profiler as its page in `references/` describes, export per-frame times for `compare.mjs` and screenshots for `parity.mjs`.

## Workflow

### 1. Learn the game, then reproduce the complaint

Read the project before measuring: engine and version, how it is built and run, where the frame loop and the renderer set-up live, which quality settings and automatic quality steps exist, and what earlier measurements, performance notes or scripts the repository already holds. Reuse measured facts; do not repeat a measurement someone already made well.

Pin the complaint down: where (scene, camera), when (always, in the first seconds, after minutes, on a certain action), on what (device, GPU, browser, window size, refresh rate, whether the machine was on battery or on mains and in which power mode at that moment, and how hot it was: `references/symptoms.md` A.0 and A.0b), and which build. Take what you can from the conversation and the repository and ask only for what cannot be found. If nobody can answer, measure under a stated assumption.

Then reproduce it the way the user runs it. For the web that means a real window of their size on the URL they open:

```
node scripts/probe.mjs --headed --size 1728x1000 --url http://localhost:5173/ --duration 20 --raw --out base-user.json
```

If your number disagrees with theirs, close the gap first. The usual differences: headless against a real window, the display's refresh rate, window size and pixel ratio, the power mode (a laptop on battery in its low-power mode is another machine than the same laptop on mains: `references/symptoms.md` A.0), a dev server against a release build, features that are on in one build only, browser and extensions, the scene, the hardware. When the machine is out of reach (a player's weak laptop, a phone), get a capture from it with `hooks.js` on its own (`references/tools.md`, last section).

Measurements that someone hands you get the same check: if they were taken in another state than the complaint (another power mode, window, build or machine), they neither reproduce nor explain it. Then no cause is established. Say so, name the run that settles it and stop there: no change plan and no quality offers before a cost is measured in the user's state (`references/report-template.md`, "When the cause is not established").

End this step with two to five named scenarios that cover the complaint: the steady scene, the moment that hitches, the first visit, the heaviest case. Take them from what the user does, in their order (the page that opens, the first change of scene, a change of quality level, the slow pass through the densest place); a settled, repeated scene alone is the best case, which nobody meets first. They stay fixed for the whole job, because numbers from different scenarios cannot be compared.

### 2. Check the measuring conditions

```
node scripts/env.mjs --headed
```

`verdict.timing` decides what you may claim: `ok` (timings of separate runs may be compared), `interleaved-only` (counts and interleaved A/B only), `counts-only` (software renderer or a loaded machine: milliseconds mean nothing). The verdict is about your measuring conditions. It is never the explanation of the user's complaint.

Also make sure that you measure a release-like build, that the game's own automatic quality is pinned and its level written down (otherwise it will absorb your gain or hide your regression), and that the window is visible and focused: browsers and engines throttle hidden and background windows. More in `references/proof-protocol.md`, section 1.

### 3. Baseline

Per scenario: three warm runs, and two cold runs when the first visit is part of the complaint (`--cold`; a fresh profile alone is not cold, because the operating system keeps compiled shaders). Keep the raw intervals (`--raw`). One run with `--gl full` for counts, and `--three` for a census of a three.js scene.

Record the frame-time distribution (p50, p95, p99, 1 % low), the stalls (how many over 50, 100 and 250 ms, the longest, the frozen total, what happened inside each) and the counts. An average frame rate hides everything that matters: a game at "60 fps" with a 300 ms stall every ten seconds is a game that stutters.

Capture the pictures that must not change: three to eight scenes, among them the heaviest view, a close view of the main object, a far view, a dark scene, and one with the UI. Freeze the game for each (`--freeze`) and capture the set twice from the unchanged build. `parity.mjs check` on those two sets gives the noise floor. Run `parity.mjs mutate` once to see the check fail: a check that cannot fail proves nothing.

### 4. Classify and locate

Decide which problem this is; each has its own decision tree in `references/symptoms.md`:

- **steady low frame rate**: every frame is slow;
- **hitches**: most frames are fine, some take 50 ms to seconds;
- **load and first frames**: slow start, freezes in the first seconds of a scene;
- **worse over time**: leaks, growing buffers, heat;
- **uneven pacing**: the counter looks fine and it still feels choppy;
- **only on weak hardware**.

Then find where the time goes. CPU or GPU: read the GPU's own load and its clock first (the operating system's counters, `references/proof-protocol.md` section 5). A frame rate under the display's rate with the GPU near 100 % busy at its top clock is GPU-bound; with the GPU half idle the limit is the main thread or the browser. A laptop or phone GPU that has lowered its clock reads busy with most of its capacity unused: busy at a low clock is not a limit, and a low rate there means something in each frame waits for the GPU (`references/symptoms.md` A 1b). `frames.scriptMs` does not settle it alone: a short `scriptMs` with long frames points at the GPU, the browser's GPU process or the compositor, but a long `scriptMs` beside a busy GPU is mostly the main thread waiting inside graphics calls. Shrinking the render resolution for a moment, as a test and never as a fix, tells fill cost from everything else. Which part: `--ablate` hides one part of the scene at a time in interleaved slices and gives its cost in milliseconds, draw calls and triangles. Which code: `--cpu-profile`, read by calling function as well as by self time (`references/symptoms.md` A3). For hitches read `stalls.list[].causes`: a program linked during a draw call, a blocking GL query, an upload, a long task with its script, a heap drop.

The result is a table of costs you measured. A cause without a measurement is a hypothesis; write it down as one.

### 5. Rank and plan

Order the findings by measured cost. A measured cost is also a ceiling: if hiding all trees saves 1.5 ms, no tree optimisation can save more, so do not spend a day on one. For each finding choose the fix family (`references/fixes.md`, then the engine's page) and label it lossless, near-lossless or lossy. Plan the lossless ones, largest first. List the near-lossless and lossy ones as offers with their expected gain. Say what you will not do and why.

In audit mode stop here and report (step 7's report without the changes).

### 6. Fix: one at a time

For each planned fix:

1. Add a switch (a constant, a flag, a debug setting) with the old behaviour as "off". Off must behave exactly as before.
2. Make the smallest change that removes the measured cost.
3. Measure off against on in the scenario that showed the cost: separate runs in the order off, on, on, off (`compare.mjs ab`), or interleaved in one page (`--ab-off`, `--ab-on`) when the switch can flip at run time or the machine is busy. If both states sit at the display's refresh interval, the gain is hidden: use `--uncapped`, drained frames (`references/proof-protocol.md` section 5) or counts. Say which of these a figure comes from, and never set a figure of one kind against a figure of another.
4. Prove the picture: capture the parity scenes with the switch on and run `parity.mjs check`. If a scene is `changed`, look at the heat map. Either the fix has a bug, or it is not lossless and becomes an offer. Never raise a threshold to make a check pass.
5. Check the other scenarios and the other costs: load time, memory, the first seconds. A fix that moves work elsewhere (shaders warmed behind the loading screen make loading longer) has a price, and the report states it.
6. Keep it if the gain is outside the noise and the picture is within it; otherwise revert. Write one line: what, where, off and on numbers, parity verdict, price.

Run the project's own tests as usual. Physics, game logic and saved data are not to change as a side effect.

### 7. Guard and report

Write a budget from the final baseline (`compare.mjs budget --write`) and wire `compare.mjs budget` into the project's checks. Budget counts, not milliseconds: counts hold on any machine, including CI on a software renderer.

Report with `references/report-template.md`: the verdict in plain words, the conditions, baseline and result, each change with its numbers and its picture proof, what was not done and why, the offers, what still costs the most, and how to run it all again. Keep it as short as what is established allows, and write each proof out in words: how many runs in which order for a gain, and for the picture that the change differs from the unchanged build by no more than two captures of the unchanged build differ from each other.

## Your machine is not the player's machine

A development machine is usually far stronger than the hardware the game is played on. A scene that runs at 70 fps here can be unplayable on an office laptop with integrated graphics, and a fix that saves 1 ms here may be the difference between 20 and 30 fps there.

- State the hardware of every number. Counts transfer between machines; milliseconds do not.
- Ask what the players use, or assume the modest case: integrated graphics, 8 GB of memory, a 1366 x 768 or 1920 x 1080 display, a mid-range phone.
- `--cpu-throttle` approximates a slower CPU. Nothing on a strong machine approximates a weak GPU, limited memory or heat. Label emulation as emulation.
- Your own jobs heat the machine you measure on. A laptop that runs your tests, builds and browsers beside the game is under thermal pressure for hours, and a frame without margin falls to half its rate there. Read the level with every figure and for the times the user complained (`references/symptoms.md` A.0b); a strong machine made hot is the nearest thing to a weak one that you have, so a level that only holds its rate cool has no margin for anybody.
- Real numbers from weak devices come from `hooks.js` captures made on them. One capture from a real weak machine outweighs any amount of emulation.
- If the game cannot reach a playable rate on weak hardware with lossless changes alone, say so plainly and offer a separate lower tier that leaves the full-quality tier untouched. Detect the hardware honestly, and never move a capable machine to the lower tier silently.

## When you cannot measure

No browser, no engine on this machine, a build you cannot run: say so at once. Then do what is still honest: read the code for the known causes of the reported symptom and list them as unmeasured hypotheses, give the user the exact capture to make (a `hooks.js` capture, a profiler export, a frame-time CSV, two screenshots), and analyse what they send back. Do not ship a change whose gain nobody measured.

## Reference map

| Read | When |
|---|---|
| `references/tools.md` | Before the first run; for any flag or output field |
| `references/proof-protocol.md` | Before quoting a number or a picture verdict: conditions, cold and warm, A/B order, picture proof, known measuring mistakes |
| `references/symptoms.md` | Step 4: decision tree for the symptom |
| `references/fixes.md` | Step 5: fix families and their class |
| `references/web-threejs.md`, `web-webgl-webgpu.md`, `web-engines.md` | Web games: three.js; raw WebGL2 / WebGPU and the browser; Babylon.js, PlayCanvas, PixiJS, Phaser, Unity and Godot web exports |
| `references/desktop-wrappers.md` | Electron, Tauri, NW.js |
| `references/unity.md`, `unreal.md`, `godot.md` | Native engines: their profilers, how to export frame times and screenshots, engine-specific causes and fixes |
| `references/mobile.md` | Phones and tablets: device tools, heat, tile-based GPUs |
| `references/report-template.md` | Step 7 |
