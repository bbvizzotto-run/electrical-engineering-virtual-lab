// Real-browser check of the FastSim Examples menu: six categories, each opening its examples in a panel to the side (hover, keyboard, click).
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-examples-menu-browser.mjs
import assert from 'node:assert/strict';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {launchPage} from './lib/browser-page.mjs';

const count = EXAMPLES.filter(e => e.category === 'power-systems').length;
const page = await launchPage();
const {ev, wait, cdp, runtimeErrors} = page;
const key = (k, code, vk) => cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk});
try {
  await page.size(1440, 900);
  await page.navigate('/experiments/fast-sim/');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'FastSim ready');
  await ev("document.querySelector('#examples-btn').click()");
  assert.equal(await ev("document.querySelectorAll('.s-ctx > [role=menuitem]').length"), 6, 'six categories');
  assert.equal(await ev("[...document.querySelectorAll('.s-ctx > [role=menuitem]')].every(b => b.getAttribute('aria-haspopup') === 'menu')"), true);
  const at = await ev("(() => { const r = document.querySelectorAll('.s-ctx > [role=menuitem]')[1].getBoundingClientRect(); return {x: r.x + 40, y: r.y + r.height / 2}; })()");
  await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', ...at});
  await wait(() => ev(`document.querySelectorAll('.s-ctx-sub [role=menuitem]').length === ${count}`), 'hover opens the Power Systems panel');
  const geo = await ev("(() => { const m = document.querySelector('.s-ctx:not(.s-ctx-sub)').getBoundingClientRect(), s = document.querySelector('.s-ctx-sub').getBoundingClientRect(); return {gap: s.left - m.right, top: s.top, bottom: s.bottom}; })()");
  assert.ok(geo.gap >= -4 && geo.gap <= 8, 'the panel opens beside the menu: ' + JSON.stringify(geo));
  assert.ok(geo.top >= 0 && geo.bottom <= 900, 'the panel stays inside the window');
  await ev("document.querySelector('.s-ctx-sub [role=menuitem]').focus()");
  await key('ArrowLeft', 'ArrowLeft', 37);
  assert.equal(await ev("document.querySelectorAll('.s-ctx-sub').length"), 0, 'Left closes only the panel');
  assert.equal(await ev("document.querySelectorAll('.s-ctx').length"), 1);
  await key('ArrowRight', 'ArrowRight', 39);
  assert.equal(await ev("document.querySelectorAll('.s-ctx-sub [role=menuitem]').length"), count, 'Right reopens it');
  await ev("[...document.querySelectorAll('.s-ctx-sub [role=menuitem]')].find(b => /IEEE 33/.test(b.textContent)).click()");
  await wait(() => ev("document.querySelectorAll('.s-ctx').length === 0"), 'choosing an example closes everything');
  // A fresh page: the example opened above finishes loading on its own time and could move the focus while the menu is open.
  await page.navigate('/experiments/fast-sim/');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'FastSim ready again');
  // Focus after the pointer: hover, then Esc closes only the panel; the menu answers to the keys afterwards. No artificial .focus() here.
  const row = (i) => ev(`(() => { const r = document.querySelectorAll('.s-ctx:not(.s-ctx-sub) > [role=menuitem]')[${i}].getBoundingClientRect(); return {x: r.x + 40, y: r.y + r.height / 2}; })()`);
  const hover = async (i) => cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', ...(await row(i))});
  const inMenu = () => ev("!!document.activeElement.closest('.s-ctx')");
  await ev("document.querySelector('#examples-btn').click()");
  await hover(0);
  await wait(() => ev("document.querySelectorAll('.s-ctx-sub').length === 1"), 'hover opens a panel');
  assert.equal(await inMenu(), true, 'the focus is inside the menu after hover: ' + await ev("document.activeElement.tagName + '#' + document.activeElement.id + ' hasFocus=' + document.hasFocus()"));
  await key('Escape', 'Escape', 27);
  assert.equal(await ev("document.querySelectorAll('.s-ctx-sub').length"), 0, 'Esc after hover closes only the panel');
  assert.equal(await ev("document.querySelectorAll('.s-ctx').length"), 1, 'the menu stays open');
  await key('ArrowDown', 'ArrowDown', 40);
  assert.equal(await inMenu(), true, 'the menu still answers to the keys');
  // Open by keyboard, enter the panel, hover another category: the focus never falls to the page and the keys keep working.
  await key('ArrowRight', 'ArrowRight', 39);
  assert.ok(await ev("document.querySelectorAll('.s-ctx-sub [role=menuitem]').length > 0"), 'Right opens the panel of the focused category');
  assert.equal(await ev("!!document.activeElement.closest('.s-ctx-sub')"), true, 'the focus is on a child of the panel');
  await hover(3);
  await wait(() => ev("document.querySelectorAll('.s-ctx-sub').length === 1 && document.querySelector('.s-ctx-sub').getAttribute('aria-label') === document.querySelectorAll('.s-ctx:not(.s-ctx-sub) > [role=menuitem]')[3].textContent.replace(/\\u25B8/, '')"), 'the panel of the other category');
  assert.equal(await inMenu(), true, 'the focus did not fall to the page');
  await key('ArrowDown', 'ArrowDown', 40);
  assert.equal(await ev("document.querySelectorAll('.s-ctx-sub').length"), 0, 'moving by key leaves the old panel');
  await key('ArrowRight', 'ArrowRight', 39);
  await key('Escape', 'Escape', 27);
  assert.equal(await ev("document.querySelectorAll('.s-ctx-sub').length"), 0, 'Esc closes the panel');
  assert.equal(await ev("document.querySelectorAll('.s-ctx').length"), 1);
  await key('Escape', 'Escape', 27);
  assert.equal(await ev("document.querySelectorAll('.s-ctx').length"), 0, 'a second Esc closes the menu');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  Examples menu: categories open to the side');
} finally { await page.close(); }
