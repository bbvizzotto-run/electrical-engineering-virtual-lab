// Real-browser regression of the widgets of the shared Canvas (experiments/widgets-canvas/, assets/js/editor/widgets/): Edit / Interact, mouse, touch and
// keyboard on every command widget, disabled commands while the test is not running, the order of a button's press and release, restart to the initial values.
// Usage: CHROME=".../chrome" node scripts/check-widgets-browser.mjs   (EEVL_SHOT_DIR=dir also writes screenshots; EEVL_CHROME_NO_SANDBOX=1 when needed)
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, realpath, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, relative, isAbsolute, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png'};
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = await realpath(resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname)));
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) throw Error('outside workspace');
    res.writeHead(200, {'content-type': (mime[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-store'}).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const listen = (s) => new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve(s.address().port)));
const port = await listen(server);
const probe = http.createServer(); const debugPort = await listen(probe); await new Promise((resolve) => probe.close(resolve));
const profile = await mkdtemp(join(tmpdir(), 'eevl-widgets-'));
const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'];
if (process.env.EEVL_CHROME_NO_SANDBOX === '1') args.unshift('--no-sandbox');
const chrome = spawn(process.env.CHROME || (process.platform === 'win32' ? 'msedge' : '/usr/bin/google-chrome'), args, {stdio: 'ignore'});
let chromeError; chrome.once('error', (e) => { chromeError = e; });
const chromeClosed = new Promise((resolve) => chrome.once('close', resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = async (path) => (await fetch(`http://127.0.0.1:${debugPort}${path}`)).json();
const runtimeErrors = [];
async function wait(fn, label) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (chromeError) throw Error(`Could not start browser: ${chromeError.message}`);
    try { const v = await fn(); if (v) return v; } catch {}
    await sleep(50);
  }
  throw Error(`${label}: timed out${runtimeErrors.length ? `\n${runtimeErrors.join('\n')}` : ''}`);
}
let ws, id = 0; const pending = new Map();
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const r = ++id; pending.set(r, {resolve, reject}); ws.send(JSON.stringify({id: r, method, params})); });
const shots = process.env.EEVL_SHOT_DIR;
try {
  const page = await wait(() => get('/json/list').then((p) => p.find((q) => q.type === 'page')), 'Chrome page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.method === 'Runtime.exceptionThrown') runtimeErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') runtimeErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    if (!m.id) return;
    const r = pending.get(m.id); pending.delete(m.id);
    m.error ? r.reject(Error(m.error.message)) : r.resolve(m.result);
  };
  const ev = async (expression) => {
    const r = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true, userGesture: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  const open = async (theme, lang, width, height, mobile) => {
    await cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: !!mobile});
    await cdp('Emulation.setTouchEmulationEnabled', {enabled: !!mobile});
    await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}')}catch{}`});
    await cdp('Page.navigate', {url: `http://127.0.0.1:${port}/experiments/widgets-canvas/index.html`});
    await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'page ready');
  };
  const centre = (wid, lx, ly) => ev(`(()=>{const g=document.querySelector('[data-widget-id="${wid}"]'),r=g.querySelector('rect').getBoundingClientRect(),m=document.getElementById('canvas').getScreenCTM();const w=window.__widgetsCanvas.layer.widgets.find(q=>q.id==='${wid}');const p=new DOMPoint(w.x+(${lx}),w.y+(${ly})).matrixTransform(m);return {x:p.x,y:p.y}})()`);
  const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra});
  const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
  const key = async (k, code = k) => { await cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: k, code, text: k.length === 1 ? k : undefined, windowsVirtualKeyCode: k === ' ' ? 32 : undefined}); await cdp('Input.dispatchKeyEvent', {type: 'keyUp', key: k, code}); };
  const S = (expr) => ev(`window.__widgetsCanvas.${expr}`);
  const step = async (n = 1) => { for (let i = 0; i < n; i++) await S('tick()'); };
  const text = (wid) => ev(`[...document.querySelector('[data-widget-id="${wid}"]').querySelectorAll('text')].map(t=>t.textContent).join('|')`);
  const shot = async (name) => { if (!shots) return; await mkdir(shots, {recursive: true}); await writeFile(join(shots, name), Buffer.from((await cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64')); };

  // ---- desktop, light, English
  await open('light', 'en', 1366, 900);
  assert.equal(await ev("document.getElementById('mode').dataset.mode"), 'edit', 'starts in Edit mode');
  assert.equal(await ev("document.querySelectorAll('[data-widget-id]').length"), 15);
  // the theme custom properties reach the SVG presentation attributes
  assert.equal(await ev("getComputedStyle(document.querySelector('[data-widget-id=\"x\"] line:nth-of-type(2)')).stroke"), await ev("(()=>{const e=document.createElement('i');e.style.color=getComputedStyle(document.documentElement).getPropertyValue('--blue');document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c})()"), 'theme colour applied to the SVG');
  await shot('01-desktop-edit-light.png');

  // Edit mode: dragging moves the widget on the 10 px grid and sends no command
  const a = await centre('btn', 30, 20);
  await mouse('mouseMoved', a.x, a.y); await mouse('mousePressed', a.x, a.y); await mouse('mouseMoved', a.x + 33, a.y + 16); await mouse('mouseReleased', a.x + 33, a.y + 16);
  const moved = await ev("(()=>{const w=window.__widgetsCanvas.layer.widgets.find(q=>q.id==='btn');return [w.x,w.y]})()");
  assert.ok(moved[0] > 40 && moved[0] % 10 === 0 && moved[1] % 10 === 0, `button moved on the grid: ${moved}`);
  assert.equal(await S('queue.pending()'), 0, 'no command in Edit mode');
  // keyboard move in Edit mode
  await ev("document.querySelector('[data-widget-id=\"btn\"]').focus()"); const before = await ev("window.__widgetsCanvas.layer.widgets.find(q=>q.id==='btn').x");
  await key('ArrowRight', 'ArrowRight');
  assert.equal(await ev("window.__widgetsCanvas.layer.widgets.find(q=>q.id==='btn').x"), before + 10, 'arrow key moves a widget by one grid step');
  await ev("document.querySelector('[data-widget-id=\"btn\"]').blur()");
  // put it back: reload keeps things simple
  await open('light', 'en', 1366, 900);

  // Interact mode, test NOT running: commands are disabled and say so
  await click(...Object.values(await ev("(()=>{const r=document.getElementById('mode').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")));
  assert.equal(await ev("document.getElementById('mode').dataset.mode"), 'interact');
  assert.equal(await ev("document.getElementById('mode').getAttribute('aria-pressed')"), 'true');
  const sw = await centre('sw', 30, 27); await click(sw.x, sw.y);
  assert.equal(await S('queue.pending()'), 0, 'a disabled switch sends nothing');
  assert.match(await ev("document.getElementById('state').textContent"), /disabled/i);
  assert.equal(await ev("document.querySelector('[data-widget-id=\"sw\"]').getAttribute('aria-disabled')"), 'true');

  // Run the test: commands are live
  await ev("document.getElementById('run').click()");
  assert.equal(await S('step') >= 0, true);
  await click(sw.x, sw.y); await step();
  assert.equal(await S('current.sw'), 1, 'switch turned on');
  assert.equal(await ev("document.querySelector('[data-widget-id=\"sw\"]').getAttribute('aria-checked')"), 'true');
  assert.ok((await ev("[...document.querySelectorAll('[data-widget-id=\"l1\"] circle')].map(c=>c.getAttribute('fill')).join()")).includes('--green'), 'LED lit by the switch');

  // slider: drag to the right end -> x = 5 -> y = 10
  const s0 = await centre('x', 12, 28), s1 = await centre('x', 148, 28);
  await mouse('mouseMoved', s0.x, s0.y); await mouse('mousePressed', s0.x, s0.y); await mouse('mouseMoved', (s0.x + s1.x) / 2, s0.y); await mouse('mouseMoved', s1.x + 40, s1.y); await mouse('mouseReleased', s1.x + 40, s1.y);
  await step(2);
  assert.equal(await S('current.x'), 5); assert.match(await text('dy'), /10\.00/);
  // keyboard on the slider: ArrowLeft takes one step (0.1)
  await ev("document.querySelector('[data-widget-id=\"x\"]').focus()"); await key('ArrowLeft', 'ArrowLeft'); await step();
  assert.equal(await S('current.x'), 4.9); assert.match(await text('dy'), /9\.80/);
  await key('Home', 'Home'); await step(); assert.equal(await S('current.x'), 0); await key('End', 'End'); await step(); assert.equal(await S('current.x'), 5);

  // numeric: + button, then the typed value
  const plus = await centre('n', 90, 30); await click(plus.x, plus.y); await step();
  assert.equal(await S('current.n'), 4); assert.match(await text('dn'), /4/);
  const field = await centre('n', 50, 30); await click(field.x, field.y);
  assert.equal(await ev("!!document.querySelector('.eevl-widget-input')"), true, 'typing field opens');
  await ev("(()=>{const i=document.querySelector('.eevl-widget-input');i.value='2,5';return true})()"); await key('Enter', 'Enter');
  assert.equal(await ev("document.querySelector('.eevl-widget-input')?.getAttribute('aria-invalid')"), 'true', 'a decimal is refused for an integer widget');
  await ev("document.querySelector('.eevl-widget-input').value='7'"); await key('Enter', 'Enter'); await step();
  assert.equal(await ev("!!document.querySelector('.eevl-widget-input')"), false); assert.equal(await S('current.n'), 7);

  // knob: a press alone commands nothing; dragging 75 px up is half of the range, and it stops at the limit
  const k0 = await centre('kn', 40, 40), k1 = await centre('kn', 40, -35);
  await mouse('mouseMoved', k0.x, k0.y); await mouse('mousePressed', k0.x, k0.y); await step(); assert.equal(await S('current.kn'), 5);
  await mouse('mouseMoved', k0.x, (k0.y + k1.y) / 2); await step(); assert.equal(await S('current.kn'), 7.5); await mouse('mouseMoved', k1.x, k1.y - 60); await mouse('mouseReleased', k1.x, k1.y - 60); await step(); assert.equal(await S('current.kn'), 10);
  await ev("document.querySelector('[data-widget-id=\"kn\"]').focus()"); await key('ArrowDown', 'ArrowDown'); await step(); assert.equal(await S('current.kn'), 9.5);
  // selector: the arrows stop at the ends, the name goes around
  const next = await centre('se', 107, 27), name = await centre('se', 60, 27);
  await click(next.x, next.y); await step(); assert.equal(await S('current.se'), 1); assert.match(await text('se'), /High/); await click(next.x, next.y); await step(); assert.equal(await S('current.se'), 1);
  await click(name.x, name.y); await step(); assert.equal(await S('current.se'), 0); assert.equal(await ev("document.querySelector('[data-widget-id=\"se\"]').getAttribute('aria-valuetext')"), 'Low');

  // XY control: one drag commands both axes in the same step; an arrow moves one of them
  await ev("document.querySelector('[data-widget-id=\"pad\"]').scrollIntoView({block:'center',behavior:'instant'})");
  const p0 = await centre('pad', 54, 59), p1 = await centre('pad', 130, -20);
  await mouse('mouseMoved', p0.x, p0.y); await mouse('mousePressed', p0.x, p0.y); await step(); assert.deepEqual(await S('current.pad'), {x: 0, y: 2.5}); await mouse('mouseMoved', p1.x, p1.y); await mouse('mouseReleased', p1.x, p1.y); await step();
  assert.deepEqual(await S('current.pad'), {x: 10, y: 5}); { const last = (await S('queue.log()')).slice(-2); assert.deepEqual(last.map((c) => c.id), ['pad.x', 'pad.y']); assert.equal(last[0].step, last[1].step); }
  await ev("document.querySelector('[data-widget-id=\"pad\"]').focus()"); await key('ArrowDown', 'ArrowDown'); await step(); assert.deepEqual(await S('current.pad'), {x: 10, y: 4.5});
  await shot('05-xy-light.png'); await ev("window.scrollTo({top:0,behavior:'instant'})");

  // button: press and release in the same instant become TWO consecutive steps (1 then 0)
  const b = await centre('btn', 30, 20);
  await mouse('mouseMoved', b.x, b.y); await mouse('mousePressed', b.x, b.y); await mouse('mouseReleased', b.x, b.y);
  await step(4);
  const log = await S('queue.log().filter(c=>c.id==="btn")');
  assert.deepEqual(log.map((c) => c.value), [1, 0], 'both edges kept'); assert.equal(log[1].step, log[0].step + 1, 'the pulse lasts exactly one step');
  // keyboard on the button: Space down/up
  await ev("document.querySelector('[data-widget-id=\"btn\"]').focus()"); await key(' ', 'Space'); await step(3);
  assert.deepEqual((await S('queue.log().filter(c=>c.id==="btn")')).map((c) => c.value), [1, 0, 1, 0]);
  // switch by keyboard
  await ev("document.querySelector('[data-widget-id=\"sw\"]').focus()"); await key(' ', 'Space'); await step(); assert.equal(await S('current.sw'), 0);
  await shot('02-desktop-interact-light.png');

  // pause: commands are disabled and the value stays frozen; restart brings back the Inspector values
  await ev("document.getElementById('run').click()");
  await click(plus.x, plus.y); assert.equal(await S('queue.pending()'), 0); assert.equal(await S('current.n'), 7);
  await ev("document.getElementById('reset').click()");
  assert.equal(await S('current.x'), 1); assert.equal(await S('current.n'), 3); assert.equal(await S('current.sw'), 0); assert.equal(await S('step'), 0);
  assert.match(await text('x'), /1\.0/); assert.equal(await ev("document.getElementById('log').children.length"), 0);

  // ---- Spanish dark, mobile with touch
  await open('dark', 'es', 390, 844, true);
  await shot('03-mobile-dark-es.png');
  assert.equal(await ev("document.documentElement.scrollWidth <= window.innerWidth"), true, 'no horizontal scroll on a phone');
  assert.match(await ev("document.getElementById('mode').textContent"), /Editar/);
  await ev("document.getElementById('mode').click(); document.getElementById('run').click()");
  const t0 = await centre('x', 12, 28), t1 = await centre('x', 148, 28);
  await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: t0.x, y: t0.y, id: 1}]});
  await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: (t0.x + t1.x) / 2, y: t0.y, id: 1}]});
  await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await step();
  const mid = await S('current.x'); assert.ok(mid > 1.5 && mid < 3.5, `touch dragged the slider to the middle: ${mid}`);
  const rect = await ev("(()=>{const r=document.getElementById('mode').getBoundingClientRect();return [r.width,r.height]})()");
  assert.ok(rect[1] >= 44, `touch target of the mode button is at least 44 px: ${rect}`);
  await shot('04-mobile-interact-dark-es.png');
  assert.deepEqual(runtimeErrors, [], `no runtime errors: ${runtimeErrors.join('\n')}`);
  console.log('Widgets browser check passed.');
} finally {
  try { ws?.close(); } catch {}
  chrome.kill(); await chromeClosed.catch(() => {}); server.close(); await rm(profile, {recursive: true, force: true}).catch(() => {});
}
