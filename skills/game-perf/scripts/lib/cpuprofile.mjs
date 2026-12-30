// Turns a CDP sampling profile (the result of Profiler.stop) into the tables of the output.
// Only the page's main thread is in such a profile.

const TOP_FUNCTIONS = 40;
const TOP_SCRIPTS = 15;
const MAX_URL = 300;
const TOP_CALLERS = 20;
// Scripts that are no application code: dependencies, rendering libraries and bundler chunks, the browser's own, this tool's hooks.
export const LIBRARY_URL = /node_modules|\/deps\/|(?:^|\/)(?:three|babylon|pixi|phaser|playcanvas|vendor|chunk)(?:[.-][^/?#]*)?\.m?js(?:[?#]|$)|^(?:chrome-extension:|extensions::|node:|game-perf-hooks\.js$)/;
// Entries of the sampler that are no function of the page. No prototype: a page function may be named "toString".
const SPECIAL = { __proto__: null, '(idle)': 'idle', '(program)': 'program', '(garbage collector)': 'gc' };

const round = (value, digits) => Number(value.toFixed(digits));

/** Microseconds spent on each node: from each sample to the next one. */
function selfTimes({ samples = [], timeDeltas = [], startTime = 0, endTime = 0 }) {
  let at = startTime;
  const points = samples.map((id, i) => {
    at += timeDeltas[i] ?? 0;
    return { id, at };
  });
  points.sort((a, b) => a.at - b.at); // a delta can be negative: samples are not always in order
  const self = new Map();
  points.forEach((point, i) => {
    const next = i + 1 < points.length ? points[i + 1].at : Math.max(point.at, endTime);
    self.set(point.id, (self.get(point.id) ?? 0) + (next - point.at));
  });
  return self;
}

/**
 * `frames` is the number of frames the page drew while the profile ran. Functions are told apart by
 * name, url, line and column: minified code puts many functions of one name on one line.
 * `appPattern` matches the URLs of application code; without it, all but LIBRARY_URL is.
 */
export function summarizeProfile(profile, { frames = 0, appPattern } = {}) {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parents.set(child, node.id);

  const functions = new Map();
  const scripts = new Map();
  const special = { idle: 0, program: 0, gc: 0 };
  let total = 0;

  const entryFor = ({ functionName, url = '', lineNumber = -1, columnNumber = -1 }) => {
    const key = `${functionName}\n${url}\n${lineNumber}\n${columnNumber}`;
    let entry = functions.get(key);
    if (!entry) {
      entry = {
        key,
        function: functionName || '(anonymous)',
        url: url.slice(0, MAX_URL),
        line: lineNumber >= 0 ? lineNumber + 1 : null,
        column: columnNumber >= 0 ? columnNumber + 1 : null,
        self: 0,
        total: 0,
        asked: 0,
        library: 0,
      };
      functions.set(key, entry);
    }
    return entry;
  };

  // search() ignores the lastIndex that a pattern with the g flag would carry from call to call.
  const isApp = ({ url = '' }) => url !== '' && (appPattern ? url.search(appPattern) >= 0 : !LIBRARY_URL.test(url));
  // Charges a sample to the nearest application function at or above it.
  const charge = (id, us) => {
    let current = id;
    while (current !== undefined && !isApp(nodes.get(current).callFrame)) current = parents.get(current);
    const { functionName } = nodes.get(id).callFrame;
    // The sampler's own entries ((program), (garbage collector)) are no library time.
    const own = current === undefined && SPECIAL[functionName];
    const entry = entryFor(current !== undefined ? nodes.get(current).callFrame
      : { functionName: own ? functionName : '(no application function above)' });
    entry.asked += us;
    if (current !== id && !own) entry.library += us;
  };

  for (const [id, us] of selfTimes(profile)) {
    const node = nodes.get(id);
    if (!node) continue;
    total += us;
    const kind = SPECIAL[node.callFrame.functionName];
    if (kind) special[kind] += us;
    if (kind === 'idle') continue;
    charge(id, us);
    if (kind) continue;
    // Inclusive time: once per function per sample, however often the function is on the stack.
    const seen = new Set();
    for (let current = id; current !== undefined; current = parents.get(current)) {
      const frame = nodes.get(current)?.callFrame;
      if (!frame || frame.functionName === '(root)') continue;
      const entry = entryFor(frame);
      if (current === id) {
        entry.self += us;
        scripts.set(entry.url, (scripts.get(entry.url) ?? 0) + us);
      }
      if (seen.has(entry.key)) continue;
      seen.add(entry.key);
      entry.total += us;
    }
  }

  const busy = total - special.idle;
  const figures = (us, field) => ({
    [field]: round(us / 1000, 3),
    pct: busy > 0 ? round((us / busy) * 100, 2) : 0,
    msPerFrame: frames > 0 ? round(us / 1000 / frames, 4) : null,
  });
  const top = (by, field) => [...functions.values()]
    .filter((entry) => entry[by] > 0)
    .sort((a, b) => b[by] - a[by])
    .slice(0, TOP_FUNCTIONS)
    .map((entry) => ({
      function: entry.function,
      url: entry.url,
      line: entry.line,
      column: entry.column,
      ...figures(entry[by], field),
    }));

  return {
    totalMs: round(total / 1000, 3),
    idleMs: round(special.idle / 1000, 3),
    programMs: round(special.program / 1000, 3),
    gcMs: round(special.gc / 1000, 3),
    frames,
    topSelf: top('self', 'selfMs'),
    topTotal: top('total', 'totalMs'),
    byCaller: [...functions.values()]
      .filter((entry) => entry.asked > 0)
      .sort((a, b) => b.asked - a.asked)
      .slice(0, TOP_CALLERS)
      .map((entry) => ({
        function: entry.function,
        url: entry.url,
        line: entry.line,
        column: entry.column,
        ...figures(entry.asked, 'ms'),
        libraryMs: round(entry.library / 1000, 3),
      })),
    byScript: [...scripts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP_SCRIPTS)
      .map(([url, us]) => ({ url, ...figures(us, 'selfMs') })),
  };
}

const shortUrl = (url) => url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? url;

/** The lines of the human summary. */
export function profileLines(profile, count = 12) {
  const line = (entry, ms) => `    ${ms.toFixed(1).padStart(9)} ms ${entry.pct.toFixed(1).padStart(5)} %  ${entry.function}`
    + (entry.url ? `  ${shortUrl(entry.url)}:${entry.line}:${entry.column}` : '');
  return [
    `  CPU profile: ${profile.totalMs.toFixed(0)} ms sampled, idle ${profile.idleMs.toFixed(0)}, `
      + `program ${profile.programMs.toFixed(0)}, garbage collector ${profile.gcMs.toFixed(0)} ms; ${profile.file}`,
    '  top by total time (with what they call); % of the time the thread was not idle',
    ...profile.topTotal.slice(0, count).map((entry) => line(entry, entry.totalMs)),
    '  top by self time',
    ...profile.topSelf.slice(0, count).map((entry) => line(entry, entry.selfMs)),
    '  by calling application function (library time is charged to the code that asked for it)',
    ...profile.byCaller.slice(0, count).map((entry) => line(entry, entry.ms)
      + (entry.libraryMs > 0 ? ` (libraries ${entry.libraryMs.toFixed(1)} ms)` : '')),
  ];
}
