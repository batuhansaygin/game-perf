import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { answer, loadMocks, parseMock, urlPattern } from '../skills/game-perf/scripts/lib/mock.mjs';

test('the split is at the last "="', () => {
  assert.deepEqual(parseMock('weather?city=x=data.json'), { match: 'weather?city=x', file: 'data.json' });
  for (const bad of ['nothing', '=file', 'text=']) assert.throws(() => parseMock(bad), /--mock needs/);
});

test('the pattern takes the text literally', () => {
  assert.equal(urlPattern('a*b?c\\d'), '*a\\*b\\?c\\\\d*');
});

test('a matching request is answered from the file, others continue', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gpmock-'));
  try {
    const file = path.join(dir, 'config.json');
    await writeFile(file, '{"a":1}');
    const mocks = await loadMocks([`/remote/config=${file}`]);
    await assert.rejects(loadMocks([`x=${path.join(dir, 'missing')}`]), /cannot read/);

    const request = { url: 'http://x/remote/config?v=2', method: 'GET', headers: { Origin: 'http://game' } };
    const [method, params] = answer(mocks, { requestId: '1', request });
    assert.equal(method, 'Fetch.fulfillRequest');
    assert.equal(params.responseCode, 200);
    assert.equal(Buffer.from(params.body, 'base64').toString(), '{"a":1}');
    const headers = Object.fromEntries(params.responseHeaders.map((h) => [h.name, h.value]));
    assert.equal(headers['Content-Type'], 'application/json');
    assert.equal(headers['Access-Control-Allow-Origin'], 'http://game');
    assert.equal(mocks[0].hits, 1);

    const [preflight, options] = answer(mocks, { requestId: '2', request: { ...request, method: 'OPTIONS' } });
    assert.equal(preflight, 'Fetch.fulfillRequest');
    assert.equal(options.responseCode, 204);
    assert.equal(mocks[0].hits, 1);

    assert.deepEqual(answer(mocks, { requestId: '3', request: { url: 'http://x/other', headers: {} } }), ['Fetch.continueRequest', { requestId: '3' }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
