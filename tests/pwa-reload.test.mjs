// An update takes over by itself and never reloads a page the person already used (assets/js/common.js, registerPWA).
import test from 'node:test';
import assert from 'node:assert/strict';

async function visit(controller, {framed = false, waiting = null} = {}) {
  let reloads = 0, change = null, touch = null, sent = [];
  const registration = {waiting, addEventListener() {}};
  if (waiting) waiting.postMessage = message => sent.push(message.type);
  const sw = {controller, addEventListener: (type, fn) => { if (type === 'controllerchange') change = fn; }, register: async () => registration};
  const define = (name, value) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  define('navigator', {serviceWorker: sw, languages: ['en']});
  define('location', {href: 'http://localhost/', reload: () => { reloads++; }});
  define('document', {querySelector: () => null, addEventListener() {}, documentElement: {}});
  define('matchMedia', () => ({matches: false, addEventListener() {}})); define('localStorage', {getItem: () => null, setItem() {}});
  define('addEventListener', (type, fn) => { touch ??= fn; });
  define('top', framed ? {} : globalThis);
  const {registerPWA} = await import('../assets/js/common.js');
  await registerPWA();
  return {take: (next = {}) => { sw.controller = next; change(); }, use: () => touch?.(), reloads: () => reloads, sent: () => sent};
}

test('first visit: the worker takes over and the page stays as it is', async () => {
  const page = await visit(null);
  page.take(); assert.equal(page.reloads(), 0);
});
test('a page that was not used yet loads the new version when it takes over', async () => {
  const page = await visit({});
  page.take(); assert.equal(page.reloads(), 1);
});
test('a page the person used is never reloaded', async () => {
  const page = await visit({});
  page.use(); page.take(); assert.equal(page.reloads(), 0);
});
test('losing the worker does not reload', async () => {
  const page = await visit({});
  page.take(null); assert.equal(page.reloads(), 0);
});
test('a waiting worker is activated without asking', async () => {
  const page = await visit({}, {waiting: {}});
  assert.deepEqual(page.sent(), ['SKIP_WAITING']);
});
test('a page inside another one does not touch the worker', async () => {
  const page = await visit({}, {framed: true, waiting: {}});
  assert.deepEqual(page.sent(), []);
});
