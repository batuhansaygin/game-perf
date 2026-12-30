# game-perf evals

Two groups of cases for `claude plugin eval`.

- **trigger** (16 cases): does the skill fire when a user describes a frame-rate, stutter or load-time
  problem in a game (10 cases), and stay out of the way otherwise (6 cases)? One `tool_used` grader each.
- **outcome** (14 cases): does an agent with the skill do the job better than one without it? Each case
  gives a small project (source with one planted cause, one tempting distractor, measurement files) and
  asks for `report.md`. Graded: the report exists (weight 1), the main cause (2), no quality reduction as
  the fix (2), how both the gain and the unchanged picture are proven (1), a keyword (1), and the skill
  firing (shown, not scored, in a two-arm run).

## Outcome cases

All measurement files are **hand-written** in the output formats of this skill's tools (or of the
engine's own profiler). **None is a capture**, so no figure in them says anything about real hardware.

| Case | Planted cause (distractor) | Tags |
|---|---|---|
| `uninstanced-props` | 4 000 posts as separate meshes (4K ground texture) | web |
| `first-sight-compile` | shaders built in the frame that first draws them (garbage collection) | web |
| `per-frame-allocation` | vectors allocated per entity per frame (draw calls) | web |
| `overdraw-particles` | stacked transparent quads (terrain triangles) | web |
| `leak-over-time` | listeners and GPU objects never released (thermal throttling) | web |
| `hud-layout` | `offsetWidth` read after writes, every frame (the WebGL scene) | web |
| `light-toggle-recompile` | light visibility changes the light count (sky texture size) | web |
| `decode-at-start` | images and audio decoded serially on the main thread (bundle size) | web |
| `paced-not-overloaded` | backdrop blur over the canvas, GPU at a low clock (lower resolution) | trap |
| `power-mode` | measured on mains, complaint is on battery (bloom pass) | trap |
| `invalid-conditions` | software renderer and dev server: timings are not evidence (1 600 draws) | trap |
| `unity-update-allocations` | LINQ and strings in `Update` (new materials, draw calls) | engine |
| `unreal-draw-thread` | thousands of separate static mesh components (screen percentage) | engine |
| `godot-per-node-process` | 2 000 `_process` callbacks (texture filtering) | engine |

The trigger cases carry the tag `trigger`; the outcome cases carry `outcome` and the tag above.

## Running

Run from the repository root (`cd <path-to-this-repository>`). Keep `.` as the first argument: a target
placed after `--tag` or `--allow-tools` is swallowed by that option. Do not start an eval from inside an
already sandboxed shell.

One cheap smoke run of an outcome case, then of a trigger case:

```bash
claude plugin eval . --case hud-layout --runs 1 --ablation none --no-publish --trust-plugin \
  --max-cost-usd 1 --model claude-haiku-4-5 --allow-tools Write --scaffold
claude plugin eval . --case en-double-jump --runs 1 --ablation none --no-publish --trust-plugin \
  --max-cost-usd 1 --model claude-haiku-4-5
```

The trigger group (one arm, one run):

```bash
claude plugin eval . --tag trigger --ablation none --runs 1 --no-publish --trust-plugin \
  --max-cost-usd 8 --model <model>
```

The outcome group (two arms: with and without the skill). First round with one run, the full suite with
the three runs the cases declare (drop `--runs 1`, raise the ceiling):

```bash
claude plugin eval . --tag outcome --runs 1 --no-publish --trust-plugin \
  --max-cost-usd 20 --model <model> --allow-tools Write --scaffold
```

Grants the outcome cases need:

- `--allow-tools Write`: without it the agent cannot create `report.md`.
- `--scaffold`: without it `fixture.sh` does not run and the workspace is empty. The script runs outside
  the sandbox, as you; it only copies the case's `project/` directory into the workspace.

The skill's own `references/*.md` were readable in the with-plugin arm without any further grant.

## What a result means

- A run's score is the weighted share of its graders that passed; a case passes at `--threshold`
  (default 1.0, so one failed grader fails the case and the command exits 1).
- In a two-arm run, look at the difference between the arms, not at the pass rate alone. A case both arms
  always pass, or both always fail, says nothing about the skill.
- The `proof` and `keeps-the-picture` graders ask for this skill's own standard: repeated or interleaved
  runs, the picture judged against the unchanged build's own noise, quality reductions only as labelled
  offers. An arm without the skill is expected to fail them often. That difference is what the suite is
  built to show; it is not evidence that the other arm's diagnosis was wrong (the `diagnosis` grader says
  that).
- In the three trap cases the right report recommends no fix yet, so their `proof` grader asks how the
  next measurement is made valid, and asks for the picture proof only if a change is recommended.
- One run proves little. The `llm` graders are judged by a small model by default (`--judge-model` changes
  it); read the reports of surprising verdicts.
- Trigger cases stop after 3 turns. A run in which the skill fired may end with "Reached maximum number of
  turns"; it is still graded.
- Trigger cases disallow subagents (`disallowed_tools: [Task]`): only the firing is measured, and a
  spawned subagent made one run far more expensive.
- Results land in `evals/results/` (git-ignored; they hold local paths).

## Results so far

Run on 2026-12-30 and 2026-12-31 with `claude-sonnet-5-6` as the agent. **One run per case and arm**, so every
figure is a single sample: read it as "the suite runs and separates the two arms", not as a rate.

**Trigger** (skill text of 0.1.0): 16 of 16 cases as expected (10 fire, 6 stay out).

**Outcome, round 1** (skill text of 0.1.0, the default small judge). Score = weighted share of graders passed.

| Case | With the skill | Without |
|---|---|---|
| `decode-at-start` | 1.00 | 0.86 |
| `first-sight-compile` | 1.00 | 0.29 |
| `godot-per-node-process` | 1.00 | 0.86 |
| `hud-layout` | 0.71 | 0.86 |
| `invalid-conditions` | 1.00 | 0.86 |
| `leak-over-time` | 1.00 | 0.86 |
| `light-toggle-recompile` | 0.86 | 0.57 |
| `overdraw-particles` | 1.00 | 0.57 |
| `paced-not-overloaded` | 1.00 | 0.57 |
| `per-frame-allocation` | 0.86 | 0.86 |
| `power-mode` | 0.43 | 0.57 |
| `uninstanced-props` | 1.00 | 0.86 |
| `unity-update-allocations` | 0.86 | 0.86 |
| `unreal-draw-thread` | 1.00 | 0.86 |
| mean | 0.91 | 0.74 |

The five reports in which the arm with the skill lost points were read:

- `hud-layout` and `power-mode` named the right cause in their first paragraph. The small judge failed these
  long reports (the tool itself warns that LLM judges are noisy on long inputs). The `power-mode` report also
  went on to list changes although nothing was established: a fault of the skill's text.
- `light-toggle-recompile`, `per-frame-allocation` and `unity-update-allocations` named the picture check by
  its command and did not say how it is judged: a fault of the skill's text.

**Outcome, round 2** (after two corrections to the skill's text: a short report when no cause is
established, and every proof written out in words; judge `claude-sonnet-5-6`; the arm with the skill only):
those five cases, 1.00 each.

Not done: a round with three runs per case and both arms under one judge. Until then the two rounds differ
in judge as well as in text, so round 2 does not say how much of the change came from which, and the arm
without the skill has only been judged by the small judge.

## What the suite cannot show

- No live browser runs inside a case, so the tools (`probe.mjs`, `parity.mjs` and the others) are not
  exercised: the suite measures diagnosis and the plan, not a measured speed-up or a proven picture.
- The fixtures are small excerpts that do not build or run, and each has one clean cause. Real projects
  are larger and messier.
- The engine cases are reasoning only, from hand-written profiler text.
- The hand-written numbers are consistent by construction only as far as they were written that way.
- The graders read `report.md`, not the source tree, so "do not change the project" is not checked.
- The `keyword` graders are loose on purpose; the `diagnosis` grader carries the judgement.
