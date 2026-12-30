// Finding, starting, attaching to and closing a Chromium browser.
//
// Safety: the temporary profile is made with mkdtemp under os.tmpdir() with the prefix "game-perf-";
// only a directory made here is ever deleted, and only while its path still has that prefix; only the
// browser process spawned here is ever killed.
//
// UNTESTED: the Windows and Linux branches were written for those systems but run only on macOS.

import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect } from './cdp.mjs';

export const PROFILE_PREFIX = 'game-perf-';

/** An error the user can fix (exit code 2). */
export class UsageError extends Error {}

const MAC_APPS = [
  'Google Chrome.app/Contents/MacOS/Google Chrome',
  'Chromium.app/Contents/MacOS/Chromium',
  'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'Brave Browser.app/Contents/MacOS/Brave Browser',
  'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
];
const LINUX_NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
const WINDOWS_PATHS = [
  'Google\\Chrome\\Application\\chrome.exe',
  'Chromium\\Application\\chrome.exe',
  'Microsoft\\Edge\\Application\\msedge.exe',
  'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  'Google\\Chrome SxS\\Application\\chrome.exe',
];

export function findChrome({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (env.CHROME_PATH) return exists(env.CHROME_PATH) ? env.CHROME_PATH : null;
  let candidates = [];
  if (platform === 'darwin') {
    const roots = ['/Applications', env.HOME ? `${env.HOME}/Applications` : null].filter(Boolean);
    candidates = MAC_APPS.flatMap((app) => roots.map((root) => `${root}/${app}`));
  } else if (platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    candidates = WINDOWS_PATHS.flatMap((rel) => roots.map((root) => path.win32.join(root, rel)));
  } else {
    const dirs = (env.PATH ?? '').split(':').filter(Boolean);
    candidates = LINUX_NAMES.flatMap((name) => dirs.map((dir) => path.posix.join(dir, name)));
  }
  return candidates.find((candidate) => exists(candidate)) ?? null;
}

/** The command line of a launched browser. `userDataDir` is the profile directory to use. */
export function buildFlags(options, { platform = process.platform, userDataDir } = {}) {
  const {
    headed = false, gpu = 'auto', uncapped = false, keepAutomationFlag = false, size, dpr, extra = [],
  } = options;
  const features = { 'disable-features': ['CalculateNativeWinOcclusion'], 'enable-features': [] };
  const flags = [
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--enable-precise-memory-info', // without it performance.memory is bucketed and rarely updated
    // The browser itself must not talk to the network: only the page under test does.
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
  ];
  if (!keepAutomationFlag) flags.push('--disable-blink-features=AutomationControlled');
  // A fresh profile must not ask for the system keychain.
  if (platform === 'darwin') flags.push('--use-mock-keychain');
  if (platform === 'linux') flags.push('--password-store=basic');
  if (!headed) {
    flags.push('--headless=new', '--enable-gpu', '--ignore-gpu-blocklist');
    // Lets a machine without a GPU fall back to SwiftShader instead of having no WebGL at all.
    // The software renderer is then detected and reported like any other.
    if (gpu === 'auto') flags.push('--enable-unsafe-swiftshader');
  }
  if (gpu === 'auto') {
    if (platform === 'darwin') flags.push('--use-angle=metal');
    // Windows: ANGLE picks D3D11 itself. Linux: keep the default and record the renderer string.
  } else if (gpu === 'swiftshader') {
    flags.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  } else {
    flags.push(`--use-angle=${gpu}`);
  }
  if (uncapped) flags.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
  if (size) flags.push(`--window-size=${size.width},${size.height}`);
  if (headed && dpr) flags.push(`--force-device-scale-factor=${dpr}`);
  // Chrome keeps only the last of a repeated feature list, so the lists are merged.
  for (const flag of extra) {
    const match = /^--(disable-features|enable-features)=(.*)$/.exec(flag);
    if (match) features[match[1]].push(match[2]);
    else flags.push(flag);
  }
  for (const [name, list] of Object.entries(features)) if (list.length) flags.push(`--${name}=${list.join(',')}`);
  flags.push('about:blank');
  return flags;
}

export function isOwnedProfilePath(dir, root = tmpdir()) {
  return typeof dir === 'string' && dir.startsWith(path.join(root, PROFILE_PREFIX));
}

async function removeProfile(dir) {
  if (!isOwnedProfilePath(dir)) return;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      return;
    } catch {
      // Helper processes may still be writing for a moment.
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
  process.stderr.write(`warning: could not remove the temporary profile ${dir}\n`);
}

const live = new Set();
let cleanupInstalled = false;

export async function closeAll() {
  await Promise.allSettled([...live].map((browser) => browser.close()));
}

function installCleanup() {
  if (cleanupInstalled) return;
  cleanupInstalled = true;
  let stopping = false;
  const stop = (code) => {
    if (stopping) process.exit(code); // a second signal: the exit handler below kills at once
    stopping = true;
    closeAll().finally(() => process.exit(code));
  };
  // UNTESTED on Windows: SIGTERM and SIGHUP are not delivered there; Ctrl+C raises SIGINT.
  process.on('SIGINT', () => stop(130));
  process.on('SIGTERM', () => stop(143));
  process.on('SIGHUP', () => stop(129)); // the terminal was closed
  for (const event of ['uncaughtException', 'unhandledRejection']) {
    process.on(event, (error) => {
      process.stderr.write(`error: ${error?.stack ?? error}\n`);
      stop(2);
    });
  }
  process.on('exit', () => {
    for (const browser of live) browser.killNow();
  });
}

const exited = (child) => child.exitCode !== null || child.signalCode !== null;

function waitForExit(child, timeoutMs) {
  if (exited(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off('exit', done);
      resolve(false);
    }, timeoutMs);
    child.once('exit', done);
  });
}

async function readPortFile(userDataDir, child, spawnedAt, failure, timeoutMs = 30000) {
  const file = path.join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      // A reused profile may hold a stale file from an earlier run.
      if ((await stat(file)).mtimeMs >= spawnedAt - 2000) {
        const [port, wsPath] = (await readFile(file, 'utf8')).split('\n');
        if (Number(port) > 0 && wsPath) return { port: Number(port), wsPath: wsPath.trim() };
      }
    } catch {
      // Not there yet.
    }
    if (failure.error || exited(child)) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const why = failure.error?.message ?? (exited(child) ? 'it exited' : 'it did not open a debugging port');
  throw new UsageError(`the browser did not start: ${why}. `
    + 'Running as root or in a container may need --flag=--no-sandbox; a --profile already in use cannot be reused.'
    + (failure.stderr ? `\n${failure.stderr.trim().split('\n').slice(-5).join('\n')}` : ''));
}

/**
 * Starts a browser and connects to it. Options: chromePath, profile, headed, gpu, uncapped,
 * keepAutomationFlag, size, dpr, extra (additional flags).
 */
export async function launch(options = {}) {
  const executable = options.chromePath ?? findChrome();
  if (!executable || !existsSync(executable)) {
    throw new UsageError(options.chromePath || process.env.CHROME_PATH
      ? `no browser at ${options.chromePath ?? process.env.CHROME_PATH}`
      : 'no Chromium browser found: install Chrome or Edge, or set CHROME_PATH or --chrome');
  }
  installCleanup();
  const ownsProfile = !options.profile;
  const userDataDir = options.profile ? path.resolve(options.profile) : await mkdtemp(path.join(tmpdir(), PROFILE_PREFIX));
  const flags = buildFlags(options, { userDataDir });
  const failure = { error: null, stderr: '' };
  const spawnedAt = Date.now();
  const child = spawn(executable, flags, { stdio: ['ignore', 'ignore', 'pipe'] });
  child.on('error', (error) => { failure.error = error; });
  child.stderr.on('data', (chunk) => { failure.stderr = (failure.stderr + chunk).slice(-4000); });

  let closing = null;
  let wsUrl = null;
  const browser = {
    executable,
    flags,
    userDataDir,
    ownsProfile,
    process: child,
    cdp: null,
    port: null,
    async reconnect() {
      browser.cdp.close();
      browser.cdp = await connect(wsUrl);
    },
    close() {
      closing ??= (async () => {
        if (browser.cdp && !browser.cdp.closed) {
          await browser.cdp.send('Browser.close', {}, undefined, { timeoutMs: 3000 }).catch(() => {});
          browser.cdp.close();
          await waitForExit(child, 5000);
        }
        if (!exited(child) && !failure.error) {
          child.kill('SIGKILL');
          await waitForExit(child, 3000);
        }
        child.stderr.destroy(); // a lingering helper process must not keep this one alive
        if (ownsProfile) await removeProfile(userDataDir);
        live.delete(browser);
      })();
      return closing;
    },
    killNow() {
      if (!exited(child)) child.kill('SIGKILL');
      if (ownsProfile && isOwnedProfilePath(userDataDir)) {
        try {
          rmSync(userDataDir, { recursive: true, force: true });
        } catch {
          // Nothing more can be done while exiting.
        }
      }
    },
  };
  live.add(browser);
  try {
    const { port, wsPath } = await readPortFile(userDataDir, child, spawnedAt, failure);
    browser.port = port;
    wsUrl = `ws://127.0.0.1:${port}${wsPath}`;
    browser.cdp = await connect(wsUrl);
    return browser;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export function normalizeEndpoint(endpoint) {
  const url = new URL(/^[a-z]+:\/\//i.test(endpoint) ? endpoint : `http://${endpoint}`);
  if (url.protocol === 'ws:') url.protocol = 'http:';
  if (url.protocol === 'wss:') url.protocol = 'https:';
  return url.origin;
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/**
 * Connects to a browser that is already running. close() runs `restore`, if one was set, to leave the
 * pages as they were found, and disconnects; it also runs on a signal or a thrown error.
 */
export async function attach(endpoint) {
  let base;
  let version;
  let targets;
  try {
    base = normalizeEndpoint(endpoint);
    version = await fetchJson(`${base}/json/version`);
    targets = await fetchJson(`${base}/json/list`);
  } catch (error) {
    throw new UsageError(`cannot reach a DevTools endpoint at ${endpoint} (${error.cause?.code ?? error.message}). `
      + 'Start the app with --remote-debugging-port and, for Chrome, its own --user-data-dir.');
  }
  // Through a forwarded port (Android) the reported host may differ from the one that was reached.
  const ws = new URL(version.webSocketDebuggerUrl);
  ws.host = new URL(base).host;
  installCleanup();
  let closing = null;
  // Tabs opened through this connection are closed with it: they outlive a disconnect.
  const opened = new Set();
  const open = async () => {
    const cdp = await connect(ws.href);
    const send = cdp.send.bind(cdp);
    cdp.send = async (method, params, ...rest) => {
      const result = await send(method, params, ...rest);
      if (method === 'Target.createTarget') opened.add(result.targetId);
      if (method === 'Target.closeTarget') opened.delete(params.targetId);
      return result;
    };
    return cdp;
  };
  const browser = {
    cdp: await open(),
    version,
    pages: targets.filter((t) => t.type === 'page' && !t.url.startsWith('devtools://')),
    restore: null,
    async reconnect() {
      browser.cdp.close();
      browser.cdp = await open();
    },
    close() {
      closing ??= (async () => {
        try {
          if (browser.restore && !browser.cdp.closed) await browser.restore();
          for (const targetId of [...opened]) {
            await browser.cdp.send('Target.closeTarget', { targetId }, undefined, { timeoutMs: 3000 }).catch(() => {});
          }
        } finally {
          browser.cdp.close();
          live.delete(browser);
        }
      })();
      return closing;
    },
    killNow() {}, // not ours to kill
  };
  live.add(browser);
  return browser;
}

/**
 * Runs an action on a browser; when the browser did not answer, connects anew and tries once more,
 * and says so in `warnings`.
 */
export async function retryOnce(browser, action, warnings) {
  try {
    return await action();
  } catch (error) {
    if (!/no answer within|connection (closed|failed)/.test(error.message)) throw error;
    warnings.push(`the browser did not answer (${error.message}): connected again and retried once`);
    await browser.reconnect();
    return action();
  }
}
