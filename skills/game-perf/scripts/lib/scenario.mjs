// Scenario files: JSON, or a module whose default export is the same object.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { UsageError } from './chrome.mjs';

const TOP_KEYS = ['url', 'ready', 'size', 'init', 'steps'];
const STEP_KEYS = {
  name: ['string'], run: ['string'], waitFor: ['string'], waitTimeoutS: ['number'], warmupS: ['number'],
  recordS: ['number'], untilMark: ['string'], freeze: ['string'], settleFrames: ['number'], shot: ['string'],
  shotCanvas: ['boolean', 'string'],
};

export function validateScenario(scenario) {
  const fail = (message) => { throw new UsageError(`scenario: ${message}`); };
  if (!scenario || typeof scenario !== 'object') fail('not an object');
  for (const key of Object.keys(scenario)) if (!TOP_KEYS.includes(key)) fail(`unknown field "${key}"`);
  if (!Array.isArray(scenario.steps) || scenario.steps.length === 0) fail('"steps" must be a list with at least one step');
  if (scenario.size !== undefined) {
    const { width, height, dpr } = scenario.size ?? {};
    if (!(width > 0 && height > 0) || (dpr !== undefined && !(dpr > 0))) fail('"size" needs a width and a height (and may have a dpr)');
  }
  const init = scenario.init === undefined ? [] : [scenario.init].flat();
  if (!init.every((code) => typeof code === 'string')) fail('"init" must be a string or a list of strings');
  const steps = scenario.steps.map((step, index) => {
    for (const [key, value] of Object.entries(step ?? {})) {
      if (!Object.hasOwn(STEP_KEYS, key)) fail(`step ${index + 1}: unknown field "${key}"`);
      if (!STEP_KEYS[key].includes(typeof value)) fail(`step ${index + 1}: "${key}" must be a ${STEP_KEYS[key].join(' or ')}`);
      if (typeof value === 'number' && !(value >= 0)) fail(`step ${index + 1}: "${key}" must be 0 or more`);
    }
    return { name: `step${index + 1}`, ...step };
  });
  return { ...scenario, init, steps };
}

export async function loadScenario(file) {
  const absolute = path.resolve(file);
  let scenario;
  try {
    scenario = /\.m?js$/i.test(absolute)
      ? (await import(pathToFileURL(absolute).href)).default
      : JSON.parse(await readFile(absolute, 'utf8'));
  } catch (error) {
    throw new UsageError(`cannot read the scenario ${file}: ${error.message}`);
  }
  return validateScenario(scenario);
}
