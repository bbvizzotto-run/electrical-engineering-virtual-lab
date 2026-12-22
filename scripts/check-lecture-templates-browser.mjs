import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

const page = await launchPage({ shots: process.env.SHOTS });
try {
  const { ev } = page;
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const rect = selector => ev(`(r => ({ x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
  const ids = () => ev("[...document.querySelectorAll('#blocks .stage-object[data-object]')].map(x => x.dataset.object)");
  const slides = () => ev("document.querySelectorAll('#slide-list li').length");
  const press = async (key, code, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: code, modifiers });
  };
  // The buttons of the bar can be reached, and no handle is under them.
  const reachable = () => ev(`(() => { window.blocked = null; const view = document.querySelector('#workspace').getBoundingClientRect(); return [...document.querySelectorAll('.object-bar button, .stage-object[data-selected] > .grip')].filter(b => !b.disabled && b.offsetWidth).every(b => { const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return x > view.x && x < view.right && y > view.y && y < view.bottom && (b.contains(document.elementFromPoint(x, y)) || !(window.blocked = b.outerHTML.slice(0, 90) + JSON.stringify(r) + document.elementFromPoint(x, y)?.outerHTML.slice(0, 120))); }); })()`);
  const open = async () => {
    await page.navigate('/experiments/lecture-l2/');
    await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#templates .tool-icon')"), 'Editor');
    await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-lesson').click(); })()");
  };
  await page.size(1366, 768);
  await open();
  await click('#templates');
  assert.equal(await ev("document.querySelectorAll('.template-choice').length"), 9);
  await page.wait(() => ev("!!document.querySelector('[data-template=equation] svg')"), 'Equação na prévia');
  await page.sleep(300);
  assert.equal(await ev("[...document.querySelectorAll('.template-preview')].every(x => { const a = x.getBoundingClientRect(), b = x.querySelector('.sheet').getBoundingClientRect(); return Math.abs(a.width - 2 - b.width) < 3 && b.height >= 130; })"), true);
  await page.shot('modelos-galeria');
  // The empty slide is filled. After that, each template is a new slide.
  await click('[data-template="steps"]');
  assert.deepEqual([await slides(), await ev("document.querySelector('#current-title').textContent")], [1, 'Passo a passo']);
  await page.shot('modelos-passos');
  await click('#templates');
  await click('[data-template="topics"]');
  assert.equal(await slides(), 2);
  assert.deepEqual(await ids(), ['topicos-1', 'leitura-1']);
  await click('#undo');
  assert.equal(await slides(), 1);
  await click('#duplicate-slide');
  assert.deepEqual([await slides(), (await ids()).length, (await ids()).includes('etapa-4')], [2, 6, true]);
  // A title that someone wrote stays.
  await click('#add-slide');
  await ev("(() => { const x = document.querySelector('#slide-title'); x.value = 'Meu título'; x.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await click('#templates');
  await click('[data-template="table"]');
  assert.deepEqual([await slides(), await ev("document.querySelector('#current-title').textContent"), (await ids()).length], [3, 'Meu título', 2]);
  await click('#delete-slide');
  assert.equal(await slides(), 2);
  await click('#slide-list li:nth-child(2) button');
  console.log('OK: modelos com prévia, slide vazio preenchido, novo slide e slide duplicado.');

  // Bar of the object.
  await click('[data-object="etapa-4"]');
  assert.equal(await ev("document.querySelector('.object-bar').hidden"), false);
  assert.equal(await reachable(), true, await ev('window.blocked'));
  assert.equal(await ev("[...document.querySelectorAll('.object-bar button')].every(b => b.getAttribute('aria-label') && b.title)"), true);
  await click('[data-action="duplicate"]');
  assert.equal(await ev("document.querySelector('[data-selected]').dataset.object"), 'etapa-7');
  const [copy, original] = [await rect('[data-object="etapa-7"]'), await rect('[data-object="etapa-4"]')];
  assert.ok(copy.x > original.x && copy.y > original.y);
  assert.equal(await reachable(), true, await ev('window.blocked'));
  await page.shot('barra-objeto');
  const layerOf = id => ev(`Number(document.querySelector('[data-object="${id}"] > .object-content').style.zIndex)`);
  await click('[data-action="back"]');
  assert.ok(await layerOf('etapa-7') < await layerOf('etapa-4'));
  assert.equal(await ev("document.querySelector('[data-action=back]').disabled && document.querySelector('.object-bar').contains(document.activeElement)"), true);
  await click('[data-action="forward"]');
  assert.ok(await layerOf('etapa-7') > await layerOf('etapa-4'));
  await click('[data-action="remove"]');
  assert.deepEqual([(await ids()).includes('etapa-7'), await ev("document.querySelector('.object-bar').hidden")], [false, true]);
  // In the text, the order. The keys do the same.
  await click('#add-slide');
  await click('#add-text');
  await click('#add-code');
  assert.deepEqual(await ids(), ['texto-1', 'codigo-1']);
  assert.equal(await reachable(), true, await ev('window.blocked'));
  await click('[data-action="back"]');
  assert.deepEqual(await ids(), ['codigo-1', 'texto-1']);
  await ev("document.querySelector('[data-object=\"codigo-1\"]').focus()");
  await press('d', 68, 2);
  assert.deepEqual(await ids(), ['codigo-1', 'codigo-2', 'texto-1']);
  await press('Delete', 46);
  assert.deepEqual(await ids(), ['codigo-1', 'texto-1']);
  // Delete inside a field erases text, not the object.
  await click('[data-object="texto-1"]');
  await ev("document.querySelector('[data-field=\"text-1\"]').focus()");
  await press('Delete', 46);
  assert.equal((await ids()).length, 2);
  await click('[data-object="codigo-1"]');
  // The bar leaves the way during a drag, and returns beside the object.
  const grip = await rect('[data-selected] > [data-move]');
  const mouse = (type, x, y) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await mouse('mousePressed', x, y);
  await mouse('mouseMoved', x - 60, y + 90);
  assert.equal(await ev("getComputedStyle(document.querySelector('.object-bar')).visibility"), 'hidden');
  await mouse('mouseReleased', x - 60, y + 90);
  assert.equal(await ev("getComputedStyle(document.querySelector('.object-bar')).visibility"), 'visible');
  assert.equal(await reachable(), true, await ev('window.blocked'));
  console.log('OK: barra do objeto com duplicar, ordem, camada e excluir, por clique e por teclado, sem cobrir as alças.');

  await page.size(390, 844, true);
  await page.sleep(300);
  await click('[data-object="texto-1"]');
  await page.sleep(300);
  assert.equal(await reachable(), true, await ev('window.blocked'));
  await page.shot('barra-celular');
  await click('#templates');
  assert.equal(await ev("document.querySelector('#template-dialog').scrollWidth <= document.querySelector('#template-dialog').clientWidth"), true);
  await page.shot('modelos-celular');
  await click('#template-close');
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico/.test(message)), []);
  console.log('OK: barra e modelos no celular.');
} finally { await page.close(); }
