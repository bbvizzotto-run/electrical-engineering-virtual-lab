// Check lesson: each problem planted in a lesson is found, a good lesson has no warning, and the list goes to the object and to the AI.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-check-'));

const SITE = 'https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/';
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const WORDS = 'a tensão no capacitor não muda de repente e por isso o circuito demora a responder a uma mudança brusca na entrada '.repeat(20);
const wrap = slides => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>T</title></head><body>
<main data-eevl-lecture-version="1" lang="pt-BR"><h1>Aula de teste</h1>${slides.join('')}</main></body></html>`;
const at = (x, y, width, height, rotation) => `data-layout-x="${x}" data-layout-y="${y}" data-layout-width="${width}" data-layout-height="${height}" data-layout-layer="0"${rotation ? ` data-layout-rotation="${rotation}"` : ''}`;
const slide = (id, content, layout = '', title = 'Título', place = '') => `<section id="${id}"${layout && ` data-layout="${layout}"`}><h2 ${place}>${title}</h2>${content}</section>`;
const text = (id, content, extra = '') => `<div data-role="text" id="${id}" ${extra}><p>${content}</p></div>`;
const form = (id, kind, place, content = '') => `<div id="${id}" data-shape="${kind}" ${place}>${content}</div>`;

const rows = (id, count, place) => `<table id="${id}" ${place}><tbody>${'<tr><td>Palavra</td><td>Palavra</td></tr>'.repeat(count)}</tbody></table>`;

const good = [
  slide('capa', text('subtitulo', 'Subtítulo', `data-area="subtitle" ${at(87, 220, 700, 84)}`), 'cover'),
  slide('texto', text('texto-1', WORDS.slice(0, 700)) + text('texto-2', WORDS, 'data-show="reading"')),
  slide('desenho', [
    form('caixa', 'box', at(0, 110, 220, 96), '<strong>Fonte</strong><br>gera símbolos'), form('seta', 'arrow', at(230, 150, 87, 16)),
    form('elipse', 'ellipse', at(327, 110, 220, 96), 'cabe aqui dentro'), form('decisao', 'diamond', at(654, 110, 220, 96), 'cabe?'),
    // A turned text and a label beside a line do not touch anything.
    text('girado', 'Texto girado', at(20, 300, 200, 42, 15)), text('rotulo', 'nome', at(230, 110, 87, 40)),
    // A text over a shape without words is its label, and not a mistake.
    form('moldura', 'box', at(400, 280, 300, 120)), text('na-moldura', 'Texto na moldura', at(420, 300, 260, 42)),
  ].join(''), 'title-only'),
  slide('figura', `<img id="imagem" alt="ponto" src="${PIXEL}" ${at(0, 90, 300, 200)}><table id="tabela" ${at(400, 90, 400, 80)}><tbody><tr><td>a</td><td>b</td></tr></tbody></table>`, 'title-only'),
  // The height of a table is the one of its rows, whatever the box in the file (EEVL-LECTURE-FORMAT.md): alone, this one is as it should be.
  slide('linhas', rows('crescida', 6, at(0, 90, 400, 60)) + text('depois', 'Abaixo da tabela', at(0, 380, 400, 42)) + text('colchetes', '[Pausa para perguntas]', at(450, 90, 400, 42)), 'title-only'),
  // A label along a diagonal is near another text only for who looks at the box around it.
  slide('giros', text('inclinado', 'Realimentação do sinal', at(100, 200, 320, 42, 45)) + text('vizinho', 'Entrada', at(290, 140, 120, 42))
    + form('em-pe', 'ellipse', at(500, 200, 220, 96, 90), 'cabe aqui'), 'title-only', 'Título girado', at(300, 340, 400, 60, 20)),
  slide('oculto', text('oculto-1', 'Só na fala', 'data-show="slides"')).replace('<section', '<section data-skip="true"'),
];
const bad = [
  slide('alto', text('alto-1', WORDS.slice(0, 1300)) + text('alto-2', 'Leitura.', 'data-show="reading"')),
  slide('formas', form('cheia', 'box', at(0, 110, 220, 96), WORDS.slice(0, 130)) + form('losango', 'diamond', at(300, 110, 220, 96), 'comparação longa demais')
    + form('fora', 'box', at(800, 300, 220, 96), 'Saída') + form('longe', 'arrow', at(800, 420, 200, 16)), 'title-only'),
  slide('textos', text('baixo', WORDS.slice(0, 300), at(0, 300, 500, 60)) + text('um', 'Primeiro texto do slide', at(0, 100, 400, 42)) + text('outro', 'Segundo texto do slide', at(40, 106, 400, 42)), 'title-only'),
  slide('tabela', `<table id="larga" ${at(0, 90, 200, 60)}><tbody><tr>${'<td>Palavra</td>'.repeat(9)}</tr></tbody></table>`, 'title-only'),
  slide('titulo', text('titulo-1', 'x', at(0, 300, 200, 42)), 'title-only', `Um título ${'comprido demais '.repeat(9)}`.trim()),
  slide('conteudo', `<img id="sem-texto" alt="" src="${PIXEL}">${text('falta', '[Figura: o receptor]')}${text('formula', '<code data-math="inline">\\frac{1}{</code>')}
    <div id="trocado" data-app="entropy-coding"><a href="${SITE}simulators/electrical-circuits/rl-rc/index.html">RC</a></div>`),
  slide('topicos', text('topicos-1', 'Só na fala', 'data-show="slides"')),
  slide('vazio', ''),
  slide('sobre', rows('empurra', 6, at(0, 90, 400, 60)) + text('coberto', 'Texto sob a tabela', at(0, 200, 400, 42)), 'title-only'),
  slide('sai', rows('comprida', 12, at(0, 90, 400, 300)), 'title-only'),
  // Placed at the bottom of its box, a text that does not fit grows from the top.
  slide('base', text('na-base', WORDS.slice(0, 300), `${at(0, 200, 500, 60)} data-valign="bottom"`), 'title-only'),
  // A title has its place too, and in the cover a long one grows from the top.
  slide('titulo-direita', text('t-1', 'x', at(0, 200, 200, 42)), 'title-only', 'Curto', at(700, 0, 400, 60)),
  slide('titulo-embaixo', text('t-2', 'x', at(0, 200, 200, 42)), 'title-only', 'Curto', at(0, 480, 400, 60)),
  slide('titulo-de-pe', text('t-3', 'x', at(0, 300, 200, 42)), 'title-only', 'Curto', at(-20, 100, 400, 60, 90)),
  slide('capa-longa', '', 'cover', 'Um título de capa que ocupa linhas demais '.repeat(5).trim()),
  slide('giradas', form('caixa-girada', 'box', at(0, 150, 220, 60, 30), WORDS.slice(0, 90)) + text('rotulo-girado', 'Realimentação do sinal', at(400, 200, 320, 42, 45)) + text('por-cima', 'Texto por cima do rótulo', at(480, 200, 300, 42)), 'title-only'),
];

const page = await launchPage({ shots: process.env.SHOTS });
try {
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const status = () => ev("document.querySelector('#status').textContent");
  await page.size(1366, 768);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); window.confirm = () => true; })()");
  await page.cdp('Page.bringToFront');
  await page.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });

  const open = async (name, slides) => {
    const file = join(folder, name);
    await writeFile(file, wrap(slides));
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
    await page.wait(() => ev(`document.querySelector('#file-name').textContent === '${name}' || document.querySelector('#status').dataset.error === 'true'`), `Aula ${name}`);
    assert.notEqual(await ev("document.querySelector('#status').dataset.error"), 'true', await status());
  };
  const check = async () => {
    await ev("document.querySelector('#check-lesson').click()");
    await page.wait(() => ev("document.querySelector('#check-dialog').open"), 'Conferir aula');
    return ev("[...document.querySelectorAll('.check-issue')].map(x => [x.dataset.code, Number(/\\d+/.exec(x.querySelector('strong').textContent)[0]), x.querySelector('.hint')?.textContent ?? ''])");
  };
  const close = () => ev("document.querySelector('#check-close').click()");

  await open('boa.html', good);
  assert.deepEqual(await check(), []);
  assert.equal(await ev("document.querySelector('#check-copy').hidden"), true);
  assert.match(await ev("document.querySelector('#check-summary').textContent"), /^Nada a corrigir/);
  await close();
  assert.equal(await status(), 'Aula carregada');
  assert.equal(await ev("document.querySelector('.measure-room')"), null);
  console.log('OK: uma aula em que tudo cabe não tem avisos, com título, texto e forma girados, rótulo e texto dentro de uma moldura.');

  await open('ruim.html', bad);
  await page.wait(() => status().then(value => value.startsWith('Aula carregada, com avisos')), 'Aviso ao abrir');
  const issues = await check();
  assert.deepEqual(issues.map(([code, number, excerpt]) => `${number} ${code}${excerpt ? ` ${excerpt.slice(1, 10)}` : ''}`), [
    '1 tall',
    '2 shape a tensão ', '2 shape comparaçã', '2 outside Saída”', '2 outside',
    '3 height a tensão ', '3 overlap Segundo t',
    '4 width Palavra P', '5 title',
    '6 math \\frac{1}{', '6 app RC”', '6 tall',
    '7 unread',
    // A table that grows is a mistake when it reaches another text or the end of the slide.
    '9 overlap Texto sob', '10 outside Palavra P', '11 height a tensão ',
    '12 title-outside', '13 title-outside', '14 title-outside', '15 title',
    '16 shape a tensão ', '16 overlap Texto por',
    // What is only to look at comes last.
    '6 alt', '6 figure', '8 empty',
  ]);
  await page.shot('conferir');
  console.log('OK: cada problema plantado aparece no slide certo, com o começo do texto do objeto.');

  // The size of the window, the zoom of the browser and the one of the slide do not change what is found.
  await close();
  for (const [scale, width] of [[1.25, 1093], [.75, 1821], [2, 683]]) {
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor: scale, mobile: false });
    assert.deepEqual(await check(), issues, `Zoom ${scale}`);
    await close();
  }
  await page.size(1366, 768);
  for (let step = 0; step < 4; step++) await ev("document.querySelector('#zoom-in').click()");
  assert.deepEqual(await check(), issues);
  await close();
  await ev("document.querySelector('#zoom-fit').click()");
  await check();
  console.log('OK: o resultado é o mesmo com outros tamanhos de janela, com zoom do navegador e com zoom do slide.');

  // The list for the AI has the ids and the sizes.
  await ev("navigator.clipboard.writeText('antes')");
  await ev("document.querySelector('#check-copy').click()");
  await page.wait(() => status().then(value => value.startsWith('Avisos copiados')), 'Cópia');
  const copied = await ev('navigator.clipboard.readText()');
  assert.match(copied, /^Avisos do editor sobre a aula “Aula de teste”\./);
  assert.equal(copied.trim().split('\n').filter(line => line.startsWith('- ')).length, issues.length);
  assert.match(copied, /- Slide 1 \(#alto\): o conteúdo passa da altura do slide: \d{3} \/ 540/);
  assert.match(copied, /- Slide 3 \(#textos, #baixo\): o conteúdo não cabe na altura do objeto: \d{3} \/ 60/);
  assert.match(copied, /- Slide 3 \(#textos, #outro\): o texto fica em cima de outro \(#um\)/);
  // Where the browser refuses, the list comes as a file.
  await check();
  await ev("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: () => Promise.reject(new Error('não')) } }); document.querySelector('#check-copy').click()");
  await page.wait(() => readFile(join(folder, 'avisos-da-aula.txt'), 'utf8').then(value => value === copied.replace(/\r\n/g, '\n')), 'Lista baixada');
  console.log('OK: Copiar para a IA leva os avisos com os ids e as medidas, ou baixa um arquivo.');

  // A warning goes to its object, or only to the slide.
  await check();
  await ev("[...document.querySelectorAll('.check-issue')].find(x => x.dataset.code === 'overlap').click()");
  assert.deepEqual(await ev("[document.querySelector('#check-dialog').open, document.querySelector('#slide-list [aria-current]').dataset.slide, !!document.querySelector('.selection:not([hidden])')]"), [false, 'textos', true]);
  // The title has no id in the file: it is selected all the same.
  assert.match(copied, /- Slide 12 \(#titulo-direita\): parte do título fica fora do slide/);
  await check();
  await ev("[...document.querySelectorAll('.check-issue')].find(x => x.dataset.code === 'title-outside').click()");
  assert.deepEqual(await ev("[document.querySelector('#slide-list [aria-current]').dataset.slide, !!document.querySelector('.selection:not([hidden])'), document.activeElement.dataset.object]"), ['titulo-direita', true, '@title']);
  await check();
  await ev("[...document.querySelectorAll('.check-issue')].find(x => x.dataset.code === 'unread').click()");
  assert.equal(await ev("document.querySelector('#slide-list [aria-current]').dataset.slide"), 'topicos');
  // The check does not change the lesson.
  assert.equal(await ev("document.querySelector('#undo').disabled"), true);
  await page.size(390, 800, true);
  await check();
  assert.equal(await ev(`(() => { const dialog = document.querySelector('#check-dialog'); const button = document.querySelector('#check-copy').getBoundingClientRect();
    return dialog.scrollWidth <= dialog.clientWidth && button.bottom <= innerHeight && button.top > 0; })()`), true);
  await page.shot('conferir-celular');
  await close();
  console.log('OK: um toque no aviso leva ao objeto, a aula não muda, e a lista cabe no celular com os botões à vista.');

  // A lesson without reading text: the check says that it does not look for it.
  await page.size(1366, 768);
  assert.equal(await ev("document.querySelector('#check-report > .hint')"), null);
  await open('sem-leitura.html', [slide('um', text('um-1', 'Texto', 'data-show="slides"'))]);
  assert.deepEqual(await check(), []);
  assert.match(await ev("document.querySelector('#check-report > .hint').textContent"), /não tem nenhum texto de leitura/);
  await close();

  // The editor does not ask for a linked image, and writes its description in its place: that text is not measured, and nothing waits for it.
  const linked = (id, place = '') => `<img id="${id}" alt="${WORDS.slice(0, 160).trim()}" src="figuras/nao-existe.png" ${place}>`;
  await open('imagens.html', [slide('ausente', linked('i1') + text('t1', WORDS.slice(0, 200))), slide('pequena', linked('i2', at(0, 90, 120, 60)), 'title-only')]);
  assert.deepEqual((await check()).map(([code, number]) => `${number} ${code}`), ['1 linked', '2 linked']);
  await close();

  // A font that arrives late: the measure waits for it, and is the one of that font.
  const held = [];
  page.hold(held);
  await page.cdp('Fetch.enable', { patterns: [{ urlPattern: '*.woff2*' }] });
  await open('fonte.html', [slide('um', text('t1', 'iiiii '.repeat(10), at(0, 90, 400, 42)), 'title-only')]);
  assert.deepEqual(await check(), []);
  await close();
  await ev(`(() => { const sheet = new CSSStyleSheet();
    sheet.replaceSync('@font-face { font-family: "Fonte tardia"; src: url("/assets/vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2"); } .measure-room .thumb { --lecture-font: "Fonte tardia" !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; })()`);
  await ev("document.querySelector('#check-lesson').click()");
  await page.wait(() => held.length === 1, 'Pedido da fonte');
  await page.sleep(400);
  assert.equal(await ev("document.querySelector('#check-dialog').open"), false);
  await page.cdp('Fetch.disable');
  await page.wait(() => ev("document.querySelector('#check-dialog').open"), 'Conferência com a fonte');
  assert.deepEqual(await ev("[...document.querySelectorAll('.check-issue')].map(x => x.dataset.code)"), ['height']);
  await close();
  console.log('OK: a conferência espera pela fonte, não mede a descrição de uma imagem vinculada, e diz quando não há texto de leitura.');

  assert.deepEqual(page.runtimeErrors.filter(value => !/favicon|logoEEVL\.svg|inline style/.test(value)), []);
} finally {
  await page.close();
  await rm(folder, { recursive: true, force: true });
}
