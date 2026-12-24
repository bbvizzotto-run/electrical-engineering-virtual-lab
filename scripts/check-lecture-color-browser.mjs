// Text color and highlighter: chosen in the bar of the text being written and in the bar above the slide.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { launchPage } from './lib/browser-page.mjs';

const folder = await mkdtemp(join(tmpdir(), 'lecture-color-'));
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 900);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const style = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).${name}`);
  const select = word => ev(`(() => {
    const walker = document.createTreeWalker(document.querySelector('.rich-edit'), 4);
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf('${word}');
      if (at !== -1) { getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + ${word.length}); return true; }
    }
  })()`);

  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('.stage-object[data-selected]')"), 'Caixa nova');
  await ev("document.querySelector('.stage-object[data-selected]').focus()");
  for (const kind of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type: kind, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(kind === 'keyDown' ? { text: '\r' } : {}) });
  await page.wait(() => ev("document.activeElement.className === 'rich-edit'"), 'Cursor no texto');
  for (const character of 'tensao de fase') await page.cdp('Input.dispatchKeyEvent', { type: 'char', text: character });
  assert.equal(await select('tensao'), true);
  await click('.rich-bar [data-ink-choice="color"]');
  assert.equal(await ev("document.querySelector('.ink-panel').hidden"), false);
  if (process.env.SHOTS) await page.shot('cor-do-texto');
  await click('.rich-bar .ink-panel [data-ink="red"]');
  assert.equal(await style('.rich-edit [data-color="red"]', 'color'), 'rgb(211, 47, 47)');
  assert.equal(await ev('getSelection().toString()'), 'tensao', 'a seleção continua');
  assert.equal(await ev("document.querySelector('.ink-panel').hidden"), true);
  await click('.rich-bar [data-ink-choice="highlight"]');
  await click('.rich-bar .ink-panel [data-ink="yellow"]');
  assert.equal(await style('.rich-edit [data-highlight="yellow"]', 'backgroundColor'), 'rgb(255, 241, 118)');
  await click('.rich-bar [data-ink-choice="highlight"]');
  await click('.rich-bar .ink-panel [data-ink="theme"]');
  assert.equal(await ev("!!document.querySelector('.rich-edit [data-highlight]')"), false, 'o marca-texto sai');
  assert.equal(await ev("!!document.querySelector('.rich-edit [data-color=\"red\"]')"), true);
  console.log('OK: cor e marca-texto no trecho selecionado, sem perder a seleção.');

  await ev("document.querySelector('.rich-edit').focus()");
  for (const kind of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type: kind, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.wait(() => ev("document.querySelector('.rich-layer').hidden"), 'Texto fechado');
  assert.equal(await style('.stage-object [data-color="red"]', 'color'), 'rgb(211, 47, 47)');
  await click('#context-bar [data-context="text-color"]');
  await click('.context-menu [data-value="blue"]');
  assert.equal(await ev("!!document.querySelector('.stage-object [data-color=\"red\"]')"), false, 'a cor da caixa toma o lugar da do trecho');
  assert.equal(await style('.stage-object [data-color="blue"]', 'color'), 'rgb(30, 111, 208)');
  await click('#undo');
  assert.equal(await ev("!!document.querySelector('.stage-object [data-color=\"red\"]')"), true);
  console.log('OK: a barra de cima pinta a caixa toda, em um passo do histórico.');

  // The saved file paints by itself, also in a dark theme.
  const lesson = blankLecture('pt-BR', 'Aula', 'Início');
  lesson.theme = { base: 'eevl-dark' };
  lesson.slides[0].objects.push({ id: 'caixa', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: [
    { tag: 'span', attrs: { 'data-highlight': 'green' }, children: ['claro'] }, ' e ', { tag: 'span', attrs: { 'data-color': 'orange' }, children: ['laranja'] },
  ] }] } });
  const file = join(folder, 'cores.html');
  await writeFile(file, buildLecturePage(lesson));
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await ev('window.onbeforeunload = null');
  void page.cdp('Page.navigate', { url: pathToFileURL(file).href }).catch(() => {});
  await page.sleep(500);
  await page.cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  await page.wait(() => ev("!!document.querySelector('.sheet [data-highlight]')"), 'Apresentação');
  assert.equal(await style('.sheet [data-highlight]', 'color'), 'rgb(17, 17, 17)', 'texto escuro sobre o marca-texto');
  assert.equal(await style('.sheet [data-color="orange"]', 'color'), 'rgb(217, 104, 11)');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: o arquivo salvo mostra as cores, com texto legível sobre o marca-texto.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
