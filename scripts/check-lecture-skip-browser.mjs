// A hidden slide: marked in the editor, passed over by the presentation of the saved file.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { launchPage } from './lib/browser-page.mjs';

const folder = await mkdtemp(join(tmpdir(), 'lecture-skip-'));
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 900);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const press = async (key, code, keyCode) => {
    for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
  };
  const menu = () => ev(`document.querySelector('#slide-list .slide-choice[aria-current]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 120 }))`);
  const marked = () => ev("document.querySelector('#slide-list .slide-choice[aria-current]').hasAttribute('data-skip')");

  await menu();
  await click('.s-ctx [data-id="skip-slide"]');
  assert.equal(await marked(), true);
  await menu();
  await click('.s-ctx [data-id="unskip-slide"]');
  assert.equal(await marked(), false);
  await click('#undo');
  assert.equal(await marked(), true);
  console.log('OK: ocultar e mostrar no menu da miniatura, um passo do histórico cada.');

  const lesson = blankLecture('pt-BR', 'Aula', 'Um');
  for (const [id, title] of [['dois', 'Dois'], ['tres', 'Três'], ['quatro', 'Quatro']]) {
    const slide = structuredClone(lesson.slides[0]);
    Object.assign(slide, { id, title, objects: [] });
    delete slide.section;
    lesson.slides.push(slide);
  }
  for (const at of [0, 2, 3]) lesson.slides[at].skip = true;
  // Something that appears on the only visible slide: going on at the end does not hide it again.
  lesson.slides[1].objects = [{ id: 'aparece', appear: 'object', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: ['aparece'] }] } }];
  const html = buildLecturePage(lesson);
  assert.equal(html.match(/<section[^>]* data-skip="true"/g).length, 3);
  const file = join(folder, 'ocultos.html');
  await writeFile(file, html);
  await ev('window.onbeforeunload = null');
  void page.cdp('Page.navigate', { url: pathToFileURL(file).href }).catch(() => {});
  await page.sleep(500);
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.wait(() => ev("!!document.querySelector('[data-next]')"), 'Apresentação');
  const at = () => ev("[...document.querySelectorAll('main > section')].findIndex(x => !x.hidden)");
  const ends = () => ev("['previous', 'next'].map(name => document.querySelector(`[data-${name}]`).getAttribute('aria-disabled'))");
  assert.equal(await at(), 1, 'começa no primeiro que não está oculto');
  const waiting = () => ev("document.querySelectorAll('[data-lecture-waiting]').length");
  assert.equal(await waiting(), 1);
  await press('PageDown', 'PageDown', 34);
  assert.equal(await waiting(), 0);
  for (const [key, code] of [['PageDown', 34], ['ArrowRight', 39], ['End', 35]]) {
    await press(key, key, code);
    assert.deepEqual([await at(), await waiting()], [1, 0], `${key} no fim`);
  }
  await ev("document.querySelector('[data-next]').click()");
  assert.equal(await waiting(), 0, 'o botão no fim');
  assert.deepEqual(await ends(), ['false', 'true']);
  await press('PageUp', 'PageUp', 33);
  assert.equal(await waiting(), 1);
  assert.deepEqual(await ends(), ['true', 'false']);
  for (const [key, code] of [['PageDown', 34], ['PageUp', 33], ['End', 35], ['Home', 36]]) {
    await press(key, key, code);
    assert.equal(await at(), 1, key);
  }
  await ev("(() => { const x = document.querySelector('.lecture-bar select'); x.value = '2'; x.dispatchEvent(new Event('change')); })()");
  assert.equal(await at(), 2, 'a lista ainda mostra o oculto');
  await press('PageDown', 'PageDown', 34);
  assert.equal(await at(), 2);
  await press('PageUp', 'PageUp', 33);
  assert.equal(await at(), 1);
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: a apresentação salva pula os ocultos.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
