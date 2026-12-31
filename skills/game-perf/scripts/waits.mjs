#!/usr/bin/env node
// Is the page's main thread computing or off the processor inside its frame callbacks, and how much
// processor time does the browser's GPU process spend on the page's commands? Reads a Chrome trace
// (probe.mjs --trace).

import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { analyzeTrace, formatWaits, MissingPiece } from './lib/waits.mjs';

const HELP = `Usage:
  node scripts/waits.mjs <trace.json> [--top <n>] [--out <file>]

The trace is a Chrome trace, {"traceEvents":[...]} or a bare array, as probe.mjs --trace writes it.
Tables and verdict go to stderr, the JSON to stdout.

  --top <n>     rows per table, default 12
  --out <file>  write the JSON there instead of stdout
  --help

Tracing slows the page: read the shares and the names here, not the frame rate.

Exit codes: 0 done, 2 usage error or a file that cannot be read or parsed, 3 the trace cannot answer
(no animation-frame callbacks, no GPU process or no CrGpuMain slices).`;

async function main() {
  const { values, positionals } = parseArgs({
    options: { top: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' } },
    allowPositionals: true,
  });
  if (values.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  if (positionals.length !== 1) throw new Error('give one trace file (see --help)');
  const top = values.top === undefined ? 12 : Number(values.top);
  if (!Number.isInteger(top) || top < 1) throw new Error('--top needs a whole number of at least 1');
  let trace;
  try {
    trace = JSON.parse(await readFile(positionals[0], 'utf8'));
  } catch (error) {
    // A file over about 500 MB does not fit in one string: record a shorter trace.
    throw new Error(`cannot read the trace: ${error.message}`);
  }
  const events = Array.isArray(trace) ? trace : trace?.traceEvents;
  if (!Array.isArray(events)) throw new Error('the file is no Chrome trace: no traceEvents array');
  const result = analyzeTrace(events, { top });
  process.stderr.write(`${formatWaits(result)}\n`);
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (values.out !== undefined) await writeFile(values.out, json);
  else process.stdout.write(json);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  process.stderr.write(`error: ${error.message}\n`);
  process.exitCode = error instanceof MissingPiece ? 3 : 2;
}
