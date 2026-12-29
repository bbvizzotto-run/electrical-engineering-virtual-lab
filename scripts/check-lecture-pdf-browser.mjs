// The lesson as a PDF, by the print window of the browser: slides, one page for each, and the reading in A4, from the saved lesson and from the
// editor. What is private stays out, the questions come without answers, and the screen comes back as it was.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const at = (x, y, width, height, layer = 1) => ` data-layout-x="${x}" data-layout-y="${y}" data-layout-width="${width}" data-layout-height="${height}" data-layout-layer="${layer}"`;
const text = (id, lines, extra = '') => `<div data-role="text" id="${id}"${extra}>${lines.map(line => `<p>${line}</p>`).join('')}</div>`;
const table = rows => `<table id="tabela-${rows}"><thead><tr><th scope="col">Linha</th></tr></thead><tbody>${Array.from({ length: rows }, (_, index) => `<tr><td>Linha ${index + 1}</td></tr>`).join('')}</tbody></table>`;
const long = Array.from({ length: 30 }, (_, index) => `Parágrafo ${index + 1} da leitura. Cada amostra vai para o nível mais próximo, e o erro nunca passa da metade de um passo, seja qual for o sinal.`);
const SLIDES = [
  ['Capa', `${text('capa', ['Um', 'Dois', 'Três'], ' data-appear="items"')}<aside id="nota" data-role="speaker-note" hidden><p>NOTA PRIVADA</p></aside>`],
  ['Dois modos', `${text('topico', ['SO NO SLIDE'], ' data-show="slides"')}${text('leitura', long, ' data-show="reading"')}`],
  // The one that comes later in the file is above on the slide.
  ['Ordem', `${text('baixo', ['Segundo na leitura'], at(40, 250, 400, 60))}${text('alto', ['Primeiro na leitura'], at(40, 80, 400, 60))}`],
  ['Alto', table(12)],
  ['Questões', '<div data-role="question" data-question="numeric" id="taxa"><div data-part="statement"><p>Qual é a taxa?</p></div><ul data-part="answers" hidden><li data-value="64"></li></ul><div data-part="solution" hidden><p>GABARITO</p></div></div>'],
  ['Escrita', '<div data-role="question" data-question="essay" id="explique"><div data-part="statement"><p>Explique.</p></div><div data-part="solution" hidden><p>GABARITO</p></div></div>'],
];
const sections = SLIDES.map(([title, content], index) => `<section id="slide-${index + 1}"><h2>${title}</h2>${content}</section>`);
const lesson = extra => `<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Aula em papel</title></head><body><main data-eevl-lecture-version="1" data-lesson-id="${'ef'.repeat(16)}" lang="pt-BR"><h1>Aula em papel</h1>${
  sections.join('')}${extra}<section id="oculto" data-skip="true"><h2>SLIDE OCULTO</h2>${text('escondido', ['x'])}</section></main></body></html>`;

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-pdf-'));
const save = (name, html) => { const file = join(folder, name); writeFileSync(file, html); return file; };
/** Prints as the window of the browser would: the page is waiting for it. Returns the size of each page, in points. */
async function paper() {
  const { data } = await cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const file = Buffer.from(data, 'base64').toString('latin1');
  const count = (file.match(/\/Type\s*\/Page\b/g) ?? []).length;
  const sizes = [...file.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map(([, width, height]) => `${Math.round(width)}x${Math.round(height)}`);
  return { count, sizes: [...new Set(sizes)] };
}
// What is on the paper, as text, and the name for the file, at the time of printing. The printing itself comes after, by the protocol.
const LISTEN = `(() => { window.asked = 0; window.print = () => { window.asked += 1; };
  window.addEventListener('beforeprint', () => { window.papers = { title: document.title }; }); })()`;
const choose = async index => {
  await ev("document.querySelector('[data-more]').click()");
  await ev(`document.querySelectorAll('.lecture-menu button')[${index}].click()`);
};
const STATE = `(() => ({ title: document.title, reading: document.documentElement.hasAttribute('data-lecture-reading'), slide: document.querySelector('main > section:not([hidden])').id,
  waiting: document.querySelectorAll('main > section:not([hidden]) [data-lecture-waiting]').length, copies: document.querySelectorAll('[data-lecture-copy], [data-lecture-live]').length,
  number: document.querySelector('#taxa input').value, told: document.querySelector('#taxa .question-message').textContent, essay: document.querySelector('#explique textarea').value, menu: document.querySelector('.lecture-menu').hidden }))()`;

try {
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main')"), 'the site');
  const build = source => ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }] = await Promise.all(['html', 'page'].map(name => import('/assets/js/lecture/' + name + '.js')));
    return buildLecturePage(parseLectureHtml(${JSON.stringify(source)}));
  })()`);
  const url = pathToFileURL(save('aula.html', await build(lesson('')))).href;
  const tall = pathToFileURL(save('alta.html', await build(lesson(`<section id="slide-7"><h2>Muito alto</h2>${table(60)}</section>`)))).href;
  const open = async address => {
    await cdp('Page.navigate', { url: 'about:blank' });
    await cdp('Page.navigate', { url: address });
    await wait(() => ev("!!document.querySelector('.lecture-bar')"), 'the lesson');
    await ev(LISTEN);
  };

  await page.size(1280, 720);
  await open(url);
  // The student wrote, and checked an answer. One of the three items of the cover is shown.
  await ev(`(() => { const write = (element, value) => { element.value = value; element.dispatchEvent(new Event('input')); };
    write(document.querySelector('#taxa input'), '999'); document.querySelector('#taxa .question-check').click(); write(document.querySelector('#explique textarea'), 'RESPOSTA DO ALUNO'); })()`);
  await ev("document.querySelector('[data-next]').click()");
  const before = await ev(STATE);
  assert.deepEqual([before.waiting, before.number, before.told, before.essay], [2, '999', 'Errado.', 'RESPOSTA DO ALUNO']);

  // The text of the paper, with the rules of print and without the browser printing yet.
  const read = async index => {
    await cdp('Emulation.setEmulatedMedia', { media: 'print' });
    await ev(`(() => { const kept = window.print; window.print = () => { window.print = kept; window.dispatchEvent(new Event('beforeprint')); window.papers.text = document.body.innerText;
      window.papers.fields = [...document.querySelectorAll('[data-lecture-copy] input')].map(input => input.value); window.dispatchEvent(new Event('afterprint')); }; })()`);
    await choose(index);
    await wait(() => ev('!!window.papers?.text'), 'the paper');
    const papers = await ev('window.papers');
    await ev('delete window.papers');
    await cdp('Emulation.setEmulatedMedia', { media: '' });
    await wait(async () => JSON.stringify(await ev(STATE)) === JSON.stringify(before), 'the screen as it was');
    return papers;
  };
  const slides = await read(0), reading = await read(1);
  assert.deepEqual([slides.title, reading.title], ['Aula em papel - slides', 'Aula em papel - leitura']);
  for (const { text: found, fields } of [slides, reading]) {
    assert.doesNotMatch(found, /NOTA PRIVADA|GABARITO|SLIDE OCULTO|RESPOSTA DO ALUNO|Errado|Verificar/);
    assert.match(found, /Um\s+Dois\s+Três/, 'what waits for a click is on the paper');
    assert.match(found, /Qual é a taxa\?/);
    assert.deepEqual(fields, ['']);
  }
  assert.match(slides.text, /SO NO SLIDE/);
  assert.doesNotMatch(slides.text, /Parágrafo 1 /);
  assert.doesNotMatch(reading.text, /SO NO SLIDE/);
  assert.match(reading.text, /Parágrafo 30 /);

  // The pages. The first slide has the size of the stage, and the high one is smaller, and not divided.
  const print = async index => {
    const asked = await ev('window.asked');
    await choose(index);
    await wait(() => ev(`window.asked > ${asked}`), 'the print window');
    const result = await paper();
    await wait(async () => (await ev('document.title')) === 'Aula em papel' && !(await ev(STATE)).copies, 'the end of the print');
    return result;
  };
  assert.deepEqual(await print(0), { count: 6, sizes: ['720x405'] });
  const running = await print(1);
  assert.ok(running.count >= 2 && running.count <= 5, `${running.count} pages of text`);
  assert.deepEqual(running.sizes, ['595x842']);
  assert.deepEqual(await ev(STATE), before);
  // From the reading the slides are the same, and the text stays where it was.
  await ev("document.querySelector('[data-mode]').click()");
  await ev("(() => { const main = document.querySelector('main'); main.scrollTop = 400; })()");
  await sleep(200);
  const place = await ev("document.querySelector('main').scrollTop");
  assert.ok(place > 0);
  assert.deepEqual(await print(0), { count: 6, sizes: ['720x405'] });
  assert.deepEqual(await ev("[document.documentElement.hasAttribute('data-lecture-reading'), document.querySelector('main').scrollTop]"), [true, place]);
  // In the reading the order is the one of the eyes, also on paper.
  await cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.ok(await ev("document.querySelector('#alto').getBoundingClientRect().top < document.querySelector('#baixo').getBoundingClientRect().top"));
  await cdp('Emulation.setEmulatedMedia', { media: '' });
  // More than two pages high: it goes on in other pages, at half the size.
  await open(tall);
  assert.ok((await print(0)).count > 7);

  // Where nothing prints, the menu says so, and the screen is the same.
  await open(url);
  const still = await ev(STATE);
  await choose(1);
  await wait(() => ev("/não abriu aqui/.test(document.querySelector('.lecture-menu p').textContent)"), 'the message');
  assert.deepEqual({ ...await ev(STATE), menu: true }, still);

  // The menu by the keyboard: Escape gives the focus back, and its keys do not move the lesson.
  const key = async (name, code) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code }); };
  await key('ArrowRight', 39);
  await key('Escape', 27);
  assert.deepEqual(await ev("[document.querySelector('.lecture-menu').hidden, document.activeElement.hasAttribute('data-more'), document.querySelector('[data-more]').getAttribute('aria-expanded')]"), [true, true, 'false']);
  assert.equal((await ev(STATE)).waiting, still.waiting);

  // On a phone the full screen is in the menu, and all of the bar fits.
  await page.size(360, 700);
  await open(url);
  await ev("document.querySelector('[data-more]').click()");
  assert.deepEqual(await ev(`(() => { const seen = item => item.getClientRects().length > 0, fits = item => { const { left, right, top } = item.getBoundingClientRect(); return left >= -1 && right <= innerWidth + 1 && top >= 0; };
    return [seen(document.querySelector('[data-fullscreen]')), seen(document.querySelector('[data-wide]')), [...document.querySelectorAll('.lecture-bar > :not(.lecture-announcement), .lecture-menu > *')].filter(seen).every(fits)]; })()`), [false, true, true]);
  await page.shot('pdf-phone');

  // The editor: the lesson as it is being edited, without saving it and without a change.
  await page.size(1280, 720);
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('#sheet [data-object]')"), 'the editor');
  await ev(`(() => { const language = document.querySelector('#language'); language.value = 'pt-BR'; language.dispatchEvent(new Event('change'));
    window.papers = [];
    // The frame of the paper is only there for the print: its window prints nothing here, and keeps what it would print.
    new MutationObserver(records => { for (const { addedNodes } of records) for (const frame of addedNodes) if (frame.className === 'paper-frame') {
      const own = frame.contentWindow;
      own.print = () => { own.dispatchEvent(new Event('beforeprint')); window.papers.push([document.title, own.document.documentElement.hasAttribute('data-lecture-reading'), own.document.querySelectorAll('main > section').length, own.document.querySelectorAll('.lecture-bar').length]); own.dispatchEvent(new Event('afterprint')); };
    } }).observe(document.body, { childList: true }); })()`);
  const { root } = await cdp('DOM.getDocument', {});
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [save('editor.html', lesson(''))] });
  await wait(() => ev("document.querySelectorAll('.slide-choice').length === 7"), 'the lesson in the editor');
  await ev("document.querySelector('#more-menu').click()");
  await page.shot('pdf-editor');
  for (const [at, kind] of ['slides', 'reading'].entries()) {
    // One item, Export PDF, with the two PDFs in a panel beside it.
    await ev("(() => { if (document.querySelector('#more-menu').getAttribute('aria-expanded') !== 'true') document.querySelector('#more-menu').click(); document.querySelector('#pdf-export').click(); })()");
    await ev(`document.querySelectorAll('.s-ctx [role=menuitem]')[${at}].click()`);
    await wait(() => ev("/Janela de impressão fechada/.test(document.querySelector('#status').textContent)"), kind);
    await ev("document.querySelector('#status').textContent = ''");
  }
  assert.deepEqual(await ev('window.papers'), [['Aula em papel - slides', false, 6, 1], ['Aula em papel - leitura', true, 6, 1]]);
  assert.deepEqual(await ev("[document.title, document.querySelectorAll('.paper-frame').length, document.querySelector('#undo').disabled]"), ['EEVL Lecture', 0, true]);

  assert.deepEqual(page.runtimeErrors.filter(error => !/favicon|focus-without-user-activation/.test(error)), []);
  console.log('Lecture PDF: OK');
} finally {
  await page.close();
  rmSync(folder, { recursive: true, force: true });
}
