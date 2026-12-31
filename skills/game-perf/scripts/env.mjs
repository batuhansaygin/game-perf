#!/usr/bin/env node
// Can milliseconds measured on this machine, right now, be trusted?

import { writeFile } from 'node:fs/promises';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { closeAll, launch, UsageError } from './lib/chrome.mjs';
import { hideHome } from './lib/paths.mjs';
import { queryGpu, runReference } from './lib/reference.mjs';
import { withBlankTab } from './lib/tabs.mjs';
import { competingProcesses, cpuBusy, loadPerCore, powerState, verdict } from './lib/system.mjs';

const HELP = `Usage: node scripts/env.mjs [--headed] [--chrome <path>] [--no-browser] [--out env.json]

Reports the machine, its load and power state, the browser and its graphics, a fixed reference
workload, and a verdict: can timings measured here be trusted?

  --headed        use a real window and measure the display refresh rate and pixel ratio
  --chrome <path> browser to use (else CHROME_PATH, else the installed one)
  --no-browser    machine only
  --out <file>    write the JSON there instead of stdout
  --help

verdict.timing: ok | interleaved-only | counts-only
Exit codes: 0 done, 2 usage or environment error.
`;

// Runs in the page.
function measureDisplay() {
  return new Promise((resolve) => {
    const times = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
      const median = gaps[Math.floor(gaps.length / 2)];
      resolve({ refreshHz: median > 0 ? Math.round(1000 / median) : null, dpr: window.devicePixelRatio });
    };
    const tick = (t) => (times.push(t) > 90 ? finish() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
    setTimeout(finish, 5000); // a hidden or occluded window gets no frames
  });
}

async function inspectBrowser(options) {
  const browser = await launch({ chromePath: options.chrome, headed: options.headed });
  try {
    const { cdp } = browser;
    const version = await cdp.send('Browser.getVersion');
    const gpu = await queryGpu(cdp, { localUrl: `http://127.0.0.1:${browser.port}/json/version` });
    const reference = gpu.webgl2 ? await runReference(cdp, { software: gpu.software }) : null;
    const display = options.headed
      ? await withBlankTab(cdp, (tab) => tab.evaluate(`(${measureDisplay})()`, { timeoutMs: 30000 }))
      : null;
    return { browser: { version: version.product }, gpu, reference, display };
  } finally {
    await browser.close();
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      headed: { type: 'boolean' },
      chrome: { type: 'string' },
      'no-browser': { type: 'boolean' },
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }

  // Load first: the browser this starts must not be part of it.
  const [busy, competing, power] = await Promise.all([cpuBusy(1000), competingProcesses(), powerState()]);
  const report = {
    tool: 'env',
    os: { platform: process.platform, release: os.release(), arch: process.arch },
    cpu: { model: os.cpus()[0]?.model ?? null, cores: os.cpus().length },
    memory: { totalBytes: os.totalmem(), freeBytes: os.freemem() },
    load: { busy, loadPerCore: loadPerCore() },
    competing,
    power,
  };
  if (!values['no-browser']) Object.assign(report, await inspectBrowser(values));
  report.verdict = verdict({ software: report.gpu?.renderer ? report.gpu.software : null, busy, power });
  if (values['no-browser']) report.verdict.reasons.push('no browser was checked: the renderer is unknown');
  else if (!report.gpu.webgl2) report.verdict.reasons.push('WebGL2 is not available: no reference workload');

  const percent = (share) => (share === null ? '?' : `${Math.round(share * 100)} %`);
  const lines = [
    `machine   ${report.cpu.model}, ${report.cpu.cores} cores, ${report.os.platform} ${report.os.release}`,
    `load      CPU ${percent(busy)} busy; power ${power.source}`
      + `${power.lowPowerMode ? ', low-power mode' : ''}${power.thermalLimited ? ', thermally limited' : ''}`
      + `${power.thermalPressure ? `, thermal pressure ${power.thermalPressure.name}` : ''}`
      + `${power.frequencyCapped ? ', frequency capped' : ''}`,
  ];
  if (competing?.length) lines.push(`competing ${competing.map((p) => `${p.name} ${p.cpuPct} %`).join(', ')}`);
  if (report.gpu) {
    lines.push(`browser   ${report.browser.version}`);
    lines.push(`renderer  ${report.gpu.renderer}${report.gpu.software ? ' (software)' : ''}`);
  }
  if (report.reference) lines.push(`reference fill ${report.reference.fillMs.toFixed(2)} ms, draw ${report.reference.drawMs.toFixed(2)} ms`);
  if (report.display) lines.push(`display   ${report.display.refreshHz} Hz, pixel ratio ${report.display.dpr}`);
  lines.push(`verdict   ${report.verdict.timing}${report.verdict.reasons.length ? `: ${report.verdict.reasons.join('; ')}` : ''}`);
  process.stderr.write(`${lines.join('\n')}\n`);

  const json = `${JSON.stringify(hideHome(report), null, 2)}\n`;
  if (values.out) await writeFile(values.out, json);
  else process.stdout.write(json);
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
