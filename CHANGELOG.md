# Changelog

## Unreleased

- **Symptoms**: the browser's own energy saver beside the system's power modes; hitches that come at the same place in the game every time (the page's own handling of a server call, which a test build without the backend never runs); how to record the user's own session with long-animation-frame entries.
- **Proof protocol**: two more mistakes that have fooled people: a test build without the game's backend, and a scenario address that falls back to a default without a word.
- **Web page**: how to switch Chrome's Energy Saver for a test.

## 0.1.0 (2026-12-30)

First public version.

- **Method** (`skills/game-perf/SKILL.md`): agree what must not change, check the measuring conditions, take a baseline, classify the problem, rank the causes by measured cost, make one change behind one switch with proof of the gain and of the unchanged picture, then guard and report. Three modes: `audit`, `fix`, `guard`.
- **References**: proof protocol, symptoms, fixes, report template, tools; engine pages for three.js, raw WebGL2 and WebGPU, other web engines, desktop wrappers, Unity, Unreal, Godot and mobile.
- **Tools** (Node.js 22 or newer, no dependencies): `env.mjs`, `probe.mjs`, `compare.mjs`, `parity.mjs`, and the in-page recorder `hooks.js`.
- **Tests**: `npm test`. Continuous integration runs them on a software renderer, where only counts are checked and never timings.
- **How far it is proven**: used in the field on one three.js application in Chrome on macOS. The pages for the other engines are written from their documentation and have not been used on a real project yet. The README's status table says which is which.
