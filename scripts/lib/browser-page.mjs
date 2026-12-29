// Development only: a headless Chrome page driven over the DevTools protocol, served from this repository, for the real-browser checks.
// Usage: const b = await launchPage({shots}); await b.goto('/path'); await b.ev('expression'); ...; await b.close();
// CHROME=<path> picks the browser; EEVL_CHROME_NO_SANDBOX=1 adds --no-sandbox (containers).
import {startChrome} from './browser-startup.mjs';
import { raceDeadline } from './browser-deadline.mjs';
import {readFile, realpath, mkdir, writeFile} from 'node:fs/promises';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.evlm': 'text/plain', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.png': 'image/png'};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `args` adds switches of the browser, for example to give it WebGL through SwiftShader. */
export async function launchPage({shots = null, args: extra = []} = {}) {
  let link = null;   // slow network: {latency, bytesPerSecond, free: when the shared link is free again, ms}
  const send = async (res, body) => {
    const l = link;
    if (!l) { res.end(body); return; }
    await sleep(l.latency);
    for (let i = 0; i < body.length; i += 16384) {
      const part = body.subarray(i, i + 16384);
      l.free = Math.max(Date.now(), l.free) + (part.length / l.bytesPerSecond) * 1000;
      await sleep(l.free - Date.now());
      if (res.destroyed) return;
      res.write(part);
    }
    res.end();
  };
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
      const rel = relative(root, file);
      if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside workspace');
      const body = await readFile(file);
      res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'});
      await send(res, body);
    } catch { res.writeHead(404).end(); }
  });
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const port = await listen(server);
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', ...extra];
  if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  let browser;
  try {
    browser = await startChrome({executable: process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args});
  } catch (error) {
    server.close();
    throw error;
  }
  const {ws} = browser;
  const runtimeErrors = [], warnings = [];
  const wait = async (fn, label, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const error = browser.failure();
      if (error) throw error;
      try { const v = await fn(); if (v) return v; } catch { /* retry */ }
      await sleep(50);
    }
    throw Error(`${label}: timed out${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}${warnings.length ? `\nwarnings:\n${warnings.slice(-5).join('\n')}` : ''}`);
  };
  let id = 0;
  let held = null;
  const pending = new Map();
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.method === 'Runtime.exceptionThrown') runtimeErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') runtimeErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'warning') warnings.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (m.method === 'Fetch.requestPaused') held?.push(m.params.requestId);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') runtimeErrors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    if (!m.id) return;
    const r = pending.get(m.id); pending.delete(m.id);
    m.error ? r.reject(Error(m.error.message)) : r.resolve(m.result);
  };
  const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, {resolve, reject}); ws.send(JSON.stringify({id: i, method, params, sessionId})); });
  const ev = async (expression, {sessionId, contextId} = {}) => {
    const r = await cdp('Runtime.evaluate', {expression, contextId, returnByValue: true, awaitPromise: true, userGesture: true}, sessionId);
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  // From here on a failure is not a startup retry: report it without rerunning any test.
  try {
    await raceDeadline((async () => { await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable'); })(), 15000, Error('DevTools setup: timed out'));
  } catch (error) {
    await browser.close();
    server.close();
    throw error;
  }
  /**
   * The frame of the page that has a sandbox and no origin: `ev` for its document, and `cdp`. Its errors, also the ones from before, go to
   * runtimeErrors. Some browsers keep it in a process of its own, as another target, and others in the one of the page.
   */
  const frame = async () => {
    const apart = async () => (await cdp('Target.getTargets')).targetInfos.find((x) => x.type === 'iframe');
    const beside = async () => (await cdp('Page.getFrameTree')).frameTree.childFrames?.[0]?.frame;
    const found = await wait(async () => await apart() ?? await beside(), 'Frame');
    if (found.targetId) {
      const {sessionId} = await cdp('Target.attachToTarget', {targetId: found.targetId, flatten: true});
      for (const domain of ['Page', 'Runtime', 'Log']) await cdp(`${domain}.enable`, {}, sessionId);
      return {ev: (expression) => ev(expression, {sessionId}), cdp: (method, params) => cdp(method, params, sessionId)};
    }
    const {executionContextId} = await cdp('Page.createIsolatedWorld', {frameId: found.id, worldName: 'eevl-check'});
    return {ev: (expression) => ev(expression, {contextId: executionContextId}), cdp};
  };
  return {
    port, cdp, ev, frame, wait, sleep, runtimeErrors, warnings,
    /** Ids of the requests that Fetch.enable holds go to this list. Fetch.continueRequest frees one, and Fetch.disable all of them. */
    hold: (list) => { held = list; },
    /** A slow network, made by the server: every answer waits `latency` ms and all of them share `bytesPerSecond`. Network.emulateNetworkConditions
     *  freezes some loads of a page with hundreds of preloaded modules (no request ever ends), so it cannot measure a cold start. */
    slow: ({latency = 0, bytesPerSecond}) => { link = {latency, bytesPerSecond, free: 0}; },
    size: (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile}),
    navigate: (url) => cdp('Page.navigate', {url: `http://127.0.0.1:${port}${url}`}),
    shot: async (name) => { if (!shots) return; await mkdir(shots, {recursive: true}); await writeFile(join(shots, `${name}.png`), Buffer.from((await cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64')); },
    async close() {
      try { await browser.close(); } finally { server.close(); }
    },
  };
}
