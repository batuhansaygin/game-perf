import assert from 'node:assert/strict';
import test from 'node:test';
import { connect, session } from '../skills/game-perf/scripts/lib/cdp.mjs';

class FakeSocket extends EventTarget {
  static last = null;
  sent = [];

  constructor(url) {
    super();
    this.url = url;
    FakeSocket.last = this;
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }

  send(text) {
    this.sent.push(JSON.parse(text));
  }

  receive(message) {
    this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) }));
  }

  close() {
    this.dispatchEvent(new Event('close'));
  }
}

const open = async (options) => {
  const connection = await connect('ws://test', { WebSocketImpl: FakeSocket, ...options });
  return { connection, socket: FakeSocket.last };
};

test('answers are matched to calls by id, in any order', async () => {
  const { connection, socket } = await open();
  const first = connection.send('A.one', { x: 1 });
  const second = connection.send('A.two', {}, 'S1');
  assert.deepEqual(socket.sent[0], { id: 1, method: 'A.one', params: { x: 1 } });
  assert.equal(socket.sent[1].sessionId, 'S1');
  socket.receive({ id: 2, result: { n: 2 } });
  socket.receive({ id: 1, result: { n: 1 } });
  assert.deepEqual(await first, { n: 1 });
  assert.deepEqual(await second, { n: 2 });
});

test('a protocol error rejects with its message', async () => {
  const { connection, socket } = await open();
  const call = connection.send('A.bad');
  socket.receive({ id: 1, error: { message: 'no such method', data: 'detail' } });
  await assert.rejects(call, /A\.bad: no such method \(detail\)/);
});

test('a call without an answer times out', async () => {
  const { connection } = await open();
  await assert.rejects(connection.send('A.slow', {}, undefined, { timeoutMs: 10 }), /A\.slow: no answer within 10 ms/);
});

test('events reach their handlers, and a session sees only its own', async () => {
  const { connection, socket } = await open();
  const all = [];
  const mine = [];
  const off = connection.on('P.event', (params, sessionId) => all.push([params.n, sessionId]));
  session(connection, 'S1').on('P.event', (params) => mine.push(params.n));
  socket.receive({ method: 'P.event', params: { n: 1 }, sessionId: 'S1' });
  socket.receive({ method: 'P.event', params: { n: 2 }, sessionId: 'S2' });
  off();
  socket.receive({ method: 'P.event', params: { n: 3 }, sessionId: 'S1' });
  assert.deepEqual(all, [[1, 'S1'], [2, 'S2']]);
  assert.deepEqual(mine, [1, 3]);
});

test('attachToTarget uses a flat session', async () => {
  const { connection, socket } = await open();
  const attached = connection.attachToTarget('T1');
  assert.deepEqual(socket.sent[0].params, { targetId: 'T1', flatten: true });
  socket.receive({ id: 1, result: { sessionId: 'S9' } });
  assert.equal(await attached, 'S9');
});

test('closing rejects what is pending and what follows', async () => {
  const { connection } = await open();
  const pending = connection.send('A.one');
  connection.close();
  await assert.rejects(pending, /A\.one: .*closed/);
  await assert.rejects(connection.send('A.two'), /closed/);
  assert.equal(connection.closed, true);
});

test('evaluate returns the value and turns a page exception into an error', async () => {
  const { connection, socket } = await open();
  const page = session(connection, 'S1');
  const good = page.evaluate('1 + 1');
  socket.receive({ id: 1, result: { result: { value: 2 } } });
  assert.equal(await good, 2);
  const bad = page.evaluate('nope()');
  socket.receive({ id: 2, result: { result: {}, exceptionDetails: { text: 'Uncaught', exception: { description: 'ReferenceError: nope' } } } });
  await assert.rejects(bad, /ReferenceError: nope/);
});
