#!/usr/bin/env node
// Runs a scenario in a real browser over the DevTools Protocol and records what happened per frame.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { partCost, runRounds, SETTLE_FRAMES, summarize } from './lib/ab.mjs';
import { attach, closeAll, launch, retryOnce, UsageError } from './lib/chrome.mjs';
import { profileLines, summarizeProfile } from './lib/cpuprofile.mjs';
import { installMocks, loadMocks } from './lib/mock.mjs';
import { hideHome, relativePath } from './lib/paths.mjs';
import { queryGpu, referenceDrift, runReference } from './lib/reference.mjs';
import { buildPhase, DRAWING_SHARE, runEvents, topSites } from './lib/report.mjs';
import { loadScenario } from './lib/scenario.mjs';
import { competingProcesses, cpuBusy, loadPerCore, lowerTiming, powerChange, powerState, verdict, worsePower } from './lib/system.mjs';
import { firstPage, openSession } from './lib/tabs.mjs';
import { censusExpression } from './lib/three.mjs';
import { meterWarning } from './lib/stats.mjs';
import { startTrace, stopTrace } from './lib/trace.mjs';

const HELP = `Usage:
  node scripts/probe.mjs --url <url> [flags]            one phase
  node scripts/probe.mjs --scenario <file> [flags]      several steps (JSON or .mjs)
  node scripts/probe.mjs --attach <endpoint> [flags]    a browser that is already running

Browser
  --headed                a real window on the real display (default: headless with the real GPU)
  --size <WxH>            viewport in CSS pixels (default 1280x720)
  --dpr <n>               device pixel ratio
  --fullscreen            full-screen window (headed)
  --gpu <name>            auto (default) | metal | d3d11 | vulkan | gl | swiftshader
  --uncapped              no vsync, no frame-rate limit
  --chrome <path>         browser binary (else CHROME_PATH, else the installed one)
  --flag <chrome flag>    extra browser flag, repeatable
  --profile <dir>         browser profile (default: a temporary one, deleted afterwards)
  --keep-automation-flag  leave navigator.webdriver true
  --cpu-throttle <n>      emulate an n times slower CPU
  --mobile <WxH@dpr>      emulate a phone screen with touch
  --network <down,up,ms>  emulate a line: kbit/s, kbit/s, latency in ms
  --target <text>         with --attach: the page whose URL or title contains the text
  --no-reload             with --attach: keep the running page and record from now on
  --attach-may-reload     with --attach: allow --virtual-clock, --cold, --salt-seed, --init,
                          --init-file and --freeze, which change the page until it is reloaded;
                          the tab is reloaded at the end
  --refresh-hz <n>        the display's refresh rate, for the "capped" check (with --attach it is
                          not measured)

  With --attach, flags that set up a browser are refused: --headed --size --dpr --fullscreen --gpu
  --uncapped --chrome --flag --profile --keep-automation-flag. With --url and no --target the page
  opens in a new tab, closed at the end; no tab that was open is navigated.

Before the page starts
  --init <js>             script run on every new document before the page's own, repeatable
  --init-file <path>      the same, read from a file, repeatable
  --mock <text>=<file>    answer requests whose URL holds <text> with the file (status 200, type by
                          extension: json js txt png bin), repeatable; split at the last "="

One phase (with --scenario the steps of the file say this)
  --ready <js>            polled until truthy (default: page loaded and a canvas has drawn)
  --ready-timeout <s>     default 120
  --before <js>           run once after ready; may be async
  --warmup <s>            discarded, default 2
  --duration <s>          recorded, default 10; 0 records nothing
  --name <text>           phase name, default "main"
  --end-wait <s>          at the end of a recorded phase, wait this long for the next frame, so
                          that a freeze still running is counted; default 10

Comparing inside one page (after the steps; the recorded phase can be left out with --duration 0)
  --ab-off <js>           switches a feature off; may be async
  --ab-on <js>            switches it on again
  --ablate <name>=<hideJs>::<showJs>  cost of one part, repeatable
  --rounds <n>            rounds of slices off, on, on, off; default 6
  --slice-frames <n>      recorded frames per slice, after ${SETTLE_FRAMES} settle frames; default 120

Cold start and fixed time
  --cold                  salt every WebGL shader, so no compiled shader is found in any cache
  --salt-seed <n>         the salt to use (for tests; default: new in every run)
  --virtual-clock <fps>   feed the page a fixed-step clock: for captures, not for timings
                          (--freeze "__gameperf.holdAt(<frame>)" stops at a frame)

Collected
  --gl <light|full|off>   WebGL counters, default light; full is for count runs
  --raw                   keep every frame interval in the output
  --cpu-profile           sampling profile of the page's main thread per recorded phase: top functions
                          in the output, <phase>.cpuprofile next to --out (or in --out-dir)
  --profile-interval <us> sampling interval of --cpu-profile, default 200
  --cpu-app <regex>       the URLs that are application code in --cpu-profile's table by calling function
  --stacks                call sites of GL work (uploads, mipmaps, links, blocking calls, contexts)
  --three                 three.js census: scenes, meshes, materials, lights, geometries, textures
  --trace <file>          full Chrome trace of the steps, for chrome://tracing, Perfetto or waits.mjs
  --meter                 time a fixed loop every 4th frame: how steady the main thread's own speed was
                          (frames.meterUs; the loop adds about 0.07 ms of main-thread work a frame;
                          a spread needs some 10 s of frames)

  --cpu-profile and --stacks slow the page: use those runs to find a cause, not for frame times.

Pictures
  --shot <name>           PNG of the page at the end of the phase
  --shot-canvas           canvas pixels only (names the shot after the phase without --shot)
  --freeze <js>           run before the shot to stop time in the app
  --settle <frames>       frames to wait after the freeze, default 3

Output
  --out <file>            write the JSON there instead of stdout
  --out-dir <dir>         for pictures and profiles, default ./game-perf-out/<timestamp>/
  --no-reference          skip the reference workload before and after
  --allow-software        accept a software renderer (the run is then counts-only)
  --help

Scenario file: { url, ready, size, init, steps }; init is a script or a list of scripts, as --init.
Scenario steps: { name, run, waitFor, waitTimeoutS, warmupS, recordS, untilMark, freeze,
settleFrames, shot, shotCanvas }. A step records when it has recordS or untilMark. With recordS the
order is run, waitFor, warmupS, record. With untilMark the recording starts before run (after
warmupS), so what run and waitFor trigger is measured; recordS then caps it, else waitTimeoutS.

The JSON holds no absolute paths: files are named relative to the folder of --out (else the current
one), and the home folder is written "~".

Exit codes: 0 done, 2 usage or environment error, 3 timings asked for on a software renderer.
`;

const OPTIONS = {
  url: { type: 'string' }, scenario: { type: 'string' }, attach: { type: 'string' }, target: { type: 'string' },
  'no-reload': { type: 'boolean' }, headed: { type: 'boolean' }, size: { type: 'string' }, dpr: { type: 'string' },
  fullscreen: { type: 'boolean' }, gpu: { type: 'string' }, uncapped: { type: 'boolean' }, chrome: { type: 'string' },
  flag: { type: 'string', multiple: true }, profile: { type: 'string' }, 'keep-automation-flag': { type: 'boolean' },
  'cpu-throttle': { type: 'string' }, mobile: { type: 'string' }, network: { type: 'string' },
  ready: { type: 'string' }, 'ready-timeout': { type: 'string' }, before: { type: 'string' }, warmup: { type: 'string' },
  duration: { type: 'string' }, name: { type: 'string' }, gl: { type: 'string' }, raw: { type: 'boolean' },
  shot: { type: 'string' }, 'shot-canvas': { type: 'boolean' },
  init: { type: 'string', multiple: true }, 'init-file': { type: 'string', multiple: true }, mock: { type: 'string', multiple: true },
  'cpu-profile': { type: 'boolean' }, 'profile-interval': { type: 'string' }, 'cpu-app': { type: 'string' }, stacks: { type: 'boolean' }, freeze: { type: 'string' }, settle: { type: 'string' },
  out: { type: 'string' }, 'out-dir': { type: 'string' }, 'no-reference': { type: 'boolean' },
  'allow-software': { type: 'boolean' }, help: { type: 'boolean' },
  'ab-off': { type: 'string' }, 'ab-on': { type: 'string' }, ablate: { type: 'string', multiple: true },
  rounds: { type: 'string' }, 'slice-frames': { type: 'string' }, cold: { type: 'boolean' }, 'salt-seed': { type: 'string' },
  'virtual-clock': { type: 'string' }, three: { type: 'boolean' }, trace: { type: 'string' },
  'end-wait': { type: 'string' }, 'attach-may-reload': { type: 'boolean' }, 'refresh-hz': { type: 'string' },
  meter: { type: 'boolean' },
};
// These set up a browser that this tool starts.
const LAUNCH_ONLY = ['headed', 'size', 'dpr', 'fullscreen', 'gpu', 'uncapped', 'chrome', 'flag', 'profile', 'keep-automation-flag'];
// These change the page under test until it is reloaded.
const NEEDS_RELOAD = ['virtual-clock', 'cold', 'salt-seed', 'init', 'init-file', 'freeze'];
const HUNG_MS = 120000; // a page that answers nothing for this long is given up
const CUT_WAIT_MS = 1000; // a phase change waits this long for a frame
const CUT_STALL_MS = 50;
const IDLE_SHARE = 0.1;
const MAX_SALT = 8388607; // whole numbers up to here are exact in a shader float
const GPUS = ['auto', 'metal', 'd3d11', 'vulkan', 'gl', 'swiftshader'];
const POLL_MS = 100;
const NO_CANVAS_MS = 3000;
const MAX_ERRORS = 100;
const QUIET_MS = 10000; // no new frame for this long: the page has stopped drawing

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => { throw new UsageError(message); };

function number(values, name, fallback, { min = 0 } = {}) {
  if (values[name] === undefined) return fallback;
  const value = Number(values[name]);
  if (values[name].trim() === '' || !Number.isFinite(value) || value < min) fail(`--${name} needs a number of at least ${min}`);
  return value;
}

function parseSize(text, flag) {
  const match = /^(\d+)x(\d+)$/.exec(text);
  if (!match || !(Number(match[1]) > 0 && Number(match[2]) > 0)) fail(`${flag} needs a size like 1280x720`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

function parseCli(argv) {
  // "--flag --no-sandbox": the value starts with a dash, which parseArgs refuses unless joined.
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--flag' && i + 1 < argv.length) args.push(`--flag=${argv[++i]}`);
    else args.push(argv[i]);
  }
  const { values, tokens } = parseArgs({ args, options: OPTIONS, tokens: true });
  if (values.help) return { help: true };
  const options = {
    url: values.url,
    attach: values.attach,
    target: values.target,
    reload: !values['no-reload'],
    headed: Boolean(values.headed),
    size: values.size === undefined ? undefined : parseSize(values.size, '--size'),
    dpr: number(values, 'dpr', undefined, { min: 0.1 }),
    fullscreen: Boolean(values.fullscreen),
    gpu: values.gpu ?? 'auto',
    uncapped: Boolean(values.uncapped),
    chrome: values.chrome,
    flags: values.flag ?? [],
    profile: values.profile,
    keepAutomationFlag: Boolean(values['keep-automation-flag']),
    cpuThrottle: number(values, 'cpu-throttle', undefined, { min: 1 }),
    ready: values.ready,
    readyTimeoutS: number(values, 'ready-timeout', 120),
    before: values.before,
    gl: values.gl ?? 'light',
    raw: Boolean(values.raw),
    settle: number(values, 'settle', 3),
    out: values.out,
    outDir: values['out-dir'],
    reference: !values['no-reference'],
    allowSoftware: Boolean(values['allow-software']),
    scenarioFile: values.scenario,
    // In the order of the command line, whichever of the two flags gave them.
    initArgs: tokens.filter((t) => t.kind === 'option' && (t.name === 'init' || t.name === 'init-file')),
    mockSpecs: values.mock ?? [],
    cpuProfile: Boolean(values['cpu-profile']),
    profileInterval: number(values, 'profile-interval', 200, { min: 10 }),
    stacks: Boolean(values.stacks),
    ab: values['ab-off'] === undefined ? undefined : { off: values['ab-off'], on: values['ab-on'] },
    ablate: (values.ablate ?? []).map(parsePart),
    rounds: number(values, 'rounds', 6, { min: 1 }),
    sliceFrames: number(values, 'slice-frames', 120, { min: 5 }),
    cold: Boolean(values.cold),
    saltSeed: number(values, 'salt-seed', undefined, { min: 1 }),
    virtualClock: number(values, 'virtual-clock', undefined, { min: 1 }),
    three: Boolean(values.three),
    trace: values.trace,
    endWaitS: number(values, 'end-wait', 10),
    mayReload: Boolean(values['attach-may-reload']),
    refreshHz: number(values, 'refresh-hz', undefined, { min: 1 }),
    meter: Boolean(values.meter),
  };
  if (options.attach) {
    const launch = LAUNCH_ONLY.find((name) => values[name] !== undefined);
    if (launch) fail(`--${launch} sets up a browser that this tool starts: it cannot be applied with --attach`);
    const changes = NEEDS_RELOAD.find((name) => values[name] !== undefined);
    if (changes && !options.mayReload) fail(`--${changes} changes the page until it is reloaded: with --attach it needs --attach-may-reload`);
  } else if (options.mayReload) fail('--attach-may-reload goes with --attach');
  if ((values['ab-off'] === undefined) !== (values['ab-on'] === undefined)) fail('--ab-off and --ab-on go together');
  if (!options.ab && !options.ablate.length && (values.rounds !== undefined || values['slice-frames'] !== undefined)) {
    fail('--rounds and --slice-frames go with --ab-off / --ab-on or --ablate');
  }
  if (!Number.isInteger(options.rounds) || !Number.isInteger(options.sliceFrames)) fail('--rounds and --slice-frames are whole numbers');
  if (!options.cold && options.saltSeed !== undefined) fail('--salt-seed goes with --cold');
  if (options.saltSeed !== undefined && !(Number.isInteger(options.saltSeed) && options.saltSeed <= MAX_SALT)) {
    fail(`--salt-seed is a whole number from 1 to ${MAX_SALT}`);
  }
  if (options.cold && values.gl === 'off') fail('--cold needs the WebGL hooks: it cannot be used with --gl off');
  if (options.cold && values['no-reload']) fail('--cold salts shaders as the page makes them: it cannot be used with --no-reload');
  if (!options.cpuProfile && values['profile-interval'] !== undefined) fail('--profile-interval goes with --cpu-profile');
  if (!Number.isInteger(options.profileInterval)) fail('--profile-interval is a whole number of microseconds');
  if (values['cpu-app'] !== undefined) {
    if (!options.cpuProfile) fail('--cpu-app goes with --cpu-profile');
    try {
      options.cpuApp = new RegExp(values['cpu-app']);
    } catch (error) {
      fail(`--cpu-app is not a regular expression: ${error.message}`);
    }
  }
  if (options.stacks && values.gl === 'off') fail('--stacks needs the WebGL hooks: it cannot be used with --gl off');
  if (!GPUS.includes(options.gpu)) fail(`--gpu is one of ${GPUS.join(', ')}`);
  if (!['light', 'full', 'off'].includes(options.gl)) fail('--gl is light, full or off');
  if (values.mobile !== undefined) {
    const [size, dpr, extra] = values.mobile.split('@');
    if (!(Number(dpr) > 0) || extra !== undefined) fail('--mobile needs a form like 390x844@3');
    options.mobile = { ...parseSize(size, '--mobile'), dpr: Number(dpr) };
  }
  if (values.network !== undefined) {
    const parts = values.network.split(',').map(Number);
    if (parts.length !== 3 || !parts.every((n) => Number.isFinite(n) && n >= 0)) fail('--network needs down,up,latency, like 4000,1000,60');
    options.network = { downKbps: parts[0], upKbps: parts[1], latencyMs: parts[2] };
  }
  if (!options.attach && (values.target !== undefined || values['no-reload'])) fail('--target and --no-reload go with --attach');

  options.step = {
    name: values.name ?? 'main',
    warmupS: number(values, 'warmup', 2),
    recordS: number(values, 'duration', 10),
    freeze: values.freeze,
    shot: values.shot,
    shotCanvas: values['shot-canvas'],
  };
  if (values.scenario !== undefined) {
    const unused = ['warmup', 'duration', 'name', 'shot', 'shot-canvas', 'freeze'].find((name) => values[name] !== undefined);
    if (unused) fail(`--${unused} does not apply with --scenario: set it on the step`);
  }
  return options;
}

function parsePart(spec) {
  const named = /^([^=]+)=([\s\S]+?)::([\s\S]+)$/.exec(spec);
  if (!named) fail(`--ablate needs <name>=<hideJs>::<showJs>, got "${spec}"`);
  return { name: named[1], hide: named[2], show: named[3] };
}

async function initScripts(options, scenarioInit) {
  const fromCli = await Promise.all(options.initArgs.map(async ({ name, value }) => {
    if (name === 'init') return value;
    try {
      return await readFile(value, 'utf8');
    } catch (error) {
      return fail(`--init-file: cannot read ${value}: ${error.message}`);
    }
  }));
  // The command line comes after the scenario, so it can override it.
  return [...scenarioInit, ...fromCli];
}

async function makePlan(options) {
  let scenarioInit = [];
  if (options.scenarioFile) {
    const scenario = await loadScenario(options.scenarioFile);
    const { dpr, ...size } = scenario.size ?? {};
    options.url ??= scenario.url;
    options.ready ??= scenario.ready;
    if (scenario.size) options.size ??= size;
    options.dpr ??= dpr;
    options.steps = scenario.steps;
    scenarioInit = scenario.init;
  } else options.steps = [options.step];
  if (options.attach) {
    if (options.size || options.dpr) fail('the scenario sets a size: it cannot be applied with --attach');
    if (!options.mayReload && (scenarioInit.length || options.steps.some((step) => step.freeze))) {
      fail('the scenario has init or freeze, which change the page until it is reloaded: with --attach they need --attach-may-reload');
    }
  }
  options.init = await initScripts(options, scenarioInit);
  options.mocks = await loadMocks(options.mockSpecs);
  if (!options.url && !options.attach) fail('give --url, --scenario with a url, or --attach (see --help)');
  if (!options.reload && options.url) fail('--no-reload keeps the running page: it cannot be used with a url');
}

const records = (step) => Boolean(step.untilMark) || step.recordS > 0;

// ---- The page under test -------------------------------------------------------------------------

async function openPage(browser, run) {
  const { options } = run;
  let targetId;
  if (options.attach && options.url && !options.target) {
    // A tab of its own: nothing the user had open is navigated. Closed again at the end.
    ({ targetId } = await browser.cdp.send('Target.createTarget', { url: 'about:blank' }).catch((error) => (
      fail(`this browser cannot open a tab (${error.message}): give --target to navigate an existing one`))));
    run.newTab = true;
  } else if (options.attach) {
    const text = options.target;
    const found = text ? browser.pages.find((p) => p.url.includes(text) || p.title.includes(text)) : browser.pages[0];
    if (!found) {
      fail(`no page${text ? ` matching "${text}"` : ''} at ${options.attach}. Pages: ${browser.pages.map((p) => p.url).join(', ') || 'none'}`);
    }
    targetId = found.id;
  } else targetId = await firstPage(browser.cdp);
  // A tab the user had open is never swapped for another one.
  return openSession(browser.cdp, targetId, { replace: run.newTab || !options.attach, warnings: run.warnings });
}

function collectErrors(page, errors) {
  const add = (type, message, extra = {}) => {
    if (errors.length < MAX_ERRORS) errors.push({ type, message: String(message).slice(0, 1000), ...extra });
  };
  page.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type !== 'error' && type !== 'assert') return;
    add('console', args.map((a) => a.value ?? a.description ?? a.type).join(' '));
  });
  page.on('Runtime.exceptionThrown', ({ exceptionDetails: d }) => {
    add('exception', d.exception?.description ?? d.exception?.value ?? d.text, { url: d.url, line: d.lineNumber + 1 });
  });
  page.on('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') add(entry.source, entry.text, { url: entry.url });
  });
}

// The viewport the user asked for, or the default of a browser this tool started.
function askedSize(options) {
  if (options.mobile) return { width: options.mobile.width, height: options.mobile.height };
  if (options.fullscreen || options.attach) return null;
  return options.size ?? { width: 1280, height: 720 };
}

/** Resizes the real window until the page's viewport has the requested size. */
async function fitWindow(cdp, page, size) {
  const { windowId } = await cdp.send('Browser.getWindowForTarget', { targetId: page.targetId });
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  for (let attempt = 0; attempt < 6; attempt++) {
    const [width, height] = await page.evaluate('[innerWidth, innerHeight]');
    if (width === size.width && height === size.height) return true;
    const { bounds } = await cdp.send('Browser.getWindowBounds', { windowId });
    await cdp.send('Browser.setWindowBounds', {
      windowId,
      bounds: { width: bounds.width + size.width - width, height: bounds.height + size.height - height },
    });
    await sleep(200);
  }
  return false;
}

async function setViewport(cdp, page, options) {
  const override = (width, height, deviceScaleFactor, mobile) => page.send(
    'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile },
  );
  if (options.mobile) {
    const { width, height, dpr } = options.mobile;
    await override(width, height, dpr, true);
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    return;
  }
  if (options.attach) return; // the user's window stays as it is
  const size = options.size ?? { width: 1280, height: 720 };
  if (!options.headed) {
    await override(size.width, size.height, options.dpr ?? 1, false);
  } else if (options.fullscreen) {
    const { windowId } = await cdp.send('Browser.getWindowForTarget', { targetId: page.targetId });
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
    await sleep(1000);
  } else await fitWindow(cdp, page, size);
}

async function emulate(page, options) {
  if (options.cpuThrottle) await page.send('Emulation.setCPUThrottlingRate', { rate: options.cpuThrottle });
  if (options.network) {
    await page.send('Network.enable');
    await page.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: options.network.latencyMs,
      downloadThroughput: (options.network.downKbps * 1000) / 8,
      uploadThroughput: (options.network.upKbps * 1000) / 8,
    });
  }
}

async function hookSource(options) {
  const hooks = await readFile(new URL('./inject/hooks.js', import.meta.url), 'utf8');
  const config = {
    gl: options.gl,
    stacks: options.stacks,
    salt: options.cold ? options.saltSeed ?? 1 + Math.floor(Math.random() * MAX_SALT) : null,
    virtualClockFps: options.virtualClock ?? null,
    three: options.three,
    meter: options.meter,
  };
  // The name lets call sites and CPU profiles tell the hooks from the page.
  return `window.__gameperfConfig = ${JSON.stringify(config)};\n${hooks}\n//# sourceURL=game-perf-hooks.js`;
}

/** Installs the hooks, then the --init scripts, and loads the page. Notes the ids of the scripts. */
async function installAndLoad(run) {
  const { page, options, warnings, scripts } = run;
  const sources = [
    await hookSource(options),
    ...options.init.map((code, i) => `${code}\n//# sourceURL=game-perf-init-${i + 1}.js`),
  ];
  if (!options.reload) {
    if (await page.evaluate('!!window.__gameperf')) {
      warnings.push('--no-reload: this page already had the hooks: the --gl, --stacks and --meter settings they were installed with stay');
    }
    for (const source of sources) await page.evaluate(source);
    return;
  }
  for (const source of sources) scripts.push((await page.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier);
  if (!options.url) {
    // Marks the old document, so the ready check cannot accept it.
    await page.evaluate('window.__gameperfOld = true').catch(() => {});
    await page.send('Page.reload', {});
    return;
  }
  const { errorText } = await page.send('Page.navigate', { url: options.url }, { timeoutMs: options.readyTimeoutS * 1000 });
  if (errorText) fail(`cannot load ${options.url}: ${errorText}`);
}

/**
 * Leaves an attached page as it was found: a switched off feature on again, a held page running, the
 * scripts removed and, with --attach-may-reload, the tab reloaded. A tab opened here is closed by
 * the connection itself.
 */
async function restoreAttached(browser, run) {
  const { page, options } = run;
  if (run.newTab) return;
  const quietly = (promise) => promise.catch(() => {});
  const soon = { timeoutMs: 5000 };
  if (run.restoreSwitch) await quietly(page.evaluate(run.restoreSwitch, soon));
  await quietly(page.evaluate('window.__gameperf?.resume()', soon));
  await quietly(page.evaluate('window.__gameperf?.stopMeter?.()', soon));
  for (const identifier of run.scripts.splice(0)) {
    await quietly(page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, soon));
  }
  if (options.mayReload) {
    await quietly(page.send('Page.reload', {}, soon).then(() => { run.reloaded = true; }));
  }
}

/** Polls until the check is truthy. Errors while polling (a navigation, a missing object) mean "not yet". */
async function poll(check, timeoutS, what) {
  const deadline = Date.now() + timeoutS * 1000;
  let last = null;
  for (;;) {
    try {
      if (await check(Math.max(1000, deadline - Date.now()))) return;
      last = null;
    } catch (error) {
      last = error;
    }
    if (Date.now() >= deadline) fail(`${what} was not met within ${timeoutS} s${last ? ` (${last.message})` : ''}`);
    await sleep(POLL_MS);
  }
}

const truthy = (expression) => `(async () => !!(await (${expression})))()`;

async function waitReady(page, options) {
  // The new document with its hooks, not the one before it.
  const loaded = '!!window.__gameperf && !window.__gameperfOld && location.href !== "about:blank"';
  if (options.ready) {
    await poll(async (timeoutMs) => (await page.evaluate(loaded, { timeoutMs }))
      && page.evaluate(truthy(options.ready), { timeoutMs }), options.readyTimeoutS, '--ready');
    return;
  }
  // With no canvas, or a canvas that was refused its context, frames may never come: wait, then go on.
  let stuckSince = null;
  await poll(async (timeoutMs) => {
    const state = await page.evaluate(`(${loaded}) && document.readyState === 'complete'
      ? { canvas: __gameperf.hasCanvas(), frames: __gameperf.totalFrames(), failed: __gameperf.contextFailures().length }
      : null`, { timeoutMs });
    if (!state || (state.canvas && (state.frames >= 3 || !state.failed))) {
      stuckSince = null;
      return state !== null && state.frames >= 3;
    }
    stuckSince ??= Date.now();
    return Date.now() - stuckSince >= NO_CANVAS_MS;
  }, options.readyTimeoutS, 'the default ready condition (page loaded and a canvas has drawn 3 frames; see --ready)');
}

// ---- Steps ---------------------------------------------------------------------------------------

async function writeShot(run, name, data, via) {
  await mkdir(run.outDir, { recursive: true });
  const base = name.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '_');
  const file = path.join(run.outDir, `${base}.png`);
  const bytes = Buffer.from(data, 'base64');
  await writeFile(file, bytes);
  // Width and height sit at fixed offsets of the PNG header.
  run.shots.push({ name, file, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), via });
}

async function pageShot(run, name, clip) {
  const { data } = await run.page.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) }, { timeoutMs: 60000 });
  await writeShot(run, name, data, 'page');
}

async function canvasShot(run, name) {
  const capture = await run.page.evaluate('__gameperf.captureCanvas()', { timeoutMs: 60000 });
  if (!capture) {
    run.warnings.push(`shot "${name}": the page has no canvas`);
    return;
  }
  if (capture.fromAppFrame && capture.dataUrl) {
    await writeShot(run, name, capture.dataUrl.slice(capture.dataUrl.indexOf(',') + 1), 'canvas');
    return;
  }
  run.warnings.push(`shot "${name}": ${capture.error ?? capture.reason}: took the canvas area of the page instead (overlays included)`);
  await pageShot(run, name, { x: capture.x, y: capture.y, width: capture.cssWidth, height: capture.cssHeight, scale: 1 });
}

async function takeShots(run, step) {
  const { page, options } = run;
  if (step.freeze) await page.evaluate(step.freeze, { timeoutMs: 60000 });
  if (!step.shot && !step.shotCanvas) return;
  await page.evaluate(`__gameperf.waitFrames(${step.settleFrames ?? options.settle})`, { timeoutMs: 30000 });
  // shotCanvas: true makes the step's shot canvas-only; a string is a canvas shot of its own.
  if (step.shotCanvas === true) {
    await canvasShot(run, step.shot ?? step.name);
    return;
  }
  if (step.shot) await pageShot(run, step.shot);
  if (step.shotCanvas) await canvasShot(run, step.shotCanvas);
}

function keep(run, capture, phaseName) {
  const { programs, marks } = runEvents(capture, phaseName);
  run.events.programs.push(...programs);
  run.events.marks.push(...marks);
}

/**
 * Starts a new segment in the page at the next frame; what the ending one linked and marked goes into
 * the events. `waitMs` is how long to wait for that frame. Returns the data of the ending segment,
 * and `openAtEnd` when a requested frame had not come by then.
 */
async function cut(run, name, waitMs = CUT_WAIT_MS) {
  const next = await run.page.evaluate(`__gameperf.nextPhase(${JSON.stringify(name)}, ${waitMs})`, { timeoutMs: waitMs + HUNG_MS });
  const capture = next.ended;
  if (!next.arrived && next.waiting && next.since !== null) capture.openAtEnd = { start: next.since, ms: next.openMs };
  keep(run, capture, run.segment);
  // Much of a game's GL work happens while it loads, before the first recorded phase.
  if (run.segment === 'load' && capture.sites?.length) run.loadStacks = topSites(capture);
  run.segment = name;
  return capture;
}

/**
 * Starts a phase with the sampler running. The sampler is started, and later stopped, outside the
 * phase: both can hold the page up, which must not show as a stall of the game. Returns the number of
 * frames that the profile covers ahead of the phase.
 */
async function cutProfiled(run, name) {
  await run.page.send('Profiler.start', {}, { timeoutMs: 60000 });
  const before = await run.page.evaluate('__gameperf.phaseFrames()');
  await run.page.evaluate('__gameperf.waitFrames(2)');
  const ended = await cut(run, name);
  return Math.max(0, ended.frames.length - before);
}

async function stopProfile(run, phaseName, frames) {
  const { page, options } = run;
  try {
    const { profile } = await page.send('Profiler.stop', {}, { timeoutMs: 120000 });
    // Next to the JSON when that goes to a file, else with the pictures.
    const dir = options.out ? path.dirname(path.resolve(options.out)) : run.outDir;
    const base = phaseName.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '_');
    let file = path.join(dir, `${base}.cpuprofile`);
    for (let n = 2; run.profileFiles.has(file); n++) file = path.join(dir, `${base}-${n}.cpuprofile`);
    run.profileFiles.add(file);
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(profile));
    return { file, samplingIntervalUs: options.profileInterval, ...summarizeProfile(profile, { frames, appPattern: options.cpuApp }) };
  } catch (error) {
    run.warnings.push(`phase "${phaseName}": no CPU profile: ${error.message}`);
    return null;
  }
}

/** What a phase's own figures say is wrong with reading them as they are. */
function phaseWarnings({ name, frames }) {
  const { drawing, idleShare, cutAtStart, openAtEnd, p50 } = frames;
  const said = [];
  const percent = (share) => Math.round(share * 100);
  if (drawing && drawing.share < DRAWING_SHARE) {
    said.push(`only ${percent(drawing.share)} % of the frame callbacks drew (${drawing.fps?.toFixed(1) ?? '-'} drawing fps): the page skips renders; `
      + 'the frame figures count every callback, the per-frame GL figures only the drawing ones');
  }
  if (idleShare > IDLE_SHARE) {
    said.push(`${percent(idleShare)} % of the phase counted as idle: the page does not request frames back to back, `
      + 'so frame intervals under-report stalls there');
  }
  if (cutAtStart && cutAtStart.ms > Math.max(CUT_STALL_MS, 3 * (p50 ?? 0))) {
    said.push(`an interval of ${Math.round(cutAtStart.ms)} ms was running when the phase began: it is in frames.cutAtStart, not in the figures`);
  }
  if (openAtEnd) {
    said.push(`a requested frame had not come ${(openAtEnd.ms / 1000).toFixed(1)} s after the last one when the phase was closed: `
      + 'counted as a stall of at least that length (frames.openAtEnd)');
  }
  const unsteady = meterWarning(frames.meterUs);
  if (unsteady) said.push(unsteady);
  return said.map((text) => `phase "${name}": ${text}`);
}

/** Records one phase. `drive` runs inside the recording. */
async function record(run, step, waitTimeoutS, drive) {
  const { page, options } = run;
  let framesAhead = 0;
  if (options.cpuProfile) framesAhead = await cutProfiled(run, step.name);
  else await cut(run, step.name);
  if (drive) await drive();
  const end = Date.now() + (step.recordS ?? waitTimeoutS) * 1000;
  if (step.untilMark) {
    const marked = `__gameperf.hasMark(${JSON.stringify(step.untilMark)})`;
    let found = false;
    for (;;) {
      found = await page.evaluate(marked, { timeoutMs: waitTimeoutS * 1000 + 5000 });
      if (found || Date.now() >= end) break;
      await sleep(Math.min(POLL_MS, end - Date.now()));
    }
    if (!found) run.warnings.push(`phase "${step.name}": the mark "${step.untilMark}" did not appear`);
    else await page.evaluate('__gameperf.settle()'); // the frame that ends the marked work, and its entries
  } else await sleep(Math.max(0, end - Date.now()));

  // The frame that ends a freeze still running belongs to this phase: it is waited for.
  const capture = await cut(run, 'between', options.endWaitS * 1000);
  const profile = options.cpuProfile ? await stopProfile(run, step.name, capture.frames.length + framesAhead) : null;
  const phase = buildPhase(capture, { raw: options.raw, name: step.name, openAtEnd: capture.openAtEnd });
  run.phases.push({ ...phase, ...(profile ? { profile } : {}) });
  run.warnings.push(...capture.warnings, ...phaseWarnings(phase));
  if (options.meter && !phase.frames.meterUs) run.warnings.push(`phase "${step.name}": --meter: the hooks of this page have no speed meter`);
  if (capture.frames.length === 0) {
    const framed = await page.evaluate('window.frames.length');
    run.warnings.push(`phase "${step.name}": no frames recorded${framed ? ' (the page has iframes; only the top document is read)' : ''}`);
  }
}

async function runStep(run, step) {
  const { page } = run;
  const waitTimeoutS = step.waitTimeoutS ?? 120;
  const drive = async () => {
    if (step.run) await page.evaluate(step.run, { timeoutMs: waitTimeoutS * 1000 });
    if (step.waitFor) {
      await poll((timeoutMs) => page.evaluate(truthy(step.waitFor), { timeoutMs }), waitTimeoutS, `waitFor of step "${step.name}"`);
    }
  };
  const warmUp = async () => {
    if (!(step.warmupS > 0)) return;
    await cut(run, `warmup:${step.name}`);
    await sleep(step.warmupS * 1000);
  };
  if (step.untilMark) {
    await warmUp();
    await record(run, step, waitTimeoutS, drive);
  } else {
    await drive();
    if (records(step)) {
      await warmUp();
      await record(run, step, waitTimeoutS);
    } else await warmUp();
  }
  await takeShots(run, step);
}

// ---- Comparisons inside one page ------------------------------------------------------------------

// The time between two refreshes of the display, measured on a page that does nothing.
const REFRESH = `new Promise((resolve) => {
  const times = [];
  const tick = (time) => {
    times.push(time);
    if (times.length < 31) requestAnimationFrame(tick);
    else resolve(times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)[15]);
  };
  requestAnimationFrame(tick);
})`;

/** The page stopped drawing: the comparison cannot be made, the rest of the run stands. */
class TooFewFrames extends Error {}

/** Switches the state, lets the page settle and records one slice. */
async function slice(run, script, label) {
  const { page, options } = run;
  await page.evaluate(script, { timeoutMs: 60000 });
  const wait = (frames) => page.evaluate(`__gameperf.waitPhaseFrames(${frames}, ${QUIET_MS})`, { timeoutMs: Math.max(120000, frames * 2000) });
  await cut(run, `settle:${label}`);
  await wait(SETTLE_FRAMES);
  await cut(run, label);
  const reached = await wait(options.sliceFrames);
  const capture = await cut(run, 'between');
  if (reached < options.sliceFrames) {
    throw new TooFewFrames(`the page drew only ${reached} of ${options.sliceFrames} frames: a comparison needs a page that draws continuously`);
  }
  return capture;
}

async function compare(run, refreshMs) {
  const { options, warnings } = run;
  const settings = { refreshMs, uncapped: options.uncapped, refreshUnknown: Boolean(options.attach) && !options.refreshHz };
  const shared = { sliceFrames: options.sliceFrames, settleFrames: SETTLE_FRAMES, refreshMs };
  const noteCapped = (what, capped) => {
    if (capped) warnings.push(`${what}: both states take the same number of display refreshes per frame, so a difference cannot show: use --uncapped`);
  };
  const noteLinks = (what, rounds) => {
    if (rounds.some((r) => r.off.programsLinked || r.on.programsLinked)) {
      warnings.push(`${what}: programs were linked inside the slices: the switch itself rebuilds shaders`);
    }
  };
  if (options.rounds < 6) warnings.push(`${options.rounds} rounds prove nothing: a verdict needs at least 6`);

  // Rounds between two states, the second of which stays. Null when the page stopped drawing.
  const between = async (what, label, off, on) => {
    run.restoreSwitch = on; // should the run be stopped in the middle of a slice
    try {
      const rounds = await runRounds((which) => slice(run, which === 'off' ? off : on, `${label}:${which}`), options.rounds);
      noteLinks(what, rounds);
      return rounds;
    } catch (error) {
      if (!(error instanceof TooFewFrames)) throw error;
      warnings.push(`${what} not done: ${error.message}`);
      return null;
    } finally {
      await run.page.evaluate(on, { timeoutMs: 60000 });
      run.restoreSwitch = null;
    }
  };

  const result = {};
  if (options.ab) {
    const rounds = await between('A/B', 'ab', options.ab.off, options.ab.on);
    if (rounds) {
      const { rounds: list, ...figures } = summarize(rounds, settings);
      result.ab = { ...shared, ...figures, rounds: list };
      noteCapped('A/B', figures.capped);
    }
  }
  const parts = [];
  for (const { name, hide, show } of options.ablate) {
    const rounds = await between(`ablation of "${name}"`, `ablate:${name}`, hide, show);
    if (!rounds) continue;
    parts.push(partCost(name, rounds, settings));
    noteCapped(`ablation of "${name}"`, parts.at(-1).capped);
  }
  if (parts.length) result.ablation = { ...shared, parts };
  return result;
}

// ---- The run -------------------------------------------------------------------------------------

/** The largest call site of each kind. */
function stackLines({ sites, capped }) {
  const first = sites.filter((site, i) => site.kind !== sites[i - 1]?.kind);
  return [
    ...first.map((site) => `  GL ${site.kind}: ${site.fn} x${site.count}`
      + (site.bytes === null ? '' : `, ${(site.bytes / 1048576).toFixed(1)} MB`)
      + `, ${site.ms.toFixed(1)} ms, at ${site.stack[0] ?? '(no page frame)'}`),
    ...(capped.length ? [`  GL call sites: too many to keep them all (${capped.join(', ')})`] : []),
  ];
}

function summary(result) {
  const show = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '-');
  const lines = [`renderer ${result.env.renderer}${result.env.software ? ' (software)' : ''}; timing: ${result.validity.timing}`];
  for (const { name, frames: f, stalls: s, gl, profile, stacks } of result.phases) {
    lines.push(`${name}: ${show(f.fps)} fps, p50 ${show(f.p50)} / p95 ${show(f.p95)} / p99 ${show(f.p99)} ms, `
      + `script p50 ${show(f.scriptMs.p50)} ms, stalls >50 ms ${s.over50.count} (longest ${show(s.longestMs, 0)} ms)`
      + (gl.perFrame ? `; ${show(gl.perFrame.drawCalls.p50, 0)} draws, ${show(gl.perFrame.triangles.p50, 0)} triangles per frame, `
        + `${gl.totals.programsLinked} programs linked` : ''));
    const m = f.meterUs;
    if (m) {
      lines.push(`  meter: a fixed loop took p50 ${show(m.p50, 0)} us (p05 ${show(m.p05, 0)}, p95 ${show(m.p95, 0)}, longest ${show(m.max, 0)}), `
        + `${m.count} loops, spread ${m.spread === null ? '- (too few loops: record longer)' : m.spread.toFixed(2)}`);
    }
    if (f.drawing && f.drawing.share < DRAWING_SHARE) {
      lines.push(`  drawing: ${show(f.drawing.fps)} fps (${show(f.drawing.share * 100, 0)} % of the callbacks drew)`);
    }
    if (f.openAtEnd) lines.push(`  still waiting for a frame at the end: ${show(f.openAtEnd.ms, 0)} ms`);
    const made = gl.contexts.canvas2d.created.count;
    if (made) lines.push(`  2D canvases given a context during the phase: ${made}`);
    if (profile) lines.push(...profileLines(profile));
    if (stacks) lines.push(...stackLines(stacks));
  }
  if (result.loadStacks) lines.push('while loading:', ...stackLines(result.loadStacks));
  if (result.ab) {
    const { offMedian, onMedian, medianDiffMs, wins, rounds, capped } = result.ab;
    lines.push(`A/B: off ${show(offMedian, 2)} ms, on ${show(onMedian, 2)} ms, on - off ${show(medianDiffMs, 2)} ms; `
      + `on faster in ${wins} of ${rounds.length} rounds${capped ? ' (capped)' : ''}`);
  }
  for (const part of result.ablation?.parts ?? []) {
    lines.push(`part ${part.name}: ${show(part.costMs, 2)} ms, ${show(part.drawCalls, 0)} draws, ${show(part.triangles, 0)} triangles`
      + (part.capped ? ' (capped)' : ''));
  }
  for (const scene of result.three?.scenes ?? []) {
    lines.push(`three.js scene${scene.name ? ` "${scene.name}"` : ''}: ${scene.meshes} meshes (${scene.visibleMeshes} visible), `
      + `${scene.materials.count} materials, ${scene.geometries.count} geometries, ${scene.textures.count} textures, `
      + `${scene.lights.reduce((total, light) => total + light.count, 0)} lights, ${scene.neverCulled.count} never culled`);
  }
  for (const shot of result.shots) lines.push(`shot ${shot.name}: ${shot.file} (${shot.width}x${shot.height})`);
  if (result.errors.length) lines.push(`${result.errors.length} page errors, first: ${result.errors[0].message.split('\n')[0]}`);
  for (const warning of result.validity.warnings) lines.push(`warning: ${warning}`);
  return lines.join('\n');
}

/** File names relative to the output's folder, and no home folder anywhere. */
function portable(result, options) {
  const base = options.out ? path.dirname(path.resolve(options.out)) : process.cwd();
  const at = (file) => relativePath(file, base);
  const copy = {
    ...result,
    phases: result.phases.map((p) => (p.profile ? { ...p, profile: { ...p.profile, file: at(p.profile.file) } } : p)),
    shots: result.shots.map((shot) => ({ ...shot, file: at(shot.file) })),
    ...(result.trace ? { trace: at(result.trace) } : {}),
    env: result.env.mocks ? { ...result.env, mocks: result.env.mocks.map((m) => ({ ...m, file: at(m.file) })) } : result.env,
  };
  return hideHome(copy);
}

async function emit(full, options) {
  const result = portable(full, options);
  process.stderr.write(`${summary(result)}\n`);
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (options.out) {
    await mkdir(path.dirname(path.resolve(options.out)), { recursive: true });
    await writeFile(options.out, json);
  } else process.stdout.write(json);
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return 0;
  }
  await makePlan(options);
  const comparing = Boolean(options.ab) || options.ablate.length > 0;
  const timed = comparing || options.steps.some(records);

  const warnings = [];
  if (!options.reload) {
    warnings.push('--no-reload: contexts created before the hooks are not listed, and functions the page had already stored are not counted');
  }
  const [busyBefore, power, competing] = await Promise.all([cpuBusy(500), powerState(), competingProcesses()]);
  const loadBefore = { busy: busyBefore, loadPerCore: loadPerCore() };
  const outDir = path.resolve(options.outDir ?? path.join('game-perf-out', new Date().toISOString().replace(/[:.]/g, '-')));

  const browser = options.attach ? await attach(options.attach) : await launch({
    chromePath: options.chrome,
    profile: options.profile,
    headed: options.headed,
    gpu: options.gpu,
    uncapped: options.uncapped,
    keepAutomationFlag: options.keepAutomationFlag,
    size: options.size ?? { width: 1280, height: 720 },
    dpr: options.dpr,
    extra: options.flags,
  });
  const run = {
    options, outDir, warnings, phases: [], shots: [], errors: [], events: { programs: [], marks: [] }, segment: 'load',
    profileFiles: new Set(), scripts: [], restoreSwitch: null, newTab: false, reloaded: false,
  };
  const env = {};
  const extras = {}; // the parts of the output that only some flags produce
  let gpu;
  try {
    let { cdp } = browser;
    const version = await cdp.send('Browser.getVersion');
    // Some embedded browsers (Electron, WebView2) cannot open a tab.
    const noTab = (error) => {
      warnings.push(`no blank tab for the renderer check or the reference workload: ${error.message}`);
      return null;
    };
    const localUrl = options.attach ? undefined : `http://127.0.0.1:${browser.port}/json/version`;
    gpu = await queryGpu(cdp, { localUrl }).catch(noTab);
    if (gpu && !gpu.webgl) warnings.push('this browser gives no WebGL context: a WebGL game cannot run in it (see --gpu)');
    else if (gpu && !gpu.webgl2) warnings.push('this browser gives no WebGL2 context: no reference workload');
    Object.assign(env, {
      browser: version.product,
      flags: browser.flags?.filter((f) => !f.startsWith('--user-data-dir=')) ?? null,
      renderer: gpu?.renderer ?? null,
      vendor: gpu?.vendor ?? null,
      software: gpu?.software ?? null,
      webgl2: gpu?.webgl2 ?? null,
      webgpu: gpu?.webgpu ?? null,
      gpu: options.attach ? null : options.gpu,
      headed: options.attach ? null : options.headed,
      attached: Boolean(options.attach),
      uncapped: options.attach ? null : options.uncapped,
      ...(options.refreshHz ? { refreshHz: options.refreshHz } : {}),
    });

    if (gpu?.software && timed && !options.allowSoftware) {
      const message = 'timings were asked for and the renderer is a software one: use a machine with a GPU, or --allow-software for counts';
      process.stderr.write(`error: ${message}\n`);
      await emit({ tool: 'probe', validity: { timing: 'counts-only', warnings: [message] }, env, phases: [], events: run.events, shots: [], errors: [] }, options);
      return 3;
    }
    const reference = options.reference && gpu ? await runReference(cdp, { software: gpu.software }).catch(noTab) : null;

    const page = await retryOnce(browser, () => openPage(browser, run), warnings);
    cdp = browser.cdp; // a retry connects anew
    run.page = page;
    if (options.attach) browser.restore = () => restoreAttached(browser, run);
    await page.send('Runtime.enable');
    await page.send('Log.enable').catch(() => {});
    collectErrors(page, run.errors);
    await cdp.send('Target.activateTarget', { targetId: page.targetId }).catch(() => {});
    await setViewport(cdp, page, options);
    await emulate(page, options);
    if (options.mocks.length) await installMocks(page, options.mocks);
    if (options.cpuProfile) {
      await page.send('Profiler.enable');
      await page.send('Profiler.setSamplingInterval', { interval: options.profileInterval });
    }
    // The tab still shows a blank page here: nothing of the game slows the refresh it is measured on.
    const measure = comparing && !options.attach && !options.uncapped && !options.refreshHz;
    const refreshMs = options.refreshHz ? 1000 / options.refreshHz
      : measure ? await page.evaluate(REFRESH, { timeoutMs: 10000 }).catch(() => null) : null;
    await installAndLoad(run);
    await waitReady(page, options).catch(async (error) => {
      const failed = await page.evaluate('window.__gameperf?.contextFailures() ?? []', { timeoutMs: 5000 }).catch(() => []);
      if (failed.length) error.message += `. The page got no ${failed.join(' / ')} context.`;
      throw error;
    });

    // A real window can change its inner size after loading (an infobar); fit it once more.
    if (options.headed && !options.attach && !options.fullscreen && !options.mobile) {
      const size = options.size ?? { width: 1280, height: 720 };
      await fitWindow(cdp, page, size);
    }
    const view = await page.evaluate('({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, url: location.href })');
    env.size = { width: view.width, height: view.height };
    env.dpr = view.dpr;
    env.url = view.url;
    const asked = askedSize(options);
    if (asked) {
      env.sizeAsked = asked;
      if (asked.width !== view.width || asked.height !== view.height) {
        warnings.push(`asked ${asked.width}x${asked.height}, got ${view.width}x${view.height}: the figures are for the size the page got`
          + (options.headed ? ' (is the screen large enough?)' : ''));
      }
    }

    if (options.before) await page.evaluate(options.before, { timeoutMs: options.readyTimeoutS * 1000 });
    if (options.trace) await startTrace(page);
    for (const step of options.steps) await runStep(run, step);
    if (options.trace) {
      await stopTrace(page, options.trace);
      extras.trace = path.resolve(options.trace);
    }
    if (options.three) {
      try {
        extras.three = await page.evaluate(censusExpression, { timeoutMs: 60000 });
        if (!extras.three.scenes.length) {
          warnings.push('--three: no scene announced itself: not three.js, a scene made before the hooks were there, or one in a worker');
        }
      } catch (error) {
        warnings.push(`--three: no census: ${error.message}`);
      }
    }
    if (comparing) Object.assign(extras, await compare(run, refreshMs));
    if (options.cold) {
      env.cold = await page.evaluate('__gameperf.saltInfo()');
      if (!env.cold.salted) warnings.push('--cold: no shader was salted: nothing shows that this run was cold for shaders');
    }
    // Also carries what no recorded phase saw: a run with no recording, or a failure while loading.
    const last = await cut(run, 'end');
    warnings.push(...last.warnings);
    if (options.cold && last.contexts.some((c) => c.type === 'webgpu')) warnings.push('--cold: WebGPU shaders are not salted');

    let referenceAfter = null;
    if (reference) {
      // The page under test must not draw while the reference is timed. A user's page is left alone.
      if (!options.attach) {
        // Neither the hooks, nor the --init scripts, nor the mocks belong on the blank page.
        for (const identifier of run.scripts.splice(0)) await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
        if (options.mocks.length) await page.send('Fetch.disable');
        await page.send('Page.navigate', { url: 'about:blank' });
      }
      referenceAfter = await runReference(cdp, { software: gpu.software }).catch(noTab);
    }
    const pair = (r) => (r ? { fillMs: r.fillMs, drawMs: r.drawMs } : null);
    env.reference = { beforeMs: pair(reference), afterMs: pair(referenceAfter) };
    warnings.push(...referenceDrift(reference, referenceAfter));
  } finally {
    await browser.close();
  }

  const busyAfter = await cpuBusy(500);
  const powerAfter = await powerState();
  env.load = { before: loadBefore, after: { busy: busyAfter, loadPerCore: loadPerCore() } };
  env.power = power;
  env.powerAfter = powerAfter;
  const changed = powerChange(power, powerAfter);
  if (changed) warnings.push(changed);
  env.competing = competing;
  const emulation = Object.fromEntries(Object.entries({
    cpuThrottle: options.cpuThrottle, mobile: options.mobile, network: options.network,
  }).filter(([, value]) => value !== undefined));
  if (Object.keys(emulation).length) {
    env.emulation = emulation;
    warnings.push('emulated CPU, screen or network: a proxy for the real device, not a measurement of it');
  }

  const judged = verdict({ software: gpu?.renderer ? gpu.software : null, busy: Math.max(busyBefore ?? 0, busyAfter ?? 0), power: worsePower(power, powerAfter) });
  if (options.attach && !options.refreshHz) {
    lowerTiming(judged, 'interleaved-only', 'attached browser: the refresh rate of its display is not known (see --refresh-hz)');
  }
  // What slows the page or replaces its clock leaves counts to be read, not times.
  for (const [on, reason] of [
    [options.gl === 'full', '--gl full adds overhead: use this run for counts, not for timings'],
    [options.cpuProfile, '--cpu-profile slows the page: use this run to find where the time goes, not as a timing baseline'],
    [options.stacks, '--stacks slows the page: use this run for attribution, not as a timing baseline'],
    [options.trace, '--trace slows the page: use this run for attribution, not as a timing baseline'],
    [options.virtualClock, '--virtual-clock: the page lived in made-up time: for captures, not for timings'],
  ]) if (on) lowerTiming(judged, 'counts-only', reason);
  warnings.push(...judged.reasons);
  if (!options.attach && !options.headed) warnings.push('headless run: not what a player sees; use --headed when their experience is the question');
  if (options.virtualClock) env.virtualClockFps = options.virtualClock;
  if (options.cold) {
    if (options.attach || options.profile) {
      warnings.push('--cold salts the shaders only: this browser or profile may still hold files and data of earlier visits');
    }
  }
  if (options.init.length) {
    env.init = options.init.length;
    if (!options.reload) warnings.push('--no-reload: the --init scripts ran now, after the scripts of the page');
  }
  if (options.mocks.length) {
    env.mocks = options.mocks.map(({ match, file, hits }) => ({ match, file, hits }));
    for (const { match, hits } of options.mocks) if (!hits) warnings.push(`--mock "${match}": no request matched`);
    if (options.mocks.some((m) => m.hits)) warnings.push('requests were answered from local files (--mock): load times are not those of the real server');
  }

  await emit({
    tool: 'probe',
    validity: { timing: judged.timing, warnings: [...new Set(warnings)] },
    env,
    ...(options.attach ? { attach: { newTab: run.newTab, reloaded: run.reloaded } } : {}),
    phases: run.phases,
    events: run.events,
    ...(run.loadStacks ? { loadStacks: run.loadStacks } : {}),
    ...extras,
    shots: run.shots,
    errors: run.errors,
  }, options);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  await closeAll();
  const expected = error instanceof UsageError || error.code?.startsWith('ERR_PARSE_ARGS');
  process.stderr.write(`error: ${expected ? error.message : error.stack}\n`);
  process.exitCode = 2;
}
