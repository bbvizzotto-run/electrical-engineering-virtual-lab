import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pickLanguage, loadingMessage, initPageLoading, TEXTS, SLOW_AFTER_MS} from '../assets/js/ui/page-loading.js';

test('page loading: language comes from the saved choice, then the browser, then pt-BR', () => {
  assert.equal(pickLanguage('en', 'pt-BR'), 'en');
  assert.equal(pickLanguage(null, 'es-MX'), 'es');
  assert.equal(pickLanguage('', 'pt'), 'pt-BR');
  assert.equal(pickLanguage('fr', 'de'), 'pt-BR');
  assert.equal(pickLanguage('fr', 'en-US'), 'en');
});

test('page loading: every language has every text, and the progress text carries app, done and total', () => {
  const keys = Object.keys(TEXTS['pt-BR']).sort();
  for (const lang of Object.keys(TEXTS)) assert.deepEqual(Object.keys(TEXTS[lang]).sort(), keys, lang);
  for (const lang of Object.keys(TEXTS)) {
    const m = loadingMessage(lang, {app: 'FastSim', done: 12, total: 230});
    assert.match(m.text, /FastSim/); assert.match(m.text, /12/); assert.match(m.text, /230/);
    assert.equal(m.hint, ''); assert.equal(loadingMessage(lang, {app: 'X', slow: true}).hint, TEXTS[lang].slow);
    const e = loadingMessage(lang, {state: 'error', app: 'FastSim'});
    assert.match(e.text, /FastSim/); assert.equal(e.reload, TEXTS[lang].reload); assert.ok(e.hint);
  }
  assert.equal(loadingMessage('pt-BR', {app: 'A', done: 0, total: 9}).text, 'Carregando A…');
});

function fakePage({links = [], scripts = []} = {}) {
  const listeners = new Map(), mk = () => ({textContent: '', hidden: false, style: {}, dataset: {}, listeners: {}, addEventListener(t, f) { this.listeners[t] = f; }, setAttribute(k, v) { this[k] = v; }, remove() { this.removed = true; }});
  const parts = {'.eevl-loading-text': mk(), '.eevl-loading-hint': mk(), '.eevl-loading-fill': mk(), '.eevl-loading-reload': mk()};
  const box = {...mk(), dataset: {app: 'FastSim'}, querySelector: (s) => parts[s]};
  const scriptEls = scripts.map((src) => ({...mk(), src, hasAttribute: () => false}));
  const root = {dataset: {}};
  const observers = [];
  const doc = {title: 'T', documentElement: root, getElementById: (id) => (id === 'eevl-loading' ? box : null), querySelectorAll: (s) => (s.startsWith('link') ? links.map((href) => ({href})) : scriptEls)};
  class PerformanceObserver { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() { this.off = true; } }
  class MutationObserver { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() { this.off = true; } }
  return {doc, box, parts, root, scriptEls, observers, listeners, win: {addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: (type) => listeners.delete(type), navigator: {language: 'en-US'}, localStorage: {getItem: () => null}, PerformanceObserver, MutationObserver, location: {reload() { this.reloaded = true; }}}};
}

test('page loading: counts the modules that arrived, then removes the bar when the app is ready', () => {
  const p = fakePage({links: ['http://h/a.js', 'http://h/b.js', 'http://h/c.js'], scripts: ['http://h/app.js']});
  let t = 0;
  const api = initPageLoading({doc: p.doc, win: p.win, now: () => t});
  assert.equal(api.total, 4); assert.equal(api.lang, 'en');
  assert.match(p.parts['.eevl-loading-text'].textContent, /^Loading FastSim/);
  p.observers[0].cb({getEntries: () => [{name: 'http://h/a.js'}, {name: 'http://h/b.js'}, {name: 'http://h/other.png'}]});
  assert.equal(api.done, 2);
  assert.equal(p.parts['.eevl-loading-fill'].style.width, '50%');
  assert.match(p.parts['.eevl-loading-text'].textContent, /2 of 4 files/);
  t = SLOW_AFTER_MS + 1;
  p.observers[0].cb({getEntries: () => []});
  assert.equal(p.parts['.eevl-loading-hint'].textContent, TEXTS.en.slow);
  p.root.dataset.ready = '1'; p.observers[1].cb();
  assert.ok(p.box.removed); assert.ok(p.observers.every((o) => o.off));
});

test('page loading: a failure (app error or a module that did not load) shows the message and a reload button', () => {
  const p = fakePage({links: ['http://h/a.js'], scripts: ['http://h/app.js']});
  initPageLoading({doc: p.doc, win: p.win});
  p.scriptEls[0].listeners.error();
  assert.equal(p.box.dataset.state, 'error'); assert.match(p.parts['.eevl-loading-text'].textContent, /Could not load FastSim/);
  assert.equal(p.parts['.eevl-loading-reload'].hidden, false);
  p.parts['.eevl-loading-reload'].listeners.click();
  assert.equal(p.win.location.reloaded, true);
  const q = fakePage({links: ['http://h/a.js']}); q.root.dataset.error = 'boom';
  initPageLoading({doc: q.doc, win: q.win});
  assert.equal(q.box.dataset.state, 'error');
});

test('page loading: a page without the bar markup is left alone', () => {
  assert.equal(initPageLoading({doc: {getElementById: () => null}, win: {}}), null);
});

const APPS = {'experiments/fast-sim/index.html': 'FastSim', 'experiments/circuit-editor/index.html': 'Spice', 'experiments/scripts/index.html': 'Scripts', 'experiments/lecture-l2/index.html': 'EEVL Lecture'};
for (const [file, app] of Object.entries(APPS)) {
  test(`${app} page uses the shared loading bar before its app module`, async () => {
    const html = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    assert.match(html, new RegExp(`<div class="eevl-loading" id="eevl-loading"[^>]*data-app="${app}"`));
    assert.match(html, /assets\/css\/page-loading\.css/);
    assert.ok(html.indexOf('page-loading.js') < html.search(/<script type="module" src="(?:\.\/)?(?:app|editor)\.js/));
    assert.match(html, /<script type="module" src="[^"]*page-loading\.js[^"]*" data-loader>/);
  });
}

test('page loading: ready may be signalled on <body> (EEVL Scripts)', () => {
  const p = fakePage({links: ['http://h/a.js']});
  p.doc.body = {dataset: {}};
  initPageLoading({doc: p.doc, win: p.win});
  p.doc.body.dataset.ready = '1'; p.observers[1].cb();
  assert.ok(p.box.removed);
});

test('page loading: completed resource count is not readiness, and stage changes reset the stall clock', () => {
  const p = fakePage({links: ['http://h/a.js']});
  let t = 0;
  initPageLoading({doc: p.doc, win: p.win, now: () => t, stallMs: 100, maxMs: 1000});
  t = 90;
  p.observers[0].cb({getEntries: () => [{name: 'http://h/a.js'}]});
  assert.equal(p.box.dataset.phase, 'interface');
  assert.match(p.parts['.eevl-loading-text'].textContent, /Initializing FastSim/);
  assert.equal(p.box.dataset.determinate, undefined);
  assert.equal(p.box.removed, undefined);
  t = 180;
  p.root.dataset.loadingPhase = 'editors'; p.observers[1].cb();
  assert.equal(p.box.dataset.state, 'loading');
  assert.match(p.parts['.eevl-loading-text'].textContent, /code editors/);
  t = 281; p.observers[1].cb();
  assert.equal(p.box.dataset.state, 'error');
  assert.match(p.parts['.eevl-loading-hint'].textContent, /code editors.*timed out/);
  assert.equal(p.parts['.eevl-loading-reload'].hidden, false);
  p.root.dataset.ready = '1'; p.observers[1].cb();
  assert.ok(p.box.removed);
  assert.equal(p.listeners.size, 0);
});

test('page loading: an uncaught exception or rejected promise is surfaced; listeners detach on ready', () => {
  for (const [kind, event] of [['error', {message: 'syntax boom'}], ['unhandledrejection', {reason: new Error('promise boom')}]]) {
    const p = fakePage();
    initPageLoading({doc: p.doc, win: p.win});
    p.listeners.get(kind)(event);
    assert.equal(p.box.dataset.state, 'error');
    assert.match(p.parts['.eevl-loading-hint'].textContent, /boom/);
    p.root.dataset.ready = '1'; p.observers[1].cb();
    assert.equal(p.listeners.size, 0);
  }
});

test('page loading: duplicate or unrelated resources do not extend the deadline', () => {
  const p = fakePage({links: ['http://h/a.js', 'http://h/b.js']});
  let t = 0;
  const api = initPageLoading({doc: p.doc, win: p.win, now: () => t, stallMs: 100});
  p.observers[0].cb({getEntries: () => [{name: 'http://h/a.js'}]});
  t = 101;
  p.observers[0].cb({getEntries: () => [{name: 'http://h/a.js'}, {name: 'http://h/other.png'}]});
  assert.equal(api.done, 1);
  assert.equal(p.box.dataset.state, 'error');
  api.stop();
});

test('page loading: absolute deadline bounds even a continuously progressing startup', () => {
  const p = fakePage();
  let t = 0;
  const api = initPageLoading({doc: p.doc, win: p.win, now: () => t, stallMs: 100, maxMs: 150});
  t = 80; p.root.dataset.loadingPhase = 'translations'; p.observers[1].cb();
  t = 151; p.root.dataset.loadingPhase = 'editors'; p.observers[1].cb();
  assert.equal(p.box.dataset.state, 'error');
  api.stop();
});
