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

} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
