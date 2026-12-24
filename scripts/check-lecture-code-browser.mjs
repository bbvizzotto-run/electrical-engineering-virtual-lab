import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-code-'));
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  // The presentation goes first: to leave the editor with changes, the browser asks a question that would stop the check.
  const lesson = blankLecture('pt-BR', 'Aula', 'Início');
  lesson.slides[0].objects.push({ id: 'codigo', content: { tag: 'pre', attrs: { 'data-language': 'python' }, children: [{ tag: 'code', attrs: {}, children: ['for x in y:  # laço'] }] } });
  const file = join(folder, 'aula.html');
  await writeFile(file, buildLecturePage(lesson));
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("location.protocol === 'file:' && !!document.querySelector('.lecture-bar')"), 'Apresentação');
  const shown = await ev("(() => { const x = document.querySelector('.sheet pre .tok-keyword'); return [x?.textContent, getComputedStyle(x).fontWeight, document.querySelector('.sheet pre code').textContent]; })()");
  assert.deepEqual(shown, ['for', '700', 'for x in y:  # laço']);
  console.log('OK: a apresentação colore o mesmo código, sob a CSP.');
  // Several lines and characters of HTML: the same text in the saved file, in the presentation and in the editor that opens it again.
  const sources = {
    python: 's = """<b>&amp;</b>\n# dentro"""\nif a < b and c > d: pass',
    matlab: '%{\n<script>x</script>\n%}\ny = x\';',
  };
  const awkward = blankLecture('pt-BR', 'Aula', 'Início');
  for (const [language, source] of Object.entries(sources)) awkward.slides[0].objects.push({ id: `codigo-${language}`, content: { tag: 'pre', attrs: { 'data-language': language }, children: [{ tag: 'code', attrs: {}, children: [source] }] } });
  const second = join(folder, 'linhas.html');
  await writeFile(second, buildLecturePage(awkward));
  await page.cdp('Page.navigate', { url: pathToFileURL(second).href });
  await page.wait(() => ev("location.href.endsWith('linhas.html') && !!document.querySelector('.sheet pre .tok-comment, .sheet pre .tok-string')"), 'Segunda apresentação');
  const texts = scope => ev(`Object.fromEntries([...document.querySelectorAll('${scope} pre[data-language]')].map(x => [x.dataset.language, x.textContent]))`);
  assert.deepEqual(await texts('.sheet'), sources);
  assert.equal(await ev("document.querySelectorAll('.sheet pre script, .sheet pre b').length"), 0);
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [second] });
  await page.wait(() => ev("!!document.querySelector('.stage-object pre[data-language=matlab]')"), 'Aula reaberta');
  assert.deepEqual(await texts('.stage-object'), sources);
  console.log('OK: o texto de várias linhas e com caracteres de HTML é o mesmo na apresentação e ao reabrir.');
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  const colored = "[...document.querySelectorAll('.stage-object pre[data-language] span')].map(x => x.className + ':' + x.textContent).join()";
  const set = (field, value) => ev(`(() => { const x = document.querySelector('[data-field="${field}"]'); x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await ev("document.querySelector('#add-code').click()");
  await page.wait(() => ev("!!document.querySelector('[data-field=\"language\"]')"), 'Campo da linguagem');
  await ev(`(() => { const x = document.querySelector('[data-field="text-1"]'); x.value = 'def f():  # soma\\n    return 1'; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await set('language', 'python');
  assert.equal(await ev(colored), 'tok-keyword:def,tok-comment:# soma,tok-keyword:return,tok-number:1');
  assert.equal(await ev("document.activeElement.dataset.field"), 'language');
  await ev("document.querySelector('#undo').click()");
  assert.equal(await ev(colored), '');
  await ev("document.querySelector('#redo').click()");
  assert.notEqual(await ev(colored), '');
  console.log('OK: a linguagem do código é escolhida nas propriedades, colore o slide e entra no histórico.');
  // With the keyboard: the typed letter chooses in the list, and the focus stays in it.
  await ev('document.querySelector(\'[data-field="language"]\').focus()');
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV', text: 'v', windowsVirtualKeyCode: 86 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86 });
  await page.wait(() => ev("document.querySelector('.stage-object[data-selected] pre').dataset.language === 'vhdl'"), 'Linguagem pelo teclado');
  assert.equal(await ev('document.activeElement.dataset.field'), 'language');
  console.log('OK: a linguagem também é escolhida pelo teclado, sem perder o foco.');

} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
