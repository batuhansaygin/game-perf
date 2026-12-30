// A fake DevTools endpoint in which closing a tab takes a while, as on a busy machine:
// Target.closeTarget answers at once, the tab stays listed, and its session stops answering.
import assert from 'node:assert/strict';
import test from 'node:test';
import { connect } from '../skills/game-perf/scripts/lib/cdp.mjs';
import { firstPage, openSession, withBlankTab } from '../skills/game-perf/scripts/lib/tabs.mjs';

/**
 * `linger`: how many Target.getTargets still list a closed tab. `dead`: tabs that are listed but whose
 * session is gone by the first command.
 */
async function fakeBrowser({ linger = 0, dead = [] } = {}) {
  const tabs = new Map([['start', {}]]); // id -> { listings left once closed }
  const log = [];
  let created = 0;

  function answer({ method, params, sessionId }) {
    log.push([method, params.targetId ?? sessionId]);
    if (sessionId) {
      const id = sessionId.slice('session-'.length);
      if (dead.includes(id) || tabs.get(id)?.left !== undefined || !tabs.has(id)) {
        return { error: { message: 'Session with given id not found.' } };
      }
      return { result: {} };
    }
    if (method === 'Target.createTarget') {
      const targetId = `blank-${++created}`;
      // Listed before the tab the browser started with.
      const rest = [...tabs];
      tabs.clear();
      for (const [id, tab] of [[targetId, {}], ...rest]) tabs.set(id, tab);
      return { result: { targetId } };
    }
    if (method === 'Target.attachToTarget') {
      if (!tabs.has(params.targetId)) return { error: { message: 'No target with given id found' } };
      return { result: { sessionId: `session-${params.targetId}` } };
    }
    if (method === 'Target.closeTarget') {
      tabs.get(params.targetId).left = linger;
      return { result: { success: true } };
    }
    if (method === 'Target.getTargets') {
      for (const [id, tab] of tabs) if (tab.left === 0) tabs.delete(id);
      const targetInfos = [...tabs.keys()].map((targetId) => ({ targetId, type: 'page' }));
      for (const tab of tabs.values()) if (tab.left > 0) tab.left--;
      return { result: { targetInfos } };
    }
    return { error: { message: `unexpected ${method}` } };
  }

  class Socket extends EventTarget {
    constructor() {
      super();
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }

    send(text) {
      const message = JSON.parse(text);
      const data = JSON.stringify({ id: message.id, ...answer(message) });
      queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('message'), { data })));
    }

    close() {}
  }

  return { cdp: await connect('ws://test', { WebSocketImpl: Socket }), tabs, log };
}

test('a blank tab is gone when withBlankTab returns', async () => {
  const { cdp, tabs } = await fakeBrowser({ linger: 3 });
  assert.equal(await withBlankTab(cdp, async () => 'done'), 'done');
  assert.deepEqual([...tabs.keys()], ['start']);
});

test('a tab that is still closing is never taken for the page, however long it stays listed', async () => {
  const { cdp } = await fakeBrowser({ linger: Infinity });
  await withBlankTab(cdp, async () => {});
  const page = await openSession(cdp, await firstPage(cdp));
  assert.equal(page.targetId, 'start');
});

test('a tab that dies before its first command is replaced once, and said so', async () => {
  const { cdp } = await fakeBrowser({ dead: ['start'] });
  const warnings = [];
  const page = await openSession(cdp, await firstPage(cdp), { replace: true, warnings });
  assert.equal(page.targetId, 'blank-1');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Session with given id not found/);
});

test('a tab of the user is not replaced, and a second dead tab is not retried', async () => {
  const { cdp } = await fakeBrowser({ dead: ['start', 'blank-1'] });
  await assert.rejects(openSession(cdp, 'start'), /Session with given id not found/);
  await assert.rejects(openSession(cdp, 'start', { replace: true }), /Session with given id not found/);
});
