#!/usr/bin/env node
// Frame-time statistics from any source, and verdicts that do not call noise an improvement.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { buildPhase } from './lib/report.mjs';
import { abVerdict, frameStats, median, roundsVerdict, stallStats } from './lib/stats.mjs';

const HELP = `Usage:
  node compare.mjs stats  <file...> [--phase <name>] [--column <name>] [--unit ms|s|us|ns]
  node compare.mjs ab     --a <files...> --b <files...> [--phase <name>] [--min-effect 2] [--same <files...>]
  node compare.mjs ab     --run <probe-run.json> [--min-effect 2] [--same <probe-run.json...>]
  node compare.mjs budget --run <run.json> --budget <budget.json>
  node compare.mjs budget --run <run.json> --write <budget.json> [--headroom 5]

Inputs: a probe run, a hooks.js capture, a text file with one frame time per line,
a CSV with a header, or an Android "dumpsys gfxinfo <package> framestats" dump.

Flags:
  --phase <name>       phase of a probe run (default: the first with frames)
  --column <name>      CSV column that holds the frame times
  --unit <ms|s|us|ns>  unit of text and CSV inputs (default ms)
  --format <name>      auto (default), json, text, csv or gfxinfo
  --a, --b <files...>  the runs of the two states, ab only
  --run <file>         budget: the run to check; ab: an interleaved probe run
  --min-effect <pct>   smallest median change that counts (default 2)
  --same <files...>    ab: measurements of one unchanged build: their spread raises the smallest
                       change that counts. With --run: interleaved runs whose two states were the same
  --budget <file>      limits to check the run against
  --write <file>       make a budget from the run (counts only, no milliseconds)
  --headroom <pct>     room added to each written limit (default 5)
  --out <file>         write the JSON there instead of stdout
  --help

ab gives a timing verdict only at p <= 0.05: an exact sign test over interleaved rounds (at least 6),
an exact rank-sum permutation test over separate runs (at least 4 + 4, else too-few-runs). Counts
(draw calls, triangles, programs, upload bytes) are compared too and do not change the exit code.

Exit codes: 0 done, 1 regression or budget breach, 2 usage error,
3 the runs cannot carry a timing verdict (ab on a counts-only run, or on separate
runs marked interleaved-only).`;

const OPTIONS = {
  a: { type: 'string', multiple: true },
  b: { type: 'string', multiple: true },
  same: { type: 'string', multiple: true },
  run: { type: 'string' },
  budget: { type: 'string' },
  write: { type: 'string' },
  headroom: { type: 'string' },
  phase: { type: 'string' },
  column: { type: 'string' },
  unit: { type: 'string' },
  format: { type: 'string' },
  'min-effect': { type: 'string' },
  out: { type: 'string' },
  help: { type: 'boolean' },
};

const INPUT_FLAGS = ['phase', 'column', 'unit', 'format'];
const COMMAND_FLAGS = {
  stats: [...INPUT_FLAGS, 'out'],
  ab: [...INPUT_FLAGS, 'a', 'b', 'same', 'run', 'min-effect', 'out'],
  budget: ['run', 'budget', 'write', 'headroom', 'out'],
};

const UNIT_MS = { ms: 1, s: 1000, us: 0.001, ns: 0.000001 };
const PROFILE_MARKER = '---PROFILEDATA---';
const AB_METRICS = [
  { name: 'p50', lowerIsBetter: true },
  { name: 'p95', lowerIsBetter: true },
  { name: 'p99', lowerIsBetter: true },
  { name: 'low1pct', lowerIsBetter: false },
  { name: 'frozenMs', lowerIsBetter: true },
];
const COUNT_METRICS = {
  drawCalls: 'gl.perFrame.drawCalls.p50',
  triangles: 'gl.perFrame.triangles.p50',
  programsLinked: 'gl.totals.programsLinked',
  textureUploadBytes: 'gl.totals.textureUploadBytes',
  bufferUploadBytes: 'gl.totals.bufferUploadBytes',
};

const say = (line) => process.stderr.write(`${line}\n`);
const show = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '-');

function readText(file) {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

function readJson(file) {
  try {
    return JSON.parse(readText(file));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
}

function numberFlag(values, name, fallback) {
  if (values[name] === undefined) return fallback;
  const number = Number(values[name]);
  if (values[name].trim() === '' || !Number.isFinite(number) || number < 0) {
    throw new Error(`--${name} needs a number of 0 or more, got "${values[name]}"`);
  }
  return number;
}

function splitRow(line, delimiter) {
  const cells = [''];
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') cells[cells.length - 1] += line[++i];
      else quoted = !quoted;
    } else if (c === delimiter && !quoted) cells.push('');
    else cells[cells.length - 1] += c;
  }
  return cells.map((cell) => cell.trim());
}

const dataLines = (text) => text
  .split(/\r?\n/)
  .map((line, index) => ({ line: line.trim(), number: index + 1 }))
  .filter(({ line }) => line !== '' && !line.startsWith('#'));

function parseNumbers(file, text) {
  return dataLines(text).map(({ line, number }) => {
    const value = Number(line);
    if (!Number.isFinite(value)) throw new Error(`${file}: line ${number} is not a number: "${line.slice(0, 40)}"`);
    return value;
  });
}

function parseCsv(file, text, column, warnings) {
  const [header, ...rows] = dataLines(text);
  if (!header) throw new Error(`${file}: empty file`);
  const delimiter = [',', ';', '\t'].reduce((best, d) => (
    header.line.split(d).length > header.line.split(best).length ? d : best
  ));
  const names = splitRow(header.line, delimiter);
  if (column === undefined && names.length > 1) {
    throw new Error(`${file}: pick a column with --column; the header has: ${names.join(', ')}`);
  }
  const at = column === undefined ? 0 : names.indexOf(column);
  if (at < 0) throw new Error(`${file}: no column "${column}"; the header has: ${names.join(', ')}`);
  const values = [];
  for (const { line, number } of rows) {
    const cells = splitRow(line, delimiter);
    // Empty cells after the last column are a trailing delimiter; anything else shifts the columns.
    if (cells.slice(names.length).some((extra) => extra !== '')) {
      throw new Error(`${file}: line ${number} has ${cells.length} cells, the header has ${names.length} (a decimal comma in a comma-separated file?)`);
    }
    let cell = cells[at] ?? '';
    // Spreadsheets with a decimal comma separate their cells with ";" or a tab.
    if (delimiter !== ',' && /^-?\d+,\d+$/.test(cell)) cell = cell.replace(',', '.');
    if (cell !== '' && Number.isFinite(Number(cell))) values.push(Number(cell));
  }
  if (values.length < rows.length) warnings.push(`${rows.length - values.length} rows without a number were skipped`);
  return values;
}

function parseGfxinfo(file, text, warnings) {
  const intervals = [];
  let inside = false;
  let columns = null;
  let found = false;
  let skipped = 0;
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
    if (line === PROFILE_MARKER) {
      inside = !inside;
      columns = null;
    } else if (inside && line !== '') {
      const cells = line.split(',');
      if (!columns) {
        const at = (name) => cells.indexOf(name);
        if (at('Flags') >= 0 && at('IntendedVsync') >= 0 && at('FrameCompleted') >= 0) {
          columns = { flags: at('Flags'), start: at('IntendedVsync'), end: at('FrameCompleted') };
          found = true;
        }
        continue;
      }
      const start = Number(cells[columns.start]);
      const end = Number(cells[columns.end]);
      if (Number(cells[columns.flags]) === 0 && start > 0 && end > start) intervals.push((end - start) / 1e6);
      else skipped++;
    }
  }
  if (!found) throw new Error(`${file}: no framestats rows between ${PROFILE_MARKER} markers`);
  if (skipped) warnings.push(`${skipped} rows skipped (Flags not 0, or not completed)`);
  warnings.push('gfxinfo frame times are durations (IntendedVsync to FrameCompleted), not gaps between frames: fps and stall times are not wall-clock figures');
  return intervals;
}

const frameCount = (phase) => phase.frames?.count ?? phase.frames?.intervals?.length ?? 0;

function pickPhase(file, phases, wanted) {
  const phase = wanted === undefined
    ? phases.find((p) => frameCount(p) > 0)
    : phases.find((p) => p.name === wanted);
  if (!phase) {
    const names = phases.map((p) => p.name).join(', ') || 'none';
    throw new Error(wanted === undefined
      ? `${file}: no phase has frames (phases: ${names})`
      : `${file}: no phase "${wanted}" (phases: ${names})`);
  }
  return phase;
}

// What hooks.js hands out: raw arrays and timestamps.
const isCapture = (json) => ['intervals', 'intervalStarts', 'frames'].every((key) => Array.isArray(json[key]));

function countsOf(phase) {
  const entries = Object.entries(COUNT_METRICS).map(([name, path]) => [name, resolvePath(phase, path)]);
  return Object.fromEntries(entries.filter(([, value]) => Number.isFinite(value)));
}

function detectFormat(text, column) {
  if (/^\s*[{[]/.test(text)) return 'json';
  if (text.includes(PROFILE_MARKER)) return 'gfxinfo';
  const first = dataLines(text)[0];
  return column === undefined && first && Number.isFinite(Number(first.line)) ? 'text' : 'csv';
}

/** Reads one run of any input kind. `intervals` is null when only stored figures exist. */
function loadRun(file, values) {
  const text = readText(file);
  const format = values.format && values.format !== 'auto' ? values.format : detectFormat(text, values.column);
  const scale = UNIT_MS[values.unit ?? 'ms'];
  const run = { file, source: format, phase: null, intervals: null, frames: null, stalls: null, timing: null, counts: {}, warnings: [] };

  if (format === 'json') {
    const json = readJson(file);
    if (Array.isArray(json)) {
      run.intervals = json;
    } else if (isCapture(json)) {
      // The same figures the probe would give: idle gaps keep stalls at their real times.
      const phase = buildPhase(json, { name: json.name });
      run.source = 'hooks';
      run.intervals = json.intervals;
      run.frames = phase.frames;
      run.stalls = phase.stalls;
      run.counts = countsOf(phase);
    } else if (Array.isArray(json.intervals)) {
      run.source = 'hooks';
      run.intervals = json.intervals;
    } else if (Array.isArray(json.phases) || json.frames) {
      const phase = Array.isArray(json.phases) ? pickPhase(file, json.phases, values.phase) : json;
      run.source = 'probe';
      run.phase = phase.name ?? null;
      run.intervals = phase.frames?.intervals ?? null;
      run.frames = phase.frames ?? null;
      run.stalls = phase.stalls ?? null;
      run.counts = countsOf(phase);
      run.timing = json.validity?.timing ?? null;
    } else {
      throw new Error(`${file}: no frame data (expected phases[] or intervals[])`);
    }
  } else if (format === 'gfxinfo') {
    run.intervals = parseGfxinfo(file, text, run.warnings);
  } else if (format === 'text') {
    run.intervals = parseNumbers(file, text).map((v) => v * scale);
  } else if (format === 'csv') {
    run.intervals = parseCsv(file, text, values.column, run.warnings).map((v) => v * scale);
  } else {
    throw new Error(`unknown --format "${format}"`);
  }

  if (run.intervals) {
    const kept = run.intervals.filter((v) => Number.isFinite(v) && v >= 0);
    if (kept.length < run.intervals.length) run.warnings.push(`${run.intervals.length - kept.length} values that are not frame times were dropped`);
    run.intervals = kept;
    if (kept.length === 0 && !run.frames?.count) throw new Error(`${file}: no frame times in this file`);
  }
  if (run.timing === 'counts-only') run.warnings.push('the run is marked counts-only: its milliseconds mean nothing');
  if (run.timing === 'interleaved-only') run.warnings.push('the run is marked interleaved-only: trust its counts and interleaved A/B, not timings compared across runs');
  return run;
}

function printWarnings(label, warnings) {
  for (const warning of warnings) say(`warning: ${label}: ${warning}`);
}

function table(header, rows) {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const row of [header, ...rows]) {
    say(row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join('  '));
  }
}

function stats(files, values) {
  if (files.length === 0) throw new Error('stats needs at least one file');
  const runs = files.map((file) => {
    const run = loadRun(file, values);
    // Figures stored by the probe win: they keep its time base for atMs and smoothAfterMs.
    const frames = { ...(run.frames ?? frameStats(run.intervals)) };
    delete frames.intervals;
    const stalls = run.stalls ?? (run.intervals ? stallStats(run.intervals) : null);
    return { file, source: run.source, phase: run.phase, frames, stalls, warnings: run.warnings };
  });
  table(
    ['file', 'count', 'fps', 'p50', 'p95', 'p99', 'max', '1% low', '>50', '>100', '>250', 'longest', 'frozen'],
    runs.map(({ file, frames: f, stalls: s }) => [
      basename(file), String(f.count), show(f.fps), show(f.p50), show(f.p95), show(f.p99), show(f.max), show(f.low1pct),
      show(s?.over50?.count, 0), show(s?.over100?.count, 0), show(s?.over250?.count, 0), show(s?.longestMs), show(s?.frozenMs),
    ]),
  );
  for (const run of runs) printWarnings(basename(run.file), run.warnings);
  return { code: 0, json: { command: 'stats', runs } };
}

const validity = (reason) => (reason ? { valid: false, reason } : { valid: true });

/** Counts have no noise to speak of: they are lower, higher or the same, or they overlap. */
function countChange(aValues, bValues) {
  const a = aValues.filter(Number.isFinite);
  const b = bValues.filter(Number.isFinite);
  if (!a.length || !b.length) return null;
  const aMedian = median(a);
  const bMedian = median(b);
  const change = Math.max(...b) < Math.min(...a) ? 'lower'
    : Math.min(...b) > Math.max(...a) ? 'higher'
      : [...a, ...b].every((v) => v === a[0]) ? 'same' : 'mixed';
  return { aMedian, bMedian, diffPct: aMedian ? ((bMedian - aMedian) / aMedian) * 100 : null, change };
}

function countChanges(names, a, b) {
  const changes = Object.fromEntries(names.map((name) => [name, countChange(a(name), b(name))]).filter(([, value]) => value));
  for (const [name, c] of Object.entries(changes)) say(`count ${name}: ${show(c.aMedian, 0)} -> ${show(c.bMedian, 0)} ${c.change}`);
  return changes;
}

function roundsOf(file, values) {
  const json = readJson(file);
  const block = json.ab ?? (Array.isArray(json.phases)
    ? (values.phase === undefined ? json.phases.find((p) => p.ab) : pickPhase(file, json.phases, values.phase))?.ab
    : undefined);
  if (!block?.rounds?.length) throw new Error(`${file}: no ab.rounds block (record it with probe.mjs --ab-off and --ab-on, or use --a and --b)`);
  return { json, block };
}

function abRounds(values, minEffectPct) {
  const { json, block } = roundsOf(values.run, values);
  const same = values.same?.flatMap((file) => roundsOf(file, values).block.rounds);
  const result = roundsVerdict(block.rounds, { minEffectPct, same });
  const warnings = [];
  if (block.capped) warnings.push('both states sit at the refresh interval: record again with probe.mjs --uncapped');
  // Interleaved rounds stay valid on a busy machine; only a counts-only run spoils them.
  const invalid = json.validity?.timing === 'counts-only'
    ? 'the run is marked counts-only: its milliseconds mean nothing'
    : null;
  if (invalid) result.verdict = 'not-valid';
  say(`rounds: ${result.rounds}, on faster in ${result.wins}, slower in ${result.losses}`);
  say(`median off ${show(result.offMedian, 2)} ms, on ${show(result.onMedian, 2)} ms, on - off ${show(result.medianDiffMs, 2)} ms (${show(result.diffPct)} %)`);
  say(`verdict: ${result.verdict}${result.p === null ? '' : ` (p ${show(result.p, 3)}, smallest change that counts ${show(result.minEffect)} %)`}`
    + `${result.reason ? ` (${result.reason})` : ''}`);
  const counts = countChanges(
    ['drawCalls', 'triangles', 'programsLinked'],
    (name) => block.rounds.map((r) => r.off?.[name]),
    (name) => block.rounds.map((r) => r.on?.[name]),
  );
  printWarnings(basename(values.run), warnings);
  if (invalid) say(`not valid: ${invalid}`);
  return {
    code: invalid ? 3 : result.verdict === 'regressed' ? 1 : 0,
    json: {
      command: 'ab', mode: 'rounds', file: values.run, capped: block.capped ?? null, ...result, counts,
      ...validity(invalid), warnings,
    },
  };
}

function ab(files, values) {
  if (files.length) throw new Error(`unexpected argument "${files[0]}": give the files after --a and --b`);
  const minEffectPct = numberFlag(values, 'min-effect', 2);
  if (values.run !== undefined) {
    if (values.a || values.b) throw new Error('use either --run or --a with --b');
    return abRounds(values, minEffectPct);
  }
  if (!values.a || !values.b) throw new Error('ab needs --a <files...> and --b <files...> (or --run <file>)');

  const load = (file) => {
    const run = loadRun(file, values);
    if (!run.intervals) throw new Error(`${file}: no frame intervals in this probe run: record it again with probe.mjs --raw`);
    const frames = frameStats(run.intervals);
    return {
      file,
      source: run.source,
      phase: run.phase,
      p50: frames.p50,
      p95: frames.p95,
      p99: frames.p99,
      low1pct: frames.low1pct,
      // A stored run also counts a freeze that was still on when its phase ended.
      frozenMs: run.stalls?.frozenMs ?? stallStats(run.intervals).frozenMs,
      counts: run.counts,
      durationMs: run.intervals.reduce((total, v) => total + v, 0),
      timing: run.timing,
      warnings: run.warnings,
    };
  };
  const a = values.a.map(load);
  const b = values.b.map(load);
  const same = values.same?.map(load);
  const all = [...a, ...b, ...(same ?? [])];

  const warnings = [];
  const durations = all.map((r) => r.durationMs);
  if (Math.max(...durations) > 1.2 * Math.min(...durations)) {
    warnings.push('the runs differ in length by more than 20 %: frozenMs is a sum over a run, so record equal durations');
  }
  const verdicts = Object.fromEntries(AB_METRICS.map(({ name, lowerIsBetter }) => [
    name,
    abVerdict(a.map((r) => r[name]), b.map((r) => r[name]), { minEffectPct, lowerIsBetter, same: same?.map((r) => r[name]) }),
  ]));
  const marked = all.filter((r) => r.timing === 'counts-only' || r.timing === 'interleaved-only');
  const invalid = marked.length
    ? `these runs cannot be compared by their timings: ${marked.map((r) => `${basename(r.file)} is ${r.timing}`).join(', ')}`
    : null;
  if (invalid) for (const verdict of Object.values(verdicts)) verdict.verdict = 'not-valid';

  table(
    ['run', 'p50', 'p95', 'p99', '1% low', 'frozen'],
    [['A', a], ['B', b]].flatMap(([side, runs]) => runs.map((r) => [
      `${side} ${basename(r.file)}`, show(r.p50, 2), show(r.p95, 2), show(r.p99, 2), show(r.low1pct), show(r.frozenMs),
    ])),
  );
  say('');
  for (const [name, v] of Object.entries(verdicts)) {
    say(`${name}: ${show(v.aMedian, 2)} -> ${show(v.bMedian, 2)} (${show(v.diffPct)} %) ${v.verdict}`
      + `${v.p === null ? '' : ` (p ${show(v.p, 3)})`}${v.reason ? ` (${v.reason})` : ''}`);
  }
  const counts = countChanges(
    Object.keys(COUNT_METRICS),
    (name) => a.map((r) => r.counts[name]),
    (name) => b.map((r) => r.counts[name]),
  );
  for (const run of all) printWarnings(basename(run.file), run.warnings);
  printWarnings('ab', warnings);
  if (invalid) say(`not valid: the timing figures above are no verdict; ${invalid}`);
  const regressed = Object.values(verdicts).some((v) => v.verdict === 'regressed');
  return {
    code: invalid ? 3 : regressed ? 1 : 0,
    json: { command: 'ab', mode: 'runs', minEffectPct, ...validity(invalid), a, b, verdicts, counts, warnings },
  };
}

/** The phases of a run file; a bare capture counts as one phase. */
function runPhases(file, json) {
  if (isCapture(json)) return [buildPhase(json, { name: json.name ?? 'capture' })];
  if (Array.isArray(json.intervals)) {
    return [{
      ...json,
      name: json.name ?? 'capture',
      frames: json.frames ?? frameStats(json.intervals),
      stalls: json.stalls ?? stallStats(json.intervals),
    }];
  }
  if (Array.isArray(json.phases)) return json.phases;
  if (json.frames) return [{ ...json, name: json.name ?? 'capture' }];
  throw new Error(`${file}: not a run (expected phases[] or intervals[])`);
}

const resolvePath = (object, path) => path.split('.').reduce(
  (value, key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined),
  object,
);

function readBudget(file) {
  const budget = readJson(file);
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObject(budget?.phases)) throw new Error(`${file}: a budget needs a "phases" object`);
  for (const [name, limits] of Object.entries(budget.phases)) {
    if (!isObject(limits)) throw new Error(`${file}: phase "${name}" needs an object of limits`);
    for (const [path, limit] of Object.entries(limits)) {
      const keys = isObject(limit) ? Object.keys(limit) : [];
      if (keys.length === 0 || keys.some((k) => !['min', 'max'].includes(k) || !Number.isFinite(limit[k]))) {
        throw new Error(`${file}: ${name} / ${path} needs { "max": n } or { "min": n }`);
      }
    }
  }
  return budget;
}

function checkBudget(runFile, phases, budgetFile) {
  const { phases: rules } = readBudget(budgetFile);
  const breaches = [];
  let checked = 0;
  const check = (phase, name, path, limit) => {
    checked++;
    const value = resolvePath(phase, path);
    if (!Number.isFinite(value)) breaches.push({ phase: name, path, value: null, ...limit, reason: 'value not found in the run' });
    else if (limit.max !== undefined && value > limit.max) breaches.push({ phase: name, path, value, ...limit, reason: 'above max' });
    else if (limit.min !== undefined && value < limit.min) breaches.push({ phase: name, path, value, ...limit, reason: 'below min' });
  };
  for (const phase of phases) {
    const own = Object.hasOwn(rules, phase.name) && phase.name !== '*' ? rules[phase.name] : {};
    const every = rules['*'] ?? {};
    for (const path of new Set([...Object.keys(every), ...Object.keys(own)])) {
      check(phase, phase.name ?? '*', path, { ...every[path], ...own[path] });
    }
  }
  for (const name of Object.keys(rules)) {
    if (name !== '*' && !phases.some((p) => p.name === name)) {
      checked++;
      breaches.push({ phase: name, path: null, value: null, reason: 'phase not found in the run' });
    }
  }
  if (checked === 0) throw new Error(`${budgetFile}: no limit applies to ${runFile}, so nothing was checked`);
  for (const b of breaches) {
    const limit = [b.max !== undefined ? `max ${b.max}` : '', b.min !== undefined ? `min ${b.min}` : ''].filter(Boolean).join(', ');
    say(`breach: ${b.phase}${b.path ? ` ${b.path}` : ''}: ${b.reason}${b.value === null ? '' : ` (${b.value}, ${limit})`}`);
  }
  say(`budget: ${checked} checks, ${breaches.length} breaches`);
  return { passed: breaches.length === 0, checked, breaches };
}

function writeBudget(runFile, phases, file, headroomPct) {
  const room = (value) => Math.ceil((value * (100 + headroomPct)) / 100 - 1e-9);
  const rules = {};
  let count = 0;
  for (const phase of phases) {
    const paths = [
      ...Object.keys(phase.gl?.perFrame ?? {}).flatMap((key) => [`gl.perFrame.${key}.p50`, `gl.perFrame.${key}.max`]),
      ...['programsLinked', 'linkedDuringDraw', 'textureUploadBytes'].map((key) => `gl.totals.${key}`),
    ];
    for (const path of paths) {
      const value = resolvePath(phase, path);
      if (!Number.isFinite(value)) continue;
      const name = phase.name ?? '*';
      rules[name] ??= {};
      if (!rules[name][path]) count++;
      // Phases that share a name share a limit: the largest of them.
      rules[name][path] = { max: Math.max(room(value), rules[name][path]?.max ?? 0) };
    }
  }
  if (count === 0) throw new Error(`${runFile}: no gl counts in this run (probe.mjs --gl light or full)`);
  const budget = {
    comment: 'Limits on counts only. There are no millisecond limits because timings do not hold across machines.',
    headroomPct,
    phases: rules,
  };
  writeFileSync(file, `${JSON.stringify(budget, null, 2)}\n`);
  say(`budget: ${count} limits written to ${file} with ${headroomPct} % headroom`);
  return budget;
}

function budget(files, values) {
  if (files.length) throw new Error(`unexpected argument "${files[0]}"`);
  if (values.run === undefined) throw new Error('budget needs --run <run.json>');
  if ((values.budget === undefined) === (values.write === undefined)) {
    throw new Error('budget needs exactly one of --budget <file> and --write <file>');
  }
  const json = readJson(values.run);
  const phases = runPhases(values.run, json);
  if (values.write !== undefined) {
    const written = writeBudget(values.run, phases, values.write, numberFlag(values, 'headroom', 5));
    return { code: 0, json: { command: 'budget', written: values.write, budget: written } };
  }
  const warnings = [];
  if (json.validity?.timing === 'counts-only') warnings.push('the run is marked counts-only: only limits on counts mean anything');
  const result = checkBudget(values.run, phases, values.budget);
  printWarnings(basename(values.run), warnings);
  return { code: result.passed ? 0 : 1, json: { command: 'budget', ...result, warnings } };
}

function main() {
  const { values, tokens } = parseArgs({ options: OPTIONS, allowPositionals: true, tokens: true });
  if (values.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  // "--a x y z" gives every following file to --a, until the next flag.
  const groups = { a: [], b: [], same: [] };
  const positionals = [];
  let open = null;
  for (const token of tokens) {
    if (token.kind === 'option') {
      open = Object.hasOwn(groups, token.name) ? token.name : null;
      if (open) groups[open].push(token.value);
    } else if (token.kind === 'positional') {
      (open ? groups[open] : positionals).push(token.value);
    } else open = null;
  }
  for (const side of Object.keys(groups)) if (values[side]) values[side] = groups[side];

  const [command, ...files] = positionals;
  if (!Object.hasOwn(COMMAND_FLAGS, command ?? '')) throw new Error('first argument: stats, ab or budget (see --help)');
  const stray = Object.keys(values).find((flag) => !COMMAND_FLAGS[command].includes(flag));
  if (stray) throw new Error(`--${stray} does not apply to ${command}`);
  if (values.unit !== undefined && !Object.hasOwn(UNIT_MS, values.unit)) throw new Error('--unit is ms, s, us or ns');

  const { code, json } = { stats, ab, budget }[command](files, values);
  const text = `${JSON.stringify(json, null, 2)}\n`;
  if (values.out !== undefined) writeFileSync(values.out, text);
  else process.stdout.write(text);
  return code;
}

try {
  process.exitCode = main();
} catch (error) {
  say(`error: ${error.message}`);
  process.exitCode = 2;
}
