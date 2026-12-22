import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-ai-'));
const guide = (await readFile(new URL('docs/EEVL-LECTURE-AI.md', repository), 'utf8')).replace(/\r\n?/g, '\n');
const example = guide.slice(guide.indexOf('<!doctype html>'), guide.indexOf('</html>') + 8);
const wrap = slides => `<!doctype html><html lang="pt-BR"><head><title>T</title></head><body><main data-eevl-lecture-version="1" lang="pt-BR"><h1>T</h1>${slides}</main></body></html>`;
const at = (x, y, width, height) => `data-layout-x="${x}" data-layout-y="${y}" data-layout-width="${width}" data-layout-height="${height}" data-layout-layer="0"`;
const page = await launchPage({ shots: process.env.SHOTS });
try {
  const { ev } = page;
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await page.size(1366, 768);
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("!!document.querySelector('#check-lesson .tool-icon')"), 'Editor');
  await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); window.confirm = () => true; })()");
  let serial = 0;
  const open = async source => {
    const file = join(folder, `aula-${++serial}.html`);
    await writeFile(file, source);
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
    await page.wait(() => ev(`document.querySelector('#file-name').textContent === 'aula-${serial}.html' || document.querySelector('#status').dataset.error === 'true'`), 'Aula');
    assert.notEqual(await ev("document.querySelector('#status').dataset.error"), 'true', await ev("document.querySelector('#status').textContent"));
  };
  const check = async () => {
    await click('#check-lesson');
    await page.wait(() => ev("document.querySelector('#check-dialog').open"), 'Conferência');
    return ev("[...document.querySelectorAll('.check-issue')].map(x => x.textContent)");
  };
  const codes = () => ev("[...document.querySelectorAll('.check-issue')].map(x => x.dataset.code)");

  for (const source of [example, await readFile(new URL('experiments/lecture-ai/criptografia.html', repository), 'utf8')]) {
    await open(source);
    assert.deepEqual(await check(), []);
    await click('#check-close');
  }
  console.log('OK: os dois exemplos do guia abrem no editor, cabem nos slides e passam na conferência.');

  // The room given in the guide, with ordinary text and a word that may break the line badly.
  const words = 'a chave pública pode circular pela rede mas precisamos ter certeza de que ela pertence realmente ao destinatário da mensagem '.repeat(12);
  const lines = (count, letters) => words.slice(0, count * letters).trim();
  const fits = [[874, 80], [420, 36]].flatMap(([width, letters]) => [2, 4, 6].map(count => `<section id="s${width}-${count}"><h2>T</h2><p id="p${width}-${count}" ${at(0, 0, width, 30 * count + 12)}>${lines(count, letters)}</p></section>`));
  const boxes = [1, 2, 3].map(count => `<section id="b${count}"><h2>T</h2><div id="c${count}" data-shape="box" ${at(0, 0, 220, 30 * count + 12)}>${lines(count, 17)}</div></section>`);
  const flow = `<section id="f"><h2>T</h2><p id="f1">${lines(5, 80)}</p><p id="f2">${lines(5, 80)}</p></section><section id="t"><h2>${'Como descobrir se a mensagem foi modificada na rede'.slice(0, 45)}</h2><p id="t1">${lines(10, 80)}</p></section>`;
  await open(wrap([...fits, ...boxes, flow].join('')));
  assert.deepEqual(await check(), []);
  await click('#check-close');
  console.log('OK: as medidas do guia cabem: letras por linha, altura por linha, 10 linhas por slide e título em uma linha.');

  await open(wrap(`<section id="a"><h2>Alto</h2><p id="a1">${words.repeat(2)}</p></section>
    <section id="b"><h2>Texto</h2><p id="b1" ${at(0, 0, 200, 40)}>${lines(3, 80)}</p><div id="b2" data-shape="box" ${at(300, 0, 120, 40)}>${lines(1, 80)}</div></section>
    <section id="c"><h2>Fora</h2><div id="c1" data-shape="box" ${at(800, 380, 220, 96)}>x</div></section>
    <section id="d"><h2>Vazio</h2></section>
    <section id="e"><h2>Imagem e aplicativo</h2><img id="e1" alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
    <div id="e2" data-app="buck-steady"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html">x</a></div></section>`));
  await page.wait(() => ev("/Conferir aula/.test(document.querySelector('#status').textContent)"), 'Aviso ao abrir');
  const issues = await check();
  assert.deepEqual(await codes(), ['tall', 'text-height', 'text-height', 'outside', 'empty', 'tall', 'alt', 'app'], issues.join('\n'));
  assert.match(issues[1], /^Slide 2 \(b1\): o texto não cabe na altura do objeto: \d+ \/ 40$/);
  await page.shot('conferir-aula');
  await click('[data-code="outside"]');
  assert.deepEqual(await ev("[document.querySelector('#check-dialog').open, document.querySelector('#current-title').textContent, document.querySelector('[data-selected]')?.dataset.object]"), [false, 'Fora', 'c1']);
  assert.equal(await ev("document.querySelector('.measure-room')"), null);
  // The room is the same of the presentation: templates, equations, an image, a crop, and positioned text among the others.
  const picture = await ev("(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 700; const x = c.getContext('2d'); x.fillStyle = '#' + Math.floor(Math.random() * 899999 + 100000); x.fillRect(0, 0, 400, 700); return c.toDataURL(); })()");
  const paint = `<section id="i1"><h2>Imagem</h2><img id="i1-a" alt="x" src="${picture}"><p id="i1-b">${lines(8, 80)}</p></section>
    <section id="i2"><h2>Recorte</h2><img id="i2-a" alt="x" data-crop="0 0 100 20" src="${picture}"><p id="i2-b">${lines(12, 80)}</p></section>
    <section id="i3"><h2>Equações</h2>${[1, 2, 3, 4, 5, 6, 7].map(n => `<p id="i3-${n}"><code data-math="display">\\frac{\\sum_i x_i}{\\int_0^1 f(x)dx}</code></p>`).join('')}</section>
    <section id="i4"><h2>Mistura</h2><p id="i4-a">${lines(9, 80)}</p><p id="i4-b" ${at(0, 200, 300, 150)}>${lines(4, 80)}</p><ul id="i4-c"><li>a</li><li>b</li></ul></section>
    <section id="i5"><h2>Só leitura</h2><p id="i5-a" data-show="reading">x</p></section><section id="i6"><h2>Arquivo</h2><img id="i6-a" alt="x" src="fig/a.png"></section>`;
  const { lectureTemplateSlide, LECTURE_TEMPLATES } = await import('../assets/js/lecture/templates.js');
  const { serializeLecture } = await import('../assets/js/lecture/document.js');
  const ready = { version: 1, lang: 'pt-BR', title: 'T', slides: [] };
  for (const name of LECTURE_TEMPLATES) ready.slides.push(lectureTemplateSlide(name, ready));
  await open(wrap(/<main[^>]*>\s*<h1>[^<]*<\/h1>([\s\S]*)<\/main>/.exec(serializeLecture(ready))[1] + paint));
  const measured = Object.fromEntries((await check()).map(text => /^Slide (\d+): o conteúdo passa da altura do slide: (\d+)/.exec(text)).filter(Boolean).map(([, slide, height]) => [slide, Number(height)]));
  assert.deepEqual((await codes()).filter(code => code !== 'tall'), ['text-height', 'empty', 'linked']);
  await click('#check-close');
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('.lecture-bar')"), 'Apresentação');
  const real = {};
  for (let index = 0; index < ready.slides.length + 6; index++) {
    await ev(`(() => { const page = document.querySelector('#presentation iframe').contentDocument, s = page.querySelector('.lecture-bar select'); s.value = '${index}'; s.dispatchEvent(new page.defaultView.Event('change')); })()`);
    await page.sleep(120);
    const height = await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('main > section:not([hidden]) .sheet').offsetHeight");
    if (height > 550) real[index + 1] = height;
  }
  assert.ok(Object.keys(real).length >= 4, JSON.stringify(real));
  assert.deepEqual(measured, real);
  await ev("document.querySelector('#presentation iframe').contentDocument.querySelector('[data-back]').click()");
  console.log('OK: a conferência mede o mesmo que a apresentação, com imagem, recorte, equações, posições e todos os modelos.');

  // Both texts go to the clipboard.
  await ev("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copied = text; } } })");
  await check();
  await click('#check-copy');
  await page.wait(() => ev("window.copied?.startsWith('T\\n- Slide ')"), 'Lista copiada');
  await click('#ai-guide');
  await page.wait(() => ev("window.copied.startsWith('# Guia para IA')"), 'Guia copiado');
  assert.equal((await ev('window.copied')).replace(/\r\n?/g, '\n'), guide);
  // Without the clipboard, the guide is downloaded.
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await ev("navigator.clipboard.writeText = () => Promise.reject(new Error('x'))");
  await click('#ai-guide');
  assert.equal((await page.wait(() => readFile(join(folder, 'guia-ia-eevl-lecture.md'), 'utf8'), 'Guia baixado')).replace(/\r\n?/g, '\n'), guide);
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico|\/fig\/a\.png/.test(message)), []);
  console.log('OK: conferência aponta cada problema e leva até ele; lista e guia copiados.');
} finally {
  await page.close();
  await rm(folder, { recursive: true, force: true });
}
