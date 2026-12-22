import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lectureAppContent } from '../assets/js/lecture/app.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-reading-'));
const entropy = JSON.parse(await readFile(new URL('data/simulators.json', repository), 'utf8')).find(app => app.id === 'entropy-coding');
const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const long = 'A entropia mede a informação média de cada símbolo da fonte. Quanto mais previsível a fonte, menor a entropia, e menos bits bastam para representar a mensagem sem perda. ';
const page = await launchPage({ shots: process.env.SHOTS });
try {
  const { ev } = page;
  await page.size(1366, 768);
  const site = `http://127.0.0.1:${page.port}/`;
  const lesson = { version: 1, lang: 'pt-BR', title: 'Codificação de entropia', slides: [
    { id: 'ideia', title: 'A ideia', objects: [
      { id: 'topicos', show: 'slides', content: node('ul', [node('li', ['Símbolo raro, mais bits']), node('li', ['Símbolo comum, menos bits'])]) },
      { id: 'explicacao', show: 'reading', content: node('p', [long.repeat(3)]) },
      { id: 'tabela', layout: { x: 480, y: 10, width: 390, height: 190, layer: 0 }, content: node('table', [node('tbody', [node('tr', [node('th', ['Símbolo']), node('th', ['Código'])]), node('tr', [node('td', ['a']), node('td', ['0'])])])]) },
      { id: 'nota', content: node('aside', [node('p', ['Só para o professor.'])], { 'data-role': 'speaker-note' }) }] },
    { id: 'desenho', title: 'O canal', objects: [
      { id: 'fonte', layout: { x: 60, y: 120, width: 220, height: 110, layer: 0 }, content: node('div', ['Fonte'], { 'data-shape': 'box' }) },
      { id: 'canal', layout: { x: 560, y: 120, width: 220, height: 110, layer: 0 }, content: node('div', ['Codificador'], { 'data-shape': 'box' }) },
      { id: 'seta', layout: { x: 290, y: 165, width: 260, height: 16, layer: 0 }, content: node('div', [], { 'data-shape': 'arrow', 'aria-label': 'da fonte ao codificador' }) },
      { id: 'legenda', show: 'reading', content: node('p', [long]) }] },
    { id: 'pratica', title: 'Experimente', objects: [{ id: 'app', content: lectureAppContent(entropy, 'pt-BR') }] },
    { id: 'fim', title: 'Para saber mais', objects: [{ id: 'final', content: node('p', [long.repeat(6)]) }] },
  ] };
  const file = join(folder, 'aula.html');
  await writeFile(file, buildLecturePage(lesson, { site }));
  const open = async (query = '') => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    await page.cdp('Page.navigate', { url: pathToFileURL(file).href + query });
    await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula');
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const seen = id => ev(`(r => r.width > 0 && r.height > 0)(document.querySelector('#${id}').getBoundingClientRect())`);
  const current = () => ev("Number(document.querySelector('.lecture-bar select').value)");

  await open();
  assert.deepEqual([await seen('topicos'), await seen('explicacao')], [true, false]);
  await click('[data-mode]');
  assert.deepEqual([await seen('topicos'), await seen('explicacao'), await seen('tabela'), await seen('nota')], [false, true, true, false]);
  assert.equal(await ev("[...document.querySelectorAll('main > section')].every(section => section.offsetHeight > 0)"), true);
  assert.equal(await ev("getComputedStyle(document.querySelector('main > h1')).position"), 'static');
  // Order of the document, one below the other, in a column of comfortable width.
  assert.equal(await ev("(() => { const at = id => document.getElementById(id).getBoundingClientRect(); return at('explicacao').bottom <= at('tabela').top && at('explicacao').width <= 760 && at('fonte').top < at('legenda').top; })()"), true);
  assert.equal(await ev("(() => { const at = id => document.getElementById(id).getBoundingClientRect(); return at('canal').left - at('fonte').right > 150 && at('canal').right <= at('legenda').right + 1; })()"), true, 'o desenho continua montado');
  await page.shot('leitura-topo');
  // The slides follow the scroll, and the application opens when it gets close.
  assert.equal(await ev("document.querySelectorAll('.app-frame').length"), 0);
  await ev("(() => { const s = document.querySelector('.lecture-bar select'); s.value = '2'; s.dispatchEvent(new Event('change')); })()");
  await page.wait(() => ev("document.querySelector('#app').dataset.appState === 'open'"), 'Aplicativo na leitura', 30000);
  await page.sleep(500);
  assert.equal(await current(), 2);
  await page.shot('leitura-app');
  await ev("document.querySelector('main').scrollTop = 0");
  await page.wait(async () => await current() === 0, 'Rolagem até o começo');
  await ev("document.querySelector('main').scrollTop = 1e6");
  await page.wait(async () => await current() === 3, 'Rolagem até o fim');
  // The keys scroll instead of changing the slide.
  await ev("document.querySelector('main').scrollTop = 0; document.querySelector('main').focus()");
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 });
  await page.wait(() => ev("document.querySelector('main').scrollTop > 300"), 'PageDown rola');
  // Back to the slides, on the one being read, with the same application.
  await ev("(window.kept = document.querySelector('.app-frame')) && (() => { const s = document.querySelector('.lecture-bar select'); s.value = '2'; s.dispatchEvent(new Event('change')); })()");
  await click('[data-mode]');
  assert.equal(await ev("document.querySelectorAll('main > section:not([hidden])').length"), 1);
  assert.deepEqual([await current(), await seen('app'), await ev("document.querySelector('.app-frame') === kept && !!kept.contentWindow")], [2, true, true]);
  assert.equal(await ev("(r => Math.abs(r.width / r.height - 16 / 9) < .02)(document.querySelector('main > section:not([hidden]) .sheet').getBoundingClientRect())"), true);
  console.log('OK: leitura em coluna, conteúdo de cada modo, desenho inteiro, aplicativo, rolagem e volta aos slides.');

  await open('?mode=reading');
  assert.equal(await seen('explicacao'), true);
  const pages = async () => {
    const { data } = await page.cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
    const pdf = Buffer.from(data, 'base64');
    if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'leitura.pdf'), pdf);
    return (pdf.toString('latin1').match(/\/MediaBox\s*\[[^\]]+\]/g) ?? []).map(box => box.match(/[\d.]+/g).map(Number).slice(2).map(Math.round).join('x'));
  };
  const printed = await pages();
  assert.ok(printed.length >= 1 && printed.length <= 3 && printed.every(size => /^59[4-6]x84[1-3]$/.test(size)), printed.join());
  await click('[data-mode]');
  assert.equal((await pages()).length, 4, 'nos slides, uma página por slide');
  await page.size(390, 844, true);
  await click('[data-mode]');
  await page.sleep(200);
  assert.equal(await ev("innerWidth === 390 && document.querySelector('main').scrollWidth <= 390 && document.querySelector('.lecture-bar').scrollWidth <= 390"), true);
  assert.equal(await ev("[...document.querySelectorAll('.lecture-bar > :is(button, select)')].filter(b => b.offsetWidth).every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })"), true);
  await page.shot('leitura-celular');
  console.log('OK: leitura pelo endereço, folha A4 no papel, um slide por página nos slides e celular.');

  await page.size(1366, 768);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1 && !!document.querySelector('#read .tool-icon')"), 'Editor');
  await click('#new-lesson');
  await click('#add-text');
  await ev("(() => { const s = document.querySelector('[data-field=\"show\"]'); s.value = 'reading'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const id = await ev("document.querySelector('.stage-object[data-selected]').dataset.object");
  assert.equal(await ev("document.querySelector('.object-slot[data-only]')?.contains(document.querySelector('[data-selected]')) && !document.querySelector('[data-selected] .grip') && !document.querySelector('[data-field=\"width\"]')"), true);
  await page.shot('leitura-editor');
  await click('#read');
  await page.wait(() => ev(`!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('#${id}')?.getClientRects().length`), 'Ler, no editor');
  await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('[data-mode]').click()");
  assert.equal(await ev(`document.querySelector('#presentation iframe').contentDocument.querySelector('#${id}').getClientRects().length`), 0);
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico/.test(message)), []);
  console.log('OK: editor marca o texto só de leitura e abre a aula nos dois modos.');
} finally {
  await page.close();
  await rm(folder, { recursive: true, force: true });
}
