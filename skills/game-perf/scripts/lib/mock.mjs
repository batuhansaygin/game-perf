// --mock: answers matching requests of the page with a local file, through the CDP Fetch domain.
// Requests of workers and service workers do not pass through the page's session and are not answered.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { UsageError } from './chrome.mjs';

const TYPES = {
  '.json': 'application/json',
  '.js': 'text/javascript',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
};

/** "<url substring>=<file>". Split at the last "=", because URLs with a query hold "=" themselves. */
export function parseMock(spec) {
  const at = spec.lastIndexOf('=');
  if (at < 1 || at === spec.length - 1) throw new UsageError(`--mock needs <url substring>=<file>, got "${spec}"`);
  return { match: spec.slice(0, at), file: spec.slice(at + 1) };
}

export async function loadMocks(specs) {
  return Promise.all(specs.map(async (spec) => {
    const { match, file } = parseMock(spec);
    let bytes;
    try {
      bytes = await readFile(file);
    } catch (error) {
      throw new UsageError(`--mock: cannot read ${file}: ${error.message}`);
    }
    const contentType = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    return { match, file, contentType, body: bytes.toString('base64'), hits: 0 };
  }));
}

/** A Fetch urlPattern that matches any URL holding the text. */
export const urlPattern = (match) => `*${match.replace(/[\\*?]/g, '\\$&')}*`;

/** The CDP call that answers one paused request. */
export function answer(mocks, { requestId, request }) {
  const mock = mocks.find((m) => request.url.includes(m.match));
  if (!mock) return ['Fetch.continueRequest', { requestId }];
  const header = (name) => Object.entries(request.headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];
  const origin = header('origin');
  // The page may live on another origin than the address it asks.
  const cors = {
    'Access-Control-Allow-Origin': origin ?? '*',
    ...(origin ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
  };
  const response = (responseCode, headers, body) => ['Fetch.fulfillRequest', {
    requestId,
    responseCode,
    responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
    ...(body === undefined ? {} : { body }),
  }];
  // UNTESTED: whether the browser shows a preflight to the Fetch domain at all.
  if (request.method === 'OPTIONS') {
    return response(204, {
      ...cors,
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE',
      'Access-Control-Allow-Headers': header('access-control-request-headers') ?? '*',
    });
  }
  mock.hits++;
  return response(200, { ...cors, 'Content-Type': mock.contentType, 'Cache-Control': 'no-store' }, mock.body);
}

export async function installMocks(page, mocks) {
  page.on('Fetch.requestPaused', (event) => {
    // A request may be gone by the time it is answered (a navigation): nothing to do then.
    page.send(...answer(mocks, event)).catch(() => {});
  });
  await page.send('Fetch.enable', { patterns: mocks.map((m) => ({ urlPattern: urlPattern(m.match), requestStage: 'Request' })) });
}
