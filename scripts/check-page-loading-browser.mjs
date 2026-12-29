// Real-browser startup regression: fresh profile, throttled network, deliberately stalled translations,
// late recovery after the watchdog, then reload after the newly installed service worker controls the page.
// CHROME=<path> EEVL_CHROME_NO_SANDBOX=1 node scripts/check-page-loading-browser.mjs
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const page = await launchPage();
const {cdp, ev, wait} = page;
const app = '/experiments/fast-sim/index.html';
const state = () => ev(`(() => {
  const bar = document.getElementById('eevl-loading');
  return {ready: document.documentElement.dataset.ready === '1', error: document.documentElement.dataset.error || '',
    phase: bar?.dataset.phase, state: bar?.dataset.state, hint: bar?.querySelector('.eevl-loading-hint')?.textContent,
    reload: bar ? !bar.querySelector('.eevl-loading-reload').hidden : false};
})()`);
const ready = async label => {
  const result = await wait(async () => {
    const s = await state();
    return s.ready || s.error ? s : false;
  }, label, 120000);
  assert.equal(result.error, '', JSON.stringify(result));
  assert.equal(result.ready, true);
  await wait(() => ev("!document.getElementById('eevl-loading')"), label + ': bar removed');
};
try {
  await cdp('Network.enable');
  await cdp('Network.clearBrowserCache');
  await cdp('Network.setCacheDisabled', {cacheDisabled: true});
  await cdp('Network.emulateNetworkConditions', {offline: false, latency: 80, downloadThroughput: 500000, uploadThroughput: 250000});
  const paused = [];
  page.hold(paused);
  await cdp('Fetch.enable', {patterns: [{urlPattern: '*/experiments/fast-sim/locales.json*'}]});
  await page.navigate(app);
  await wait(() => paused.length > 0, 'cold startup: translation request', 120000);
  await wait(async () => (await state()).phase === 'translations', 'translations stage');
  assert.equal(await ev('!!navigator.serviceWorker.controller'), false, 'first visit is not controlled yet');
  assert.equal((await state()).ready, false);
  assert.equal((await state()).state, 'loading');

  // Advance only the page clock, not the network or timers. This exercises the real
  // watchdog while the request is held, without adding two minutes to every run.
  await ev("window.__startupNow = Date.now; Date.now = () => window.__startupNow() + 121000; true");
  try {
    await wait(async () => (await state()).state === 'error', 'stalled translation watchdog');
    const stalled = await state();
    assert.equal(stalled.phase, 'translations');
    assert.equal(stalled.reload, true);
    assert.ok(stalled.hint);
  } finally {
    await ev("Date.now = window.__startupNow; delete window.__startupNow; true");
    await cdp('Fetch.disable');
  }
  await ready('first startup recovered');
  await wait(() => ev('!!navigator.serviceWorker.controller'), 'first service worker activation', 120000);
  // The first locales request preceded registration. Verify the newly active worker
  // has no cached copy before testing the controlled, cold request.
  assert.equal(await ev("caches.match(new URL('locales.json', location.href).href).then(r => !!r)"), false);
  await cdp('Network.clearBrowserCache');
  const timeOrigin = await ev('performance.timeOrigin');
  await page.navigate(app);
  await wait(() => ev(`performance.timeOrigin !== ${timeOrigin}`), 'new document after reload');
  await ready('startup controlled by freshly installed service worker');
  assert.equal(await ev('!!navigator.serviceWorker.controller'), true);
  console.log('PASS cold throttled startup, stalled translations, late recovery, and first service worker');
} catch (error) {
  console.error('Startup diagnostic:', await state().catch(() => null), page.runtimeErrors, page.warnings);
  throw error;
} finally {
  await page.close();
}
