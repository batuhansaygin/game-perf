import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { hideHome, relativePath } from '../skills/game-perf/scripts/lib/paths.mjs';

const home = path.resolve(os.tmpdir(), 'someone');
const inHome = (...parts) => path.join(home, ...parts);
const outside = path.resolve(os.tmpdir(), 'elsewhere');

test('a file is named from the output folder, never through the home folder', () => {
  assert.equal(relativePath(inHome('game', 'out', 'a.png'), inHome('game'), home), path.join('out', 'a.png'));
  assert.equal(relativePath(path.join(outside, 'a.png'), outside, home), 'a.png');
  assert.equal(relativePath(inHome('shots', 'a.png'), outside, home), `~${path.sep}${path.join('shots', 'a.png')}`);
  assert.ok(!relativePath(path.join(outside, 'a.png'), inHome('game'), home).includes('someone'));
});

test('the home folder is written "~" in every string', () => {
  const value = {
    url: pathToFileURL(inHome('game', 'index.html')).href,
    errors: [{ message: `cannot read ${inHome('a.json')}`, line: 3 }],
    none: null,
  };
  const clean = hideHome(value, home);
  assert.ok(!JSON.stringify(clean).includes('someone'), JSON.stringify(clean));
  assert.match(clean.url, /^file:\/\/.*~\/game\/index\.html$/);
  assert.deepEqual([clean.errors[0].line, clean.none], [3, null]);
});
