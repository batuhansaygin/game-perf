# game-perf

**More frames, same picture.** An agent skill that finds out why a game or real-time app runs slowly or stutters, and makes it faster without changing how it looks.

It is a method plus four small tools. The method is the point: most wasted performance work comes from fixing something nobody measured, from numbers taken under the wrong conditions, or from "optimisations" that quietly lowered the quality.

[Türkçe](README.tr.md)

## What it holds you to

1. **What the player sees is the ground truth.** If they report 25 fps and the tool measures 70, the tool is measuring the wrong thing. The complaint is reproduced before anything is changed.
2. **The picture is not traded for speed.** By default only lossless changes are applied, and each is proven: the image is compared with the unchanged build and must stay inside that build's own noise. Anything that changes the picture (lower resolution, weaker shadows, fewer effects) is an offer with a measured gain and side-by-side pictures, never applied silently.
3. **A number says how it was taken.** Real GPU or software renderer, which build, which scene, cold or warm, how many runs, what else the machine was doing.
4. **One change, one switch, one proof.** Every optimisation sits behind a switch, is measured off against on, has its picture checked, and is kept or reverted.

## What is in the box

| Path | What |
|---|---|
| `skills/game-perf/SKILL.md` | The workflow: reproduce, check conditions, baseline, classify, rank, fix one at a time, guard and report |
| `skills/game-perf/references/` | The measuring and proof protocol, decision trees per symptom, fix families with their class (lossless, near-lossless, lossy), and one page per platform |
| `skills/game-perf/scripts/env.mjs` | Can timings on this machine be trusted right now? |
| `skills/game-perf/scripts/probe.mjs` | Runs a scenario in a real Chromium browser over the DevTools Protocol: frame times, stalls and what happened inside each, WebGL counters, pictures, cost of one scene part at a time |
| `skills/game-perf/scripts/waits.mjs` | Reads a browser trace: did the main thread compute or was it off the processor inside its frame callbacks, and what the browser's GPU process spent on the page's commands |
| `skills/game-perf/scripts/compare.mjs` | Frame-time statistics from any source (browser, engine CSV, device dump), A/B verdicts that do not call noise a gain, count budgets for CI |
| `skills/game-perf/scripts/parity.mjs` | Proves that pictures did not change, against the noise of the unchanged build |

The scripts are plain Node.js with no dependencies. There is nothing to install.

## Install

**Claude Code, as a plugin**

```
/plugin marketplace add batuhansaygin/game-perf
/plugin install game-perf@game-perf
```

**Any agent that reads skills** (Claude Code, Claude.ai, others): copy the folder `skills/game-perf` into your skills directory, for example `~/.claude/skills/game-perf` for yourself or `.claude/skills/game-perf` inside a project.

Requirements for the scripts: Node.js 22 or newer and a Chromium-based browser (Chrome, Edge, or the Chromium inside Electron).

## Use

Describe the symptom; the skill starts by itself:

- "The game drops to 20 fps in the city scene. Find out why."
- "It stutters for a second every time a new enemy type appears."
- "Make this run on an office laptop without touching the look."
- "Set a performance budget and check it in CI."

Three modes: **audit** (measure and rank, no source changes), **fix** (audit, then one proven change at a time), **guard** (a count budget that fails a build when it regresses).

The tools also work on their own:

```
node skills/game-perf/scripts/env.mjs --headed
node skills/game-perf/scripts/probe.mjs --headed --url http://localhost:5173/ --duration 20 --raw --out base.json
node skills/game-perf/scripts/compare.mjs ab --a off1.json off2.json --b on1.json on2.json
node skills/game-perf/scripts/parity.mjs check --a before/ --a2 before-again/ --b after/
```

Every flag and output field is described in `skills/game-perf/references/tools.md`.

## How far it is proven

Version 0.1.1. Read this table before you rely on a page.

| Target | State |
|---|---|
| Web, three.js on Chrome (macOS, Apple GPU) | Used in a real audit of a large three.js application. The protocol and the list of measuring mistakes come from that work. |
| Web, raw WebGL2 | Covered by the test fixtures: seeded pages with a known number of draw calls, programs, uploads and a known stall. |
| Web, WebGPU | Frame times and stalls are recorded. GPU counters are WebGL only for now. |
| Babylon.js, PlayCanvas, PixiJS, Phaser, Unity and Godot web exports | Reference page written from the engines' documentation. The probe works on any page; the engine-specific advice has not been used on a real project yet. |
| Electron, WebView2, Android Chrome | Reached through `--attach`. Attaching is tested against desktop Chrome only. |
| Unity, Unreal, Godot (native), Android and iOS apps | Reference pages written from official documentation, with the sources listed in `docs/sources/`. No probe: the engine's own profiler exports frame times and screenshots for `compare.mjs` and `parity.mjs`. Not field-tested. |
| iOS Safari | Does not speak the DevTools Protocol. The mobile page describes the other route. |
| The skill as a whole | An eval suite in `evals/`: 16 trigger cases and 14 outcome cases with one planted cause each. Run once per case so far: the trigger cases all behaved as expected; in the outcome cases an agent with the skill passed 0.91 of the weighted graders, one without it 0.74, and after two corrections to the skill's text the five weakest cases passed in full. A round with three runs per case has not been run, and no case drives a live browser: the suite tests the diagnosis and the plan, not a measured speed-up (`evals/README.md`). |

Timings in CI run on a software renderer, so the tests check counts there, not milliseconds. That is the skill's own rule.

## Limits

- It cannot make a weak GPU strong. When lossless changes are not enough, it says so and offers a separate lower quality tier.
- Emulation on a strong machine (CPU throttling, device sizes) is labelled as emulation. One capture from a real weak device outweighs it.
- It does not ship a change whose gain nobody measured.

## Develop

```
npm test
```

Node 22 or newer. Tests that need a browser are skipped when none is found; set `GAMEPERF_REQUIRE_BROWSER=1` to make that a failure, as CI does.

## License

MIT. See [LICENSE](LICENSE). Security reports: [SECURITY.md](SECURITY.md).
