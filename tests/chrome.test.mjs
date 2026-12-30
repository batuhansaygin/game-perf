import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildFlags, findChrome, isOwnedProfilePath, normalizeEndpoint, retryOnce } from '../skills/game-perf/scripts/lib/chrome.mjs';

const flags = (options, platform = 'darwin') => buildFlags(options, { platform, userDataDir: '/p' });

test('headless on macOS uses the real GPU', () => {
  const list = flags({});
  for (const expected of [
    '--remote-debugging-port=0', '--user-data-dir=/p', '--headless=new', '--enable-gpu', '--use-angle=metal',
    '--disable-blink-features=AutomationControlled', '--disable-features=CalculateNativeWinOcclusion',
    '--disable-background-networking',
  ]) assert.ok(list.includes(expected), expected);
  assert.equal(list.at(-1), 'about:blank');
});

test('headed adds no headless flags and forces the scale factor', () => {
  const list = flags({ headed: true, dpr: 2, size: { width: 800, height: 600 } });
  assert.ok(!list.some((f) => f.startsWith('--headless') || f === '--ignore-gpu-blocklist'));
  assert.ok(list.includes('--force-device-scale-factor=2'));
  assert.ok(list.includes('--window-size=800,600'));
});

test('the graphics backend', () => {
  assert.ok(!flags({}, 'linux').some((f) => f.startsWith('--use-angle')), 'Linux keeps the default');
  assert.ok(!flags({}, 'win32').some((f) => f.startsWith('--use-angle')), 'Windows keeps the default');
  assert.ok(flags({ gpu: 'd3d11' }, 'win32').includes('--use-angle=d3d11'));
  const software = flags({ gpu: 'swiftshader' });
  assert.ok(software.includes('--use-angle=swiftshader') && software.includes('--enable-unsafe-swiftshader'));
  assert.ok(!software.includes('--use-angle=metal'));
});

test('uncapped, automation flag and merged feature lists', () => {
  const list = flags({ uncapped: true, keepAutomationFlag: true, extra: ['--disable-features=Foo', '--no-sandbox', '--enable-features=Bar'] });
  assert.ok(list.includes('--disable-frame-rate-limit') && list.includes('--disable-gpu-vsync'));
  assert.ok(!list.includes('--disable-blink-features=AutomationControlled'));
  assert.ok(list.includes('--disable-features=CalculateNativeWinOcclusion,Foo'));
  assert.ok(list.includes('--enable-features=Bar'));
  assert.ok(list.includes('--no-sandbox'));
});

test('findChrome looks where each system keeps browsers', () => {
  const find = (platform, env, present) => findChrome({ platform, env, exists: (p) => present.includes(p) });
  const mac = '/Applications/Chromium.app/Contents/MacOS/Chromium';
  assert.equal(find('darwin', {}, [mac]), mac);
  assert.equal(find('linux', { PATH: '/usr/local/bin:/usr/bin' }, ['/usr/bin/chromium-browser']), '/usr/bin/chromium-browser');
  const edge = 'C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe';
  assert.equal(find('win32', { 'ProgramFiles(x86)': 'C:\\PF86' }, [edge]), edge);
  assert.equal(find('linux', { CHROME_PATH: '/opt/c', PATH: '/usr/bin' }, ['/opt/c', '/usr/bin/chromium']), '/opt/c');
  assert.equal(find('linux', { CHROME_PATH: '/missing', PATH: '/usr/bin' }, ['/usr/bin/chromium']), null);
  assert.equal(find('linux', { PATH: '/usr/bin' }, []), null);
});

test('only a profile made here may be deleted', () => {
  const root = os.tmpdir();
  assert.equal(isOwnedProfilePath(path.join(root, 'game-perf-abc123')), true);
  assert.equal(isOwnedProfilePath(path.join(root, 'other')), false);
  assert.equal(isOwnedProfilePath(path.join(root, 'x', 'game-perf-abc')), false);
  assert.equal(isOwnedProfilePath(path.join(root, '..', 'game-perf-abc')), false);
  assert.equal(isOwnedProfilePath(undefined), false);
});

test('endpoints are normalised to an http origin', () => {
  assert.equal(normalizeEndpoint('127.0.0.1:9222'), 'http://127.0.0.1:9222');
  assert.equal(normalizeEndpoint('http://127.0.0.1:9222/'), 'http://127.0.0.1:9222');
  assert.equal(normalizeEndpoint('ws://localhost:9222/devtools/browser/x'), 'http://localhost:9222');
});

test('a call the browser did not answer is tried once more on a new connection', async () => {
  let connects = 0;
  const browser = { async reconnect() { connects++; } };
  const failing = (times, message) => {
    let left = times;
    return async () => {
      if (left-- > 0) throw new Error(message);
      return 'page';
    };
  };
  const warnings = [];
  assert.equal(await retryOnce(browser, failing(1, 'Target.getTargets: no answer within 10000 ms'), warnings), 'page');
  assert.equal(connects, 1);
  assert.match(warnings[0], /no answer within 10000 ms.*retried once/);
  await assert.rejects(retryOnce(browser, failing(2, 'x: no answer within 1 ms'), []), /no answer/);
  await assert.rejects(retryOnce(browser, failing(1, 'no page at x'), []), /no page/);
  assert.equal(connects, 2);
});
