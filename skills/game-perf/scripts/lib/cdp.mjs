// A minimal Chrome DevTools Protocol client over the global WebSocket, with flat sessions.

const DEFAULT_TIMEOUT_MS = 30000;

export class Connection {
  #socket;
  #nextId = 0;
  #pending = new Map();
  #handlers = new Map();
  #timeoutMs;
  #closed = false;

  constructor(socket, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.#socket = socket;
    this.#timeoutMs = timeoutMs;
    socket.addEventListener('message', (event) => this.#receive(event.data));
    socket.addEventListener('close', () => this.#fail('the DevTools connection closed'));
    socket.addEventListener('error', () => this.#fail('the DevTools connection failed'));
  }

  get closed() {
    return this.#closed;
  }

  send(method, params = {}, sessionId, { timeoutMs = this.#timeoutMs } = {}) {
    if (this.#closed) return Promise.reject(new Error(`${method}: the DevTools connection is closed`));
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`${method}: no answer within ${timeoutMs} ms`));
      }, timeoutMs);
      this.#pending.set(id, { method, resolve, reject, timer });
      this.#socket.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }

  /** Subscribes to an event; the handler gets (params, sessionId). Returns the unsubscribe function. */
  on(event, handler) {
    let set = this.#handlers.get(event);
    if (!set) this.#handlers.set(event, (set = new Set()));
    set.add(handler);
    return () => set.delete(handler);
  }

  async attachToTarget(targetId) {
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    return sessionId;
  }

  close() {
    this.#fail('the DevTools connection was closed');
    this.#socket.close();
  }

  #receive(data) {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (message.id !== undefined) {
      const call = this.#pending.get(message.id);
      if (!call) return;
      this.#pending.delete(message.id);
      clearTimeout(call.timer);
      if (message.error) {
        const detail = message.error.data ? ` (${message.error.data})` : '';
        call.reject(new Error(`${call.method}: ${message.error.message}${detail}`));
      } else call.resolve(message.result);
      return;
    }
    for (const handler of this.#handlers.get(message.method) ?? []) {
      try {
        handler(message.params, message.sessionId);
      } catch (error) {
        process.stderr.write(`error in a ${message.method} handler: ${error.message}\n`);
      }
    }
  }

  #fail(reason) {
    if (this.#closed) return;
    this.#closed = true;
    for (const call of this.#pending.values()) {
      clearTimeout(call.timer);
      call.reject(new Error(`${call.method}: ${reason}`));
    }
    this.#pending.clear();
  }
}

export function connect(wsUrl, { WebSocketImpl = globalThis.WebSocket, timeoutMs, openTimeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocketImpl(wsUrl);
    const connection = new Connection(socket, { timeoutMs });
    const timer = setTimeout(() => {
      connection.close();
      reject(new Error(`no DevTools connection within ${openTimeoutMs} ms`));
    }, openTimeoutMs);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(connection);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('could not open the DevTools connection'));
    });
  });
}

/** One target's view of a connection. */
export function session(connection, sessionId) {
  return {
    sessionId,
    send: (method, params, options) => connection.send(method, params, sessionId, options),
    on: (event, handler) => connection.on(event, (params, from) => {
      if (from === sessionId) handler(params);
    }),
    /** Evaluates an expression, awaiting a promise, and returns its value. */
    async evaluate(expression, { timeoutMs } = {}) {
      const { result, exceptionDetails } = await connection.send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true, userGesture: true },
        sessionId,
        { timeoutMs },
      );
      if (exceptionDetails) {
        const text = exceptionDetails.exception?.description ?? exceptionDetails.exception?.value ?? exceptionDetails.text;
        throw new Error(`page error in "${expression.slice(0, 60)}": ${text}`);
      }
      return result.value;
    },
  };
}
