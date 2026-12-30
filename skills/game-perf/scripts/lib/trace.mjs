// --trace: a full Chrome trace over the CDP Tracing domain, streamed to a file. It opens in
// chrome://tracing, in Perfetto and in the performance panel of the developer tools.

import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';

const CATEGORIES = [
  'devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame',
  'disabled-by-default-v8.cpu_profiler', 'v8.execute', 'toplevel', 'blink.user_timing', 'loading', 'gpu', 'viz', 'cc',
];
const CHUNK = 1 << 20;

export async function startTrace(page) {
  await page.send('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { includedCategories: CATEGORIES } });
}

export async function stopTrace(page, file, { timeoutMs = 120000 } = {}) {
  let off;
  let timer;
  const complete = new Promise((resolve, reject) => {
    off = page.on('Tracing.tracingComplete', resolve);
    timer = setTimeout(() => reject(new Error(`the trace did not arrive within ${timeoutMs} ms`)), timeoutMs);
  });
  let stream;
  try {
    await page.send('Tracing.end');
    ({ stream } = await complete);
  } finally {
    off();
    clearTimeout(timer);
  }
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  const handle = await open(file, 'w');
  try {
    for (;;) {
      const { data, eof, base64Encoded } = await page.send('IO.read', { handle: stream, size: CHUNK }, { timeoutMs });
      await handle.write(base64Encoded ? Buffer.from(data, 'base64') : data);
      if (eof) break;
    }
  } finally {
    await handle.close();
    await page.send('IO.close', { handle: stream }).catch(() => {});
  }
}
