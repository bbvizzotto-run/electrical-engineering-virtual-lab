// Test-only Chromium startup. Retry only before a DevTools page/socket is ready;
// never rerun a functional test or extend its own assertion deadlines.
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {raceDeadline} from './browser-deadline.mjs';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const STDERR_LIMIT = 8192;

function openSocket(url, ms) {
  const ws = new WebSocket(url);
  let timer;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('open', ready);
      ws.removeEventListener('error', failed);
      ws.removeEventListener('close', failed);
    };
    const fail = (error) => {
      cleanup();
      try { ws.close(); } catch { /* ignore */ }
      reject(error);
    };
    const ready = () => { cleanup(); resolve(ws); };
    const failed = () => fail(Error('DevTools WebSocket closed or failed before opening'));
    ws.addEventListener('open', ready);
    ws.addEventListener('error', failed);
    ws.addEventListener('close', failed);
    timer = setTimeout(() => fail(Error('DevTools WebSocket: startup timed out')), ms);
  });
}

/** Start a fresh headless browser with an OS-assigned DevTools port.
 *  The profile is unique per attempt; Chromium writes its chosen port to DevToolsActivePort.
 *  The timeout covers page discovery and opening the socket, not subsequent test actions.
 */
export async function startChrome({executable, args = [], timeoutMs = 45000, attempts = 3, warn = console.warn} = {}) {
  const diagnostics = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const profile = await mkdtemp(join(tmpdir(), 'eevl-page-'));
    let chrome, ws, stderr = '', spawnError, exit, closed, closing;
    const close = () => closing ??= (async () => {
      try { ws?.close(); } catch { /* ignore */ }
      if (chrome) {
        chrome.kill();
        if (closed) await raceDeadline(closed, 3000);
        if (exit === undefined && !spawnError) {
          chrome.kill('SIGKILL');
          if (closed) await raceDeadline(closed, 2000);
        }
      }
      await rm(profile, {recursive: true, force: true}).catch(() => {});
    })();
    const failure = () => spawnError ? Error('Could not start browser: ' + spawnError.message) :
      exit !== undefined ? Error('Chrome exited (code=' + exit.code + ', signal=' + exit.signal + ')') : null;
    try {
      chrome = spawn(executable, [...args, '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
        {stdio: ['ignore', 'ignore', 'pipe']});
      chrome.stderr.setEncoding('utf8');
      chrome.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-STDERR_LIMIT); });
      chrome.once('error', (error) => { spawnError = error; });
      chrome.once('exit', (code, signal) => { exit = {code, signal}; });
      closed = new Promise((resolve) => chrome.once('close', resolve));
      const deadline = performance.now() + timeoutMs;
      let port, page;
      while (performance.now() < deadline) {
        const error = failure();
        if (error) throw error;
        try {
          if (!port) {
            const first = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/, 1)[0];
            if (/^\d+$/.test(first) && Number(first) > 0 && Number(first) <= 65535) port = Number(first);
          }
          if (port) {
            const remaining = Math.ceil(deadline - performance.now());
            if (remaining <= 0) break;
            const res = await fetch('http://127.0.0.1:' + port + '/json/list',
              {signal: AbortSignal.timeout(Math.min(1000, remaining))});
            if (res.ok) page = (await res.json()).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
          }
        } catch { /* DevTools is not ready yet; the deadline and process status are checked above. */ }
        if (page) break;
        await pause(Math.min(50, Math.max(0, deadline - performance.now())));
      }
      if (!page || performance.now() >= deadline) throw failure() ?? Error('Chrome page: startup timed out after ' + timeoutMs + ' ms');
      ws = await openSocket(page.webSocketDebuggerUrl, Math.max(1, Math.ceil(deadline - performance.now())));
      if (failure()) throw failure();
      return {ws, close, failure};
    } catch (error) {
      await close();
      const report = 'Chrome startup attempt ' + attempt + '/' + attempts + ': ' + error.message +
        (stderr.trim() ? '\nChrome stderr (tail):\n' + stderr.trim() : '');
      diagnostics.push(report);
      // A missing executable cannot recover on retry. Other startup failures can.
      if (spawnError?.code === 'ENOENT' || spawnError?.code === 'EACCES' || attempt === attempts) break;
      warn(report + '\nRetrying browser startup with a fresh profile.');
    }
  }
  throw Error(diagnostics.join('\n'));
}
