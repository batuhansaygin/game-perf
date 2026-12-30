// Opening and closing tabs. Target.closeTarget answers before the tab is gone: for a moment it is
// still listed, can still be attached to, and dies under the next command.

import { session } from './cdp.mjs';

const closing = new Set(); // ids of the tabs this process has asked to close
const GONE = /Session with given id not found|No target with given id|Target closed|navigated or closed/;

const blankTab = async (cdp) => (await cdp.send('Target.createTarget', { url: 'about:blank' })).targetId;

async function listTargets(cdp) {
  return (await cdp.send('Target.getTargets', {}, undefined, { timeoutMs: 10000 })).targetInfos;
}

/** Closes a tab and waits, for a bounded time, until it is no longer listed. */
async function closeTab(cdp, targetId, waitMs = 2000) {
  closing.add(targetId);
  try {
    await cdp.send('Target.closeTarget', { targetId });
    const deadline = Date.now() + waitMs;
    while ((await listTargets(cdp)).some((t) => t.targetId === targetId) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } catch {
    // Already gone, or an endpoint that cannot say: firstPage() never takes this tab anyway.
  }
}

export async function withBlankTab(cdp, task) {
  const targetId = await blankTab(cdp);
  try {
    const tab = session(cdp, await cdp.attachToTarget(targetId));
    return await task(tab);
  } finally {
    await closeTab(cdp, targetId);
  }
}

/** The tab of a browser this tool started: an open page it has not asked to close, or a new one. */
export async function firstPage(cdp) {
  const found = (await listTargets(cdp)).find((t) => t.type === 'page' && !closing.has(t.targetId));
  return found?.targetId ?? blankTab(cdp);
}

/**
 * Attaches to a tab and sends its first command. With `replace` (not for a tab of the user's), a tab
 * that is gone by then is replaced by a new one, once.
 */
export async function openSession(cdp, targetId, { replace = false, warnings = [] } = {}) {
  try {
    const page = session(cdp, await cdp.attachToTarget(targetId));
    page.targetId = targetId;
    await page.send('Page.enable');
    return page;
  } catch (error) {
    if (!replace || !GONE.test(error.message)) throw error;
    warnings.push(`the tab was gone before it could be used (${error.message}): opened a new one`);
    return openSession(cdp, await blankTab(cdp));
  }
}
