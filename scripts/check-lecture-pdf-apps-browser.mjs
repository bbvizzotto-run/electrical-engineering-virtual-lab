// The applications in the PDF of a lesson, in Chrome: a still picture of what each one shows at that moment, also on the slides that are
// not on the screen, from the saved lesson and from the editor. No run starts, and the lesson and its frames stay as they were.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lectureAppContent } from '../assets/js/lecture/app.js';
import { serializeLecture } from '../assets/js/lecture/document.js';
import { lectureSimPartContent, lectureSimulationStart } from '../assets/js/lecture/sim.js';
import { launchPage } from './lib/browser-page.mjs';
import { pdfTexts } from './lib/pdf-text.mjs';

const catalog = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'));
const model = await readFile(new URL('../experiments/fast-sim/examples/anti-windup.evlm', import.meta.url), 'utf8');
const box = (x, y, width, height) => ({ x, y, width, height, layer: 0 });
const compact = id => lectureAppContent(catalog.find(app => app.id === id), 'pt-BR');
const inside = content => ({ ...content, attrs: { ...content.attrs, 'data-app-from': 'lesson' } });
const lesson = {
  version: 1, lang: 'pt-BR', title: 'Simuladores em papel', slides: [
    { id: 'slide-1', title: 'Capa', objects: [{ id: 'texto', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: ['Sem simulador'] }] } }] },
    { id: 'slide-2', title: 'Entropia', objects: [{ id: 'app-1', content: compact('entropy-coding'), layout: box(0, 0, 874, 430) }] },
    { id: 'slide-3', title: 'Imagem', objects: [{ id: 'app-2', content: inside(compact('image-compression-dct')), layout: box(0, 0, 874, 430) }] },
    { id: 'slide-4', title: 'Circuito', objects: [{ id: 'parte-1', content: lectureSimPartContent('simulacao-1', 'circuit'), layout: box(0, 0, 874, 430) }] },
    { id: 'slide-5', title: 'Resposta', objects: [{ id: 'parte-2', content: lectureSimPartContent('simulacao-1', 'figure', { figure: 1 }), layout: box(0, 0, 874, 430) }] },
    { id: 'slide-6', title: 'Código', objects: [{ id: 'parte-3', content: lectureSimPartContent('script-1', 'code', { app: 'scripts' }), layout: box(0, 0, 874, 430) }] },
  ],
  simulations: [{ id: 'simulacao-1', app: 'fast-sim', state: lectureSimulationStart(model) }, { id: 'script-1', app: 'scripts', state: lectureSimulationStart('t = 0:0.1:1;\ny = sin(t);\ndisp(y)\n', 'scripts') }],
};
// The same circuit, running without an end, at the pace of the clock.
const live = { ...lesson, title: 'Ao vivo', slides: lesson.slides.slice(3, 5),
  simulations: [{ ...lesson.simulations[0], state: { ...lesson.simulations[0].state, run: { live: true, continuous: true, window: 2, realtime: true } } }] };

const titles = lesson.slides.slice(1).map(({ objects: [{ content }] }) => content.children[0].children[0]);

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp } = page;
const folder = await mkdtemp(join(tmpdir(), 'eevl-pdf-apps-'));
/** The page of a frame of another origin, or without one: a target of its own. */
const frameOf = async part => {
  const { targetId } = await wait(async () => (await cdp('Target.getTargets')).targetInfos.find(target => target.type === 'iframe' && target.url.includes(part)), `quadro ${part}`, 60000);
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  return expression => ev(expression, { sessionId });
};
// Not the copies that keep the place of an object on a narrow screen.
const APPS = "[...document.querySelectorAll(':not(.object-ghost) > .object-content > :is([data-app], [data-sim])')]";
const STATE = `(() => ({ slide: document.querySelector('main > section:not([hidden])').id, reading: document.documentElement.hasAttribute('data-lecture-reading'), title: document.title,
  states: ${APPS}.map(x => x.dataset.appState ?? ''), frames: document.querySelectorAll('.app-frame').length,
  left: document.querySelectorAll('.app-picture, .lecture-curtain, [data-app-still], [data-lecture-still]').length }))()`;
/** What the browser would print is kept in window.paper: the images, and the text around them. */
const LISTEN = `(() => { window.print = () => { window.dispatchEvent(new Event('beforeprint'));
  window.paper = { pictures: [...document.querySelectorAll('.app-picture')].map(x => ({ alt: x.alt, width: x.width, height: x.height, natural: x.naturalWidth, svg: decodeURIComponent(x.src.slice(x.src.indexOf(',') + 1)) })),
    curtain: document.querySelector('.lecture-curtain')?.textContent ?? null };
  window.dispatchEvent(new Event('afterprint')); }; })()`;
const choose = async index => { await ev("window.paper = null; document.querySelector('[data-more]').click()"); await ev(`document.querySelectorAll('.lecture-menu button')[${index}].click()`); };
const textOf = svg => svg.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

try {
  await page.size(1280, 760);
  await cdp('Page.setBypassCSP', { enabled: false });
  await page.navigate('/experiments/lecture-l2/');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  // The file of the student, with this copy of the site.
  const build = lesson => ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }, { buildLectureApp, lectureAppFiles, lectureAppPackage }] = await Promise.all(['html', 'page', 'embedded-app'].map(name => import('/assets/js/lecture/' + name + '.js')));
    const site = location.origin + '/', get = (path, as = 'json') => fetch(site + path).then(answer => answer[as]());
    const pack = await get(lectureAppPackage('image-compression-dct')), files = lectureAppFiles(pack, 'pt-BR');
    const [styles, texts, messages] = await Promise.all([Promise.all(files.styles.map(path => get(path, 'text'))), get(files.locales), get(files.messages)]);
    const app = buildLectureApp(pack, { language: files.language, styles, texts: texts[files.language], messages, drawings: [] });
    return buildLecturePage(parseLectureHtml(${JSON.stringify(serializeLecture(lesson))}), { site, packages: [app] });
  })()`);
  const file = join(folder, 'aula.html');
  const running = join(folder, 'viva.html');
  await writeFile(file, await build(lesson));
  await writeFile(running, await build(live));
  const open = async path => {
    await cdp('Page.navigate', { url: 'about:blank' });
    await cdp('Page.navigate', { url: pathToFileURL(path).href });
    await wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula');
    await ev(LISTEN);
  };
  await open(file);

  // The student goes to the entropy application and changes it, and runs the simulation. The two others were never opened.
  await ev("document.querySelector('[data-next]').click()");
  await wait(() => ev(`${APPS}[0].dataset.appState === 'open'`), 'Aplicativo aberto', 40000);
  const entropy = await frameOf('entropy-coding');
  await wait(() => entropy("!!document.querySelector('textarea')?.value"), 'Aplicativo pronto');
  await entropy("(() => { const x = document.querySelector('textarea'); x.value = 'ESTADO DO ALUNO ESTADO'; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await ev("(() => { const x = document.querySelector('.lecture-bar select'); x.value = x.options[3].value; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await wait(() => ev(`${APPS}[2].dataset.appState === 'open'`), 'Circuito aberto', 60000);
  const circuit = await frameOf('part=circuit');
  await circuit("document.querySelector('#lesson-run').click()");
  await wait(() => circuit("!!window.__fastSimLastResult && document.querySelector('#lesson-stop').hidden"), 'Simulação', 90000);
  await page.shot('pdf-apps-circuito');
  const before = await ev(STATE);
  assert.deepEqual([before.slide, before.states], ['slide-4', ['open', '', 'open', '', '']]);
  const runs = await circuit("window.__runs = 0, document.querySelector('#lesson-run').addEventListener('click', () => { window.__runs += 1; }), !!window.__fastSimLastResult");
  assert.equal(runs, true);

  for (const [index, name] of ['slides', 'leitura'].entries()) {
    await choose(index);
    assert.match(await ev("document.querySelector('.lecture-curtain')?.textContent ?? ''"), /Preparando os simuladores/);
    if (!index) await page.shot('pdf-apps-cortina');
    await wait(() => ev('!!window.paper'), `Papel: ${name}`, 90000);
    const { pictures, curtain } = await ev('window.paper');
    assert.match(curtain, /Salvar como PDF/);
    assert.deepEqual(pictures.map(({ alt }) => alt), titles, name);
    for (const picture of pictures) assert.ok(picture.natural > 300 && picture.width > 300 && picture.height > 150, JSON.stringify({ ...picture, svg: '' }));
    const [first, second, third, fourth, fifth] = pictures.map(({ svg }) => svg);
    assert.match(textOf(first), /ESTADO DO ALUNO ESTADO/);
    assert.match(textOf(second), /Fator de qualidade/);
    assert.match(second, /<img [^>]*src="data:image\/png/);
    assert.ok((third.match(/<path/g) ?? []).length > 20, 'O circuito');
    assert.match(fourth, /<(?:path|polyline)/, 'A figura da simulação que o aluno rodou no outro slide');
    assert.match(textOf(fifth).replaceAll(' ', ''), /y=sin\(t\);/);
    for (const svg of [first, second, third, fourth, fifth]) assert.doesNotMatch(svg, /<script|\son[a-z]+=|(?:src|href)="(?!data:|#)|url\((?!#|data:|&quot;data:)/i, 'O retrato não carrega nem executa nada');
    await wait(async () => JSON.stringify(await ev(STATE)) === JSON.stringify(before), 'A tela de antes');
  }
  assert.equal(await circuit('window.__runs'), 0, 'Nenhuma execução');
  assert.equal(await entropy("document.querySelector('textarea').value"), 'ESTADO DO ALUNO ESTADO');
  console.log('OK: o PDF tem o estado de cada simulador, também o dos slides fora da tela, sem executar nada.');

  // The real pages. The window of the browser would tell the page before and after it prints, as this does.
  await ev("window.print = () => { window.asked = true; }");
  for (const [index, name, sizes] of [[0, 'slides', '720x405'], [1, 'leitura', '595x842']]) {
    await ev('window.asked = false');
    await choose(index);
    await wait(() => ev('window.asked'), 'Janela de impressão', 90000);
    const { data } = await cdp('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
    const pdf = Buffer.from(data, 'base64'), written = pdf.toString('latin1');
    assert.deepEqual([...new Set([...written.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map(([, width, height]) => `${Math.round(width)}x${Math.round(height)}`))], [sizes]);
    const pages = (written.match(/\/Type\s*\/Page\b/g) ?? []).length;
    if (index) assert.ok(pages >= 2 && pages <= 4, `${pages} páginas de leitura`);
    else assert.equal(pages, 6);
    // The words of the applications can be found in the file itself: they are text of the PDF, and not a picture of it.
    const found = pdfTexts(pdf).join(' ').replaceAll(' ', '');
    for (const words of ['Sem simulador', 'ESTADO DO ALUNO ESTADO', 'Fator de qualidade', 'Anti-windup by conditional integration', 'disp(y)']) assert.ok(found.includes(words.replaceAll(' ', '')), `${name}: ${words}`);
    if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, `simuladores-${name}.pdf`), pdf);
    await wait(async () => JSON.stringify(await ev(STATE)) === JSON.stringify(before), 'A tela de antes');
  }

  // Giving up.
  await ev('window.asked = false');
  await choose(0);
  await ev("document.querySelector('.lecture-curtain button').click()");
  await wait(async () => JSON.stringify(await ev(STATE)) === JSON.stringify(before), 'Cancelado');
  assert.equal(await ev('window.asked'), false);
  console.log('OK: páginas geradas, e Cancelar deixa a aula como estava.');

  // A simulation that is running goes on, and the PDF has the moment of the picture.
  await open(running);
  await wait(() => ev(`${APPS}[0].dataset.appState === 'open'`), 'Circuito ao vivo', 60000);
  const moving = await frameOf('part=circuit');
  await moving("document.querySelector('#lesson-run').click()");
  await wait(() => moving("!document.querySelector('#lesson-stop').hidden"), 'Em execução');
  await page.sleep(2500);
  await choose(0);
  await wait(() => ev('!!window.paper'), 'Papel', 90000);
  const seen = await ev('window.paper.pictures.map(x => x.svg)');
  assert.equal(seen.length, 2);
  await wait(async () => !(await ev(STATE)).left, 'A tela de antes');
  assert.equal(await moving("!document.querySelector('#lesson-stop').hidden"), true, 'Continua em execução');
  await moving("document.querySelector('#lesson-stop').click()");
  console.log('OK: uma simulação ao vivo continua, com o instante do retrato no PDF.');

  // Giving up while the site did not answer yet: its answer comes later, and opens nothing.
  const held = [];
  page.hold(held);
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*logoEEVL.svg*' }] });
  await open(file);
  const untouched = await ev(STATE);
  assert.deepEqual([untouched.states, untouched.frames], [['', '', '', '', ''], 0]);
  await choose(0);
  // One application of the site and the first part of the simulations. The others of them wait for their turn.
  await wait(() => held.length >= 2, 'Pedidos ao site');
  await ev("document.querySelector('.lecture-curtain button').click()");
  await wait(async () => JSON.stringify(await ev(STATE)) === JSON.stringify(untouched), 'Cancelado com o site em silêncio');
  while (held.length) await cdp('Fetch.continueRequest', { requestId: held.shift() });
  await page.sleep(3000);
  assert.deepEqual(await ev(STATE), untouched, 'A resposta atrasada não abre nada');
  assert.equal(held.length, 0, 'Nem as outras partes pedem a vez');
  assert.equal(await ev('window.paper'), null);
  await cdp('Fetch.disable');
  // The slides still open their applications, one after the other.
  await ev("(() => { const x = document.querySelector('.lecture-bar select'); x.value = x.options[3].value; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await wait(() => ev(`${APPS}[2].dataset.appState === 'open'`), 'O circuito abre depois', 60000);
  console.log('OK: cancelar antes da resposta do site não deixa nada abrir depois.');

  // Without the site: what came in the file has its picture, and the others only their link, as the menu says.
  await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', { urls: ['*logoEEVL.svg*'] });
  await open(file);
  await choose(0);
  await wait(() => ev('!!window.paper'), 'Papel sem o site', 90000);
  assert.deepEqual((await ev('window.paper.pictures')).map(({ alt }) => alt), [titles[1]]);
  await wait(() => ev("!document.querySelector('.lecture-menu').hidden && !document.querySelector('.lecture-curtain')"), 'Aviso');
  assert.match(await ev("document.querySelector('.lecture-menu p').textContent"), /só com o link: Codificação de entropia.*FastSim.*Scripts/);
  // One that had failed on the screen keeps its notice, and Try again still works.
  await ev("document.querySelector('[data-more]').click(); document.querySelector('[data-next]').click()");
  await wait(() => ev(`${APPS}[0].dataset.appState === 'failed'`), 'Aviso na tela', 30000);
  const failed = await ev(STATE);
  await choose(1);
  await wait(() => ev('!!window.paper'), 'Papel sem o site', 90000);
  await wait(async () => JSON.stringify(await ev(STATE)) === JSON.stringify(failed), 'O mesmo aviso');
  await cdp('Network.setBlockedURLs', { urls: [] });
  await ev(`${APPS}[0].querySelector('.app-status button').click()`);
  await wait(() => ev(`${APPS}[0].dataset.appState === 'open'`), 'Tentar de novo', 40000);
  console.log('OK: sem o site, o PDF tem o link, e o menu diz de quais.');

  // The editor: the applications open with what the teacher prepared, and close with the window.
  await page.navigate('/experiments/lecture-l2/');
  await wait(() => ev("location.protocol === 'http:' && document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  await ev(`(() => { const language = document.querySelector('#language'); language.value = 'pt-BR'; language.dispatchEvent(new Event('change')); window.paper = null;
    new MutationObserver(records => { for (const { addedNodes } of records) for (const frame of addedNodes) if (frame.className === 'paper-frame') {
      const own = frame.contentWindow;
      own.print = () => { own.dispatchEvent(new Event('beforeprint')); window.paper = [...own.document.querySelectorAll('.app-picture')].map(x => decodeURIComponent(x.src)); own.dispatchEvent(new Event('afterprint')); };
    } }).observe(document.body, { childList: true }); })()`);
  // A password is not readable in a picture either.
  const hidden = await ev(`(async () => { const { pictureOf } = await import('/assets/js/lesson-picture.js'), frame = document.createElement('iframe'); document.body.append(frame);
    frame.contentDocument.body.innerHTML = '<input type="password"><input type="text" value="visível">'; frame.contentDocument.querySelector('input').value = 'segredo';
    const { svg } = await pictureOf(frame.contentWindow); frame.remove(); return svg; })()`);
  assert.ok(!hidden.includes('segredo') && hidden.includes('"•••••••"') && hidden.includes('visível'));
  await writeFile(join(folder, 'editor.html'), serializeLecture(lesson));
  const { root } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [join(folder, 'editor.html')] });
  await wait(() => ev("document.querySelectorAll('.slide-choice').length === 6"), 'Aula no editor');
  await ev("document.querySelector('#more-menu').click(); document.querySelector('#pdf-export').click(); document.querySelector('.s-ctx [role=menuitem]').click()");
  await wait(() => ev("!!document.querySelector('.paper-frame')?.contentDocument.querySelector('.lecture-curtain')"), 'Cortina no editor');
  await page.shot('pdf-apps-editor');
  await wait(() => ev("/Janela de impressão fechada/.test(document.querySelector('#status').textContent)"), 'Papel do editor', 120000);
  const drawn = await ev('window.paper');
  assert.equal(drawn.length, 5);
  assert.match(textOf(drawn[4]).replaceAll(' ', ''), /y=sin\(t\);/);
  assert.deepEqual(await ev("[document.querySelectorAll('.paper-frame').length, document.querySelector('#undo').disabled, document.querySelector('#status').textContent]"), [0, true, 'Janela de impressão fechada. A aula não mudou.']);
  console.log('OK: no editor, os cinco quadros com o que o professor preparou, sem mudar a aula.');
  assert.deepEqual(page.runtimeErrors.filter(error => !/favicon/.test(error)), []);
} finally {
  await page.close();
  await rm(folder, { recursive: true, force: true });
}
