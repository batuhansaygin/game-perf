# Security

## What the scripts do

The tools in `skills/game-perf/scripts/` are plain Node.js with no dependencies.

- `probe.mjs` and `env.mjs` start a local Chromium-based browser with a temporary profile directory (created under the system's temp directory and deleted afterwards) and talk to it over the DevTools protocol on a local port. They open only the URL you give them. With `--attach` they connect to a browser you started yourself.
- `compare.mjs` and `parity.mjs` read and write local files only.
- `hooks.js` runs inside the page under test and keeps frame timings and graphics call counts in memory. `download()` saves them as a JSON file through the browser.
- Nothing is sent anywhere. There is no telemetry and no network request other than loading the page under test.

## Things to keep in mind

- `--attach` gives the probe full control over the attached browser: that is what the DevTools protocol is. Attach only to browsers and apps you own, and never expose a remote-debugging port to a network.
- The probe evaluates the JavaScript you pass (`--ready`, `--before`, `--freeze`, the snippets of a scenario file) inside the page. A scenario file with the `.mjs` extension is imported as code. Run only scenario files you trust.
- A capture contains the page's URL, the URLs of scripts named by long tasks, and the browser and GPU strings of the machine. Read it before you share it publicly.
- The skill tells an agent to add switches and debug hooks to a game. Keep them out of production builds unless you want them there.

## Reporting a vulnerability

Use "Report a vulnerability" under the repository's Security tab (a private advisory). For anything that is not sensitive, an issue is fine.
