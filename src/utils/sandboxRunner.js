/**
 * Runs user JavaScript inside a Web Worker instead of the page itself.
 *
 * The previous runner called eval() / new Function() directly in the document,
 * which gave pasted code the page's own origin: full access to the DOM, to
 * localStorage (where DevMint keeps every saved file) and to any cookie on the
 * domain. Combined with shareable /share/<id> links that carry code, that made
 * a crafted link equivalent to stored XSS.
 *
 * A worker has no document, no window, no localStorage and no handle on the
 * parent — the only channel is postMessage, and the only thing we accept back
 * is console output. It also fixes a long-standing usability bug: an infinite
 * loop used to freeze the tab permanently, and is now terminated on a watchdog.
 *
 * Note: eval still runs *inside* the worker, so the document's CSP keeps
 * 'unsafe-eval'. What changed is the blast radius, not the keyword.
 */

const WORKER_SOURCE = `
const serialise = (value) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.name + ': ' + value.message;
  if (typeof value === 'function') return value.toString();
  if (typeof value === 'bigint') return value.toString() + 'n';
  if (typeof value === 'symbol') return value.toString();
  if (value === undefined) return 'undefined';
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
};

let logs = [];
const capture = (type) => (...args) => {
  // Cap output so a runaway loop cannot grow the transfer unboundedly.
  if (logs.length < 2000) logs.push({ type, message: args.map(serialise).join(' ') });
};
console.log = capture('log');
console.debug = capture('debug');
console.info = capture('info');
console.warn = capture('warn');
console.error = capture('error');

self.onmessage = (event) => {
  const { id, source, label } = event.data || {};
  logs = [];
  logs.push({ type: 'info', message: '=== Running ' + label + ' ===' });
  try {
    // eslint-disable-next-line no-new-func
    const result = new Function(source + '\\n//# sourceURL=' + String(label).replace(/\\s+/g, '-'))();
    if (result !== undefined) logs.push({ type: 'log', message: 'Return value: ' + serialise(result) });
    logs.push({ type: 'success', message: '\\u2713 Execution completed!' });
  } catch (error) {
    logs.push({ type: 'error', message: '[' + (error && error.name ? error.name : 'Error') + '] ' + (error && error.message ? error.message : String(error)) });
  }
  self.postMessage({ id, logs });
};
`;

let workerUrl = null;

function getWorkerUrl() {
  if (!workerUrl) {
    workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
  }
  return workerUrl;
}

/** Default watchdog: generous for real scripts, short enough to feel responsive. */
export const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Execute `source` in a throwaway worker and resolve with captured console logs.
 * Always resolves — execution errors and timeouts come back as error log lines.
 */
export function runInSandbox(source, label, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let worker;
    try {
      worker = new Worker(getWorkerUrl());
    } catch (error) {
      resolve([{ type: 'error', message: `[SandboxError] Could not start the sandbox: ${error.message}` }]);
      return;
    }

    let settled = false;
    const finish = (logs) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve(logs);
    };

    const timer = setTimeout(() => {
      finish([
        { type: 'info', message: `=== Running ${label} ===` },
        { type: 'error', message: `[TimeoutError] Execution exceeded ${timeoutMs}ms and was stopped. An infinite loop or a blocking wait will do this.` },
      ]);
    }, timeoutMs);

    worker.onmessage = (event) => finish(event.data?.logs || []);
    worker.onerror = (event) => {
      // A syntax error in the posted source surfaces here rather than as a message.
      event.preventDefault?.();
      finish([
        { type: 'info', message: `=== Running ${label} ===` },
        { type: 'error', message: `[${event.message?.includes('SyntaxError') ? 'SyntaxError' : 'Error'}] ${event.message || 'Execution failed'}` },
      ]);
    };

    worker.postMessage({ id: label, source: String(source ?? ''), label });
  });
}
