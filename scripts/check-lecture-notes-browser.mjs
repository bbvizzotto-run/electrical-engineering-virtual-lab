// The reading text and the notes of the presenter written as they look, in Chrome: headings, marks, nested lists, links, equations,
// references, what is pasted, the undo and the redo, the keyboard, the file, the reading mode and the annotation screen of the teacher.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { launchPage } from './lib/browser-page.mjs';

const CTRL = 2, ALT = 1, SHIFT = 8;
const folder = await mkdtemp(join(tmpdir(), 'eevl-lecture-notes-'));
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const press = async (key, modifiers = 0, code = null) => {
    const letter = /^[a-z0-9]$/i.test(key);
    const text = key === 'Enter' ? '\r' : letter && !modifiers ? key : undefined;
    const base = { key, code: code ?? (/^\d$/.test(key) ? `Digit${key}` : letter ? `Key${key.toUpperCase()}` : key), modifiers,
      windowsVirtualKeyCode: { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 }[key] ?? key.toUpperCase().charCodeAt(0) };
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ? { text } : {}) });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await settle();
  };
  const type = async text => { for (const letter of text) await page.cdp('Input.insertText', { text: letter }); await settle(); };
  const center = selector => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}); const b = x.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  const mouse = async (selector, at = null) => {
    const point = at ?? await center(selector);
    for (const name of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type: name, ...point, button: 'left', clickCount: 1 });
    await settle();
  };
  const visible = selector => ev(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`);
  // What the text says, without the atoms of the editor.
  const html = () => ev(`(() => { const copy = document.querySelector('#notes-rich').cloneNode(true);
    for (const x of copy.querySelectorAll('[data-math]')) x.replaceChildren(document.createTextNode('∑'));
    for (const x of copy.querySelectorAll('*')) for (const a of [...x.attributes]) if (!['data-link', 'data-ref', 'data-math'].includes(a.name)) x.removeAttribute(a.name);
    return copy.innerHTML.replace(/ data-link="\\d+"/g, ' a').replace(/<br>(?=<\\/(?:p|li|h\\d)>)/g, ''); })()`);
  const focused = () => ev("document.activeElement.id || document.activeElement.className || document.activeElement.localName");
  // The file has the name of the lesson that was opened.
  let name = 'aula.html';
  const saved = async () => {
    const file = join(folder, name);
    await rm(file, { force: true });
    await press('s', CTRL);
    const source = await page.wait(() => readFile(file, 'utf8').then(text => text.includes('</html>') && text), 'Aula salva');
    // Saving takes the focus from what is being written.
    await ev("document.querySelector('#notes-rich').focus()");
    await settle();
    return source;
  };
  const block = (source, id) => new RegExp(`<(div|aside)[^>]* id="${id}"[\\s\\S]*?</\\1>`).exec(source)?.[0].replace(/\n\s*/g, '') ?? null;
  const setFile = async (path, input = '#lesson-file') => {
    const { root } = await page.cdp('DOM.getDocument');
    const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: input });
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [path] });
  };

  await page.size(1366, 768);
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await page.navigate('/experiments/lecture-l2/');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'Editor');
  await ev("(() => { window.confirm = () => true; const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#new-lesson').click(); document.querySelector('#add-slide').click(); })()");
  await settle();
  const undoable = () => ev("!document.querySelector('#undo').disabled");

  // The reading text, from an empty field: the tools come with the caret and nothing changes its size.
  await mouse('#tab-reading');
  assert.deepEqual([await visible('#notes-rich'), await visible('#notes-field'), await visible('#notes-tools')], [true, false, false]);
  assert.equal(await ev("getComputedStyle(document.querySelector('#notes-rich'), '::before').content.includes('modo leitura')"), true);
  const height = () => ev("document.querySelector('#notes-panel').offsetHeight");
  const before = await height();
  await mouse('#notes-rich');
  assert.deepEqual([await focused(), await visible('#notes-tools'), await height()], ['notes-rich', true, before]);
  await press('1', CTRL | ALT);
  await type('Lei de Ohm');
  assert.equal(await ev("document.querySelector('[data-style-choice]').value"), 'h3');
  await press('Enter');
  assert.equal(await ev("document.querySelector('[data-style-choice]').value"), 'p');
  await type('A corrente é ');
  await press('b', CTRL);
  await type('proporcional');
  await press('b', CTRL);
  await type(' à tensão.');
  await press('Enter');
  await ev("(() => { const x = document.querySelector('[data-style-choice]'); x.focus(); x.value = 'h4'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await focused(), 'notes-rich', 'O texto continua com o foco depois da lista de estilos');
  await type('Unidades');
  await press('Enter');
  await type('- volt');
  await press('Enter');
  await press('Tab');
  await type('milivolt');
  await press('Enter');
  await press('Tab', SHIFT);
  await type('ampere');
  await press('Enter');
  await press('Enter');
  await press('3', CTRL | ALT);
  await type('Detalhe');
  const text = '<h3>Lei de Ohm</h3><p>A corrente é <strong>proporcional</strong> à tensão.</p><h4>Unidades</h4><ul><li>volt<ul><li>milivolt</li></ul></li><li>ampere</li></ul><h5>Detalhe</h5>';
  assert.equal(await html(), text);
  assert.equal(await ev("document.querySelector('#blocks').textContent.includes('proporcional')"), false, 'O texto de leitura não fica no slide');
  await page.shot('notas-leitura');
  console.log('OK: títulos 1, 2 e 3, negrito e listas em níveis, pelo teclado e pela barra, sem marcações.');

  // Links: over a word, changed, taken away, and an address that is not one.
  await press('Enter');
  await type('Veja o material');
  await press('k', CTRL);
  assert.equal(await visible('.link-edit'), true);
  await type('algo errado');
  await press('Enter');
  assert.match(await ev("document.querySelector('.link-edit .math-problem').textContent"), /https:\/\/exemplo/);
  await press('a', CTRL);
  await ev("document.querySelector('.link-edit input').select()");
  await type('exemplo.org/aula');
  await page.shot('notas-link');
  await press('Enter');
  assert.deepEqual([await visible('.link-edit'), await focused()], [false, 'notes-rich']);
  await type(' hoje');
  assert.match(await html(), /<p>Veja o <span a>material<\/span> hoje<\/p>$/);
  let source = await saved();
  assert.match(block(source, 'leitura-1'), /<a href="https:\/\/exemplo\.org\/aula">material<\/a> hoje<\/p>/);

  // Equations with the same field of the slide, in the line and centered with a number, and a reference to it.
  await press('Enter');
  await type('Vale ');
  await mouse('#notes-tools [data-math-insert]');
  await type('v = R\\,i');
  assert.deepEqual(await ev("(() => { const b = document.querySelector('.math-edit.is-loose:not([hidden])').getBoundingClientRect(); return [b.top >= 0, b.bottom <= innerHeight, b.left >= 0, b.right <= innerWidth]; })()"), [true, true, true, true]);
  await page.shot('notas-equacao');
  await press('Enter');
  await type(' sempre.');
  await press('Enter');
  await press('=', ALT, 'Equal');
  await type('p = v\\,i');
  await mouse('.math-edit.is-loose:not([hidden]) [data-math-mode="display"]');
  await mouse('.math-edit.is-loose:not([hidden]) .math-number');
  await press('Escape');
  assert.equal(await focused(), 'notes-rich');
  await page.wait(() => ev("document.querySelectorAll('#notes-rich [data-math] svg').length === 2"), 'Equações desenhadas');
  assert.equal(await ev("document.querySelector('#notes-rich [data-math=display]').dataset.number"), '(1)');
  source = await saved();
  assert.match(block(source, 'leitura-1'), /<p>Vale <code data-math="inline">v = R\\,i<\/code> sempre\.<\/p><p><code data-math="display" data-number="\(1\)" id="eq-1">p = v\\,i<\/code><\/p>/);
  await mouse('#tab-notes');
  await mouse('#notes-rich');
  await type('Lembrar da ');
  await mouse('#notes-tools [data-reference-insert]');
  await page.wait(() => ev("document.querySelector('#reference-dialog').open"), 'Janela de referências');
  await ev("[...document.querySelectorAll('#reference-dialog button')].find(x => x.textContent.includes('(1)')).click()");
  await page.wait(async () => await focused() === 'notes-rich', 'Volta ao texto');
  await type(' e do $\\tau$');
  await page.wait(() => ev("document.querySelectorAll('#notes-rich code[data-math]').length === 1"), 'Equação digitada');
  assert.equal(await ev("document.querySelector('#notes-rich').textContent.startsWith('Lembrar da (1) e do')"), true);
  // A centered equation of the notes has no public number.
  source = await saved();
  assert.equal(block(source, 'nota-1'), '<aside data-role="speaker-note" id="nota-1" hidden><p>Lembrar da <a data-ref="eq-1" href="#eq-1">(1)</a> e do <code data-math="inline">\\tau</code></p></aside>');
  console.log('OK: links, equações na linha e centralizadas, numeração e referência entre os dois textos.');

  // What is pasted keeps headings, marks, lists and links, and nothing else.
  const paste = (type, value) => ev(`(() => { const data = new DataTransfer(); data.setData('text/plain', 'simples'); data.setData(${JSON.stringify(type)}, ${JSON.stringify(value)});
    document.querySelector('#notes-rich').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  const clean = async () => { await press('a', CTRL); await press('Backspace'); await press('Backspace'); };
  await press('Enter');
  const kept = await html();
  await ev("window.blocked = []; document.addEventListener('securitypolicyviolation', event => blocked.push(event.violatedDirective)); performance.clearResourceTimings()");
  await paste('text/html', `<meta charset=utf-8><style>p{color:red}</style><script>window.bad = 1</script><h1 style="color:red"><b>Plano</b></h1>
    <p class="x" style="font-size:30px">Um <span style="font-weight:700">forte</span>, <i>leve</i> e <a href="https://exemplo.org/x" onclick="bad()">link</a>
    <a href="javascript:bad()">perigoso</a> <img src=/pasted.png onerror="window.bad = 1"><img x" src='/pasted.png' onerror=bad()></p>
    <iframe src="/pasted.html" onload="bad()"></iframe><svg onload="bad()"><image href="/pasted.png"/></svg><video src="/pasted.mp4" autoplay></video><link rel=stylesheet href="/pasted.css"><style>@import "/pasted.css";</style>
    <ul><li><p>a</p><ul><li>b</li></ul></li><li>c</li></ul><h2>Fim</h2>`);
  await settle();
  assert.equal(await html(), `${kept.replace(/<p><\/p>$/, '')}<h3>Plano</h3><p>Um <strong>forte</strong>, <em>leve</em> e <span a>link</span> perigoso</p><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><h4>Fim</h4>`);
  await page.sleep(300);
  // Not only blocked: the policy of the page finds nothing to block, and nothing is asked to the server.
  assert.deepEqual(await ev("[window.bad ?? null, blocked, performance.getEntriesByType('resource').map(x => x.name).filter(x => x.includes('pasted'))]"), [null, [], []]);
  await press('z', CTRL);
  assert.equal(await html(), kept, 'Colar é um passo de desfazer');
  await clean();
  assert.equal(await html(), '<p></p>');
  // Word and Google Docs.
  await paste('text/html', `<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>Um<o:p></o:p></p>
    <p class=MsoListParagraph style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>1.<span>&nbsp; </span></span>Dois</p><p class=MsoNormal>Texto</p>`);
  assert.equal(await html(), '<ul><li>Um<ol><li>Dois</li></ol></li></ul><p>Texto</p>');
  await clean();
  await paste('text/html', '<b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:400;font-style:italic;">leve</span><span style="font-weight:700;text-decoration:underline"> e forte</span></p></b><br class="Apple-interchange-newline">');
  assert.equal(await html(), '<p><em>leve</em><strong><u> e forte</u></strong></p>');
  await clean();
  await paste('text/html', '<p>em <b>uma</b> linha</p>');
  await paste('text/plain', ' e simples');
  assert.equal(await html(), '<p>em <strong>uma</strong> linha e simples</p>');
  await clean();
  await paste('text/html', '<p>Vale <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">x2</span></span> aqui</p>');
  assert.equal(await html(), '<p>Vale <code data-math="inline">∑</code> aqui</p>');
  assert.deepEqual(await ev('blocked'), []);
  console.log('OK: colar mantém títulos, marcas, listas e links, sem estilos, imagens nem scripts; Word e Google Docs (amostras).');

  // The history is the one of the lesson: each visit to the field is one step, and the keys go on from there.
  await ev("document.querySelector('#new-lesson').click()");
  await settle();
  assert.equal(await undoable(), false);
  await ev("(() => { const x = document.querySelector('#slide-title'); x.focus(); x.value = 'Título'; x.dispatchEvent(new Event('input', { bubbles: true })); x.blur(); })()");
  await mouse('#notes-rich');
  await type('um');
  await press('Enter');
  await type('dois');
  await mouse('#slide-title');
  await mouse('#undo');
  assert.deepEqual([await html(), await ev("document.querySelector('#slide-title').value")], ['<p></p>', 'Título']);
  await mouse('#redo');
  assert.equal(await html(), '<p>um</p><p>dois</p>');
  await mouse('#notes-rich');
  await press('End', CTRL);
  await type(' três');
  await press('z', CTRL);
  assert.equal(await html(), '<p>um</p><p>dois</p>');
  await press('z', CTRL);
  assert.deepEqual([await html(), await focused()], ['<p></p>', 'notes-rich']);
  await press('z', CTRL);
  assert.equal(await ev("document.querySelector('#slide-title').value"), '');
  await press('y', CTRL);
  await press('y', CTRL);
  assert.deepEqual([await html(), await ev("document.querySelector('#slide-title').value")], ['<p>um</p><p>dois</p>', 'Título']);
  // Only spaces are no text, and undoing them undoes nothing else.
  await mouse('#tab-reading');
  await mouse('#notes-rich');
  await type('  ');
  await press('z', CTRL);
  assert.equal(await ev("document.querySelector('#slide-title').value"), 'Título');
  await press('Escape');
  assert.deepEqual([await focused(), await visible('#notes-tools')], ['tab-reading', false], 'Esc sai do texto');
  // Symbols go where the caret is, also in the LaTeX.
  await mouse('#notes-rich');
  await mouse('#notes-tools [data-symbols]');
  await mouse('[data-symbol="Ω"]');
  await press('Escape');
  assert.equal((await html()).trim(), '<p>Ω</p>');
  // Each slide has its own text, and the marks are still there for who wants them.
  await ev("document.querySelector('#add-slide').click()");
  await settle();
  assert.equal(await html(), '<p></p>');
  await mouse('#slide-list li:first-child button');
  await mouse('#tab-notes');
  await mouse('#notes-markup');
  assert.deepEqual([await visible('#notes-rich'), await visible('#notes-field'), await ev("document.querySelector('#notes-field').value"), await focused()], [false, true, 'um\ndois', 'notes-field']);
  await ev("(() => { const x = document.querySelector('#notes-field'); x.value = '## A\\n#### B\\n##### C\\n1. **d**'; x.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await mouse('#notes-markup');
  assert.equal(await html(), '<h3>A</h3><h4>B</h4><h5>C</h5><ol><li><strong>d</strong></li></ol>');
  console.log('OK: desfazer e refazer na história da aula, Esc, símbolos, texto por slide e marcações como opção.');

  // An existing file: what the editor writes is what was there, and what it cannot show stays whole.
  const reference = `<main data-eevl-lecture-version="1" lang="pt-BR"><h1>Aula de referência</h1>
    <section id="um"><h2>Um</h2><div data-role="text" id="t1"><p>No slide</p></div>
      <div data-role="text" id="leitura-1" data-show="reading"><h3>Primeiro</h3><p>Com <strong>negrito</strong>, <em>itálico</em>, <u>sublinhado</u> e <a href="https://exemplo.org/">link</a>.</p><h4>Segundo</h4><ul><li>a<ol><li>b</li></ol></li><li>c</li></ul><h5>Terceiro</h5><p>Em <code data-math="inline">x^2</code> e em <a data-ref="eq-a"></a>:</p><p><code data-math="display" id="eq-a" data-number="">y = \\frac{1}{2}</code></p></div>
      <aside data-role="speaker-note" id="nota-1" hidden><h3>Roteiro</h3><p>Citar <a data-ref="eq-a"></a> e <strong>parar</strong>.</p><ul><li>pergunta<ul><li>resposta <code data-math="inline">\\tau</code></li></ul></li></ul><p><code data-math="display">s = v\\,t</code></p></aside></section>
    <section id="dois"><h2>Dois</h2><p-x></p-x></section></main>`.replace('<p-x></p-x>', '<aside data-role="speaker-note" id="nota-2" hidden><ul><li><p>C</p><p>D</p></li></ul></aside>');
  const lesson = join(await mkdtemp(join(folder, 'aberta-')), 'referencia.html');
  name = 'referencia.html';
  await writeFile(lesson, reference);
  const open = async () => {
    await setFile(lesson);
    await page.wait(() => ev("/Roteiro|Primeiro/.test(document.querySelector('#notes-rich').textContent) && document.querySelector('#undo').disabled"), 'Aula de referência');
  };
  await open();
  await page.wait(() => ev("document.querySelectorAll('#notes-rich [data-math] svg').length === 2"), 'Equações das notas');
  assert.equal(await ev("document.querySelector('#notes-rich').textContent.startsWith('RoteiroCitar (1) e parar.')"), true);
  await page.shot('notas-roteiro');
  const first = await saved();
  const numbered = block(first, 'leitura-1');
  for (const part of ['<h3>Primeiro</h3>', '<h4>Segundo</h4><ul><li>a<ol><li>b</li></ol></li><li>c</li></ul><h5>Terceiro</h5>', '<u>sublinhado</u> e <a href="https://exemplo.org/">link</a>', 'y = \\frac{1}{2}</code>']) assert.ok(numbered.includes(part), part);
  // A letter in each text and its undo by hand: the same file again.
  for (const tab of ['#tab-notes', '#tab-reading']) {
    await mouse(tab);
    await mouse('#notes-rich');
    await press('End', CTRL);
    await type('x');
    await press('Backspace');
  }
  const content = source => source.slice(source.indexOf('<main'), source.indexOf('</main>'));
  assert.equal(content(await saved()), content(first), 'Ida e volta sem perda');
  await writeFile(lesson, first);
  await open();
  assert.equal(content(await saved()), content(first), 'Reabrir e salvar sem perda');
  // The structure of the second slide has no lines: it is read here, and changed only after a decision.
  await mouse('#slide-list li:nth-child(2) button');
  await mouse('#tab-notes');
  assert.deepEqual([await visible('#notes-rich'), await ev("document.querySelector('#notes-field').readOnly"), await ev("document.querySelector('#notes-field').value"), await visible('#notes-convert')], [false, true, 'C\nD', true]);
  assert.match(content(await saved()), /<li>\s*<p>C<\/p>\s*<p>D<\/p>\s*<\/li>/);
  await mouse('#notes-convert');
  assert.deepEqual([await visible('#notes-rich'), await html(), await focused()], [true, '<p>C</p><p>D</p>', 'notes-rich']);
  await mouse('#undo');
  assert.equal(await visible('#notes-convert'), true);
  await mouse('#slide-list li:first-child button');
  console.log('OK: a aula de referência volta igual, e uma estrutura que o editor não tem fica inteira até a decisão.');

  // The student reads the reading text with its headings and never the notes, on the slides or in the reading mode.
  const shown = expression => ev(`(() => { const page = document.querySelector('#presentation iframe').contentDocument; const seen = x => [...page.querySelectorAll(x)].filter(y => y.getClientRects().length); return ${expression}; })()`);
  await mouse('#read');
  await page.wait(() => ev("document.querySelector('#presentation').open && !!document.querySelector('#presentation iframe')?.contentDocument.querySelector('.lecture-bar')"), 'Modo leitura');
  await settle();
  assert.deepEqual(await shown("[seen('h3').map(x => x.textContent), seen('h4').map(x => x.textContent), seen('h5').map(x => x.textContent), page.body.innerText.includes('Roteiro'), seen('aside').length]"),
    [['Primeiro'], ['Segundo'], ['Terceiro'], false, 0]);
  const sizes = await shown("['h3', 'h4', 'h5', '#leitura-1 p, [id=leitura-1] p'].map(x => parseFloat(page.defaultView.getComputedStyle(seen(x)[0]).fontSize))");
  assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2] && sizes[2] >= sizes[3], sizes.join());
  await page.shot('notas-modo-leitura');
  // Headings of a text make no slide and no section.
  assert.equal(await shown("page.querySelector('.lecture-position').textContent"), '1 / 2');
  await press('Escape');
  await page.wait(() => ev("!document.querySelector('#presentation').open"), 'Volta ao editor');

  // The annotation screen of the teacher has the notes with their format, and the projection has none of them.
  await ev("document.getElementById('presenter-btn').click(); true");
  const teacher = expression => ev(`((w) => ((document) => (${expression}))(w.document))(document.querySelector('#presenter-preview iframe').contentWindow)`);
  await page.wait(() => ev("document.getElementById('presenter-preview')?.open"), 'Tela do apresentador');
  const projection = await page.wait(async () => (await page.cdp('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.url.includes('/experiments/lecture-l2/presenter.html') && !t.url.includes('preview')), 'Projeção');
  await page.wait(() => teacher("w.__presenter?.snapshot().status === 'connected'"), 'Tela conectada');
  await page.wait(() => teacher("document.querySelectorAll('#lecture-notes img').length === 2"), 'Notas com equações');
  assert.equal(await teacher("(() => { const x = document.querySelector('#lecture-notes').cloneNode(true); for (const i of x.querySelectorAll('.lecture-note-math')) i.replaceWith(i.firstChild.alt); return x.innerHTML; })()"),
    '<h3>Roteiro</h3><p>Citar <span>(1)</span> e <strong>parar</strong>.</p><ul><li>pergunta<ul><li>resposta \\tau</li></ul></li></ul><p>s = v\\,t</p>');
  assert.equal(await teacher("[...document.querySelectorAll('#lecture-notes img')].every(x => x.complete && x.naturalWidth > 0 && x.getBoundingClientRect().height > 5)"), true, 'Equações desenhadas');
  await page.shot('notas-apresentador');
  const { sessionId } = await page.cdp('Target.attachToTarget', { targetId: projection.targetId, flatten: true });
  const mirrored = expression => ev(`((document) => (${expression}))(document.getElementById('mirror-frame').contentDocument)`, { sessionId });
  await page.wait(() => mirrored("document.querySelector('main section:not([hidden])')?.textContent.includes('No slide')"), 'Slide na projeção');
  // The copy of the page has what is hidden in it, and hides it too.
  assert.deepEqual(await mirrored("[...document.querySelectorAll('*')].filter(x => !x.children.length && /Roteiro|Primeiro/.test(x.textContent)).filter(x => x.checkVisibility()).length"), 0);
  assert.deepEqual(await ev("[document.body.innerText.includes('Roteiro'), document.querySelector('#lecture-side').getClientRects().length]", { sessionId }), [false, 0]);
  await page.cdp('Target.closeTarget', { targetId: projection.targetId });
  await ev("document.getElementById('presenter-preview').close(); true");
  console.log('OK: notas formatadas na tela do apresentador, e nada delas na projeção.');

  // Phone: the tools are one row that rolls, inside of the window.
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.size(390, 844, true);
  await settle();
  await ev("document.querySelector('#notes-rich').focus()");
  await settle();
  const bar = await ev("(() => { const b = document.querySelector('#notes-tools').getBoundingClientRect(); return [b.left >= 0 && b.right <= innerWidth && b.top >= 0, b.height, document.documentElement.scrollWidth <= innerWidth]; })()");
  assert.ok(bar[0] && bar[1] <= 60 && bar[2], JSON.stringify(bar));
  await page.shot('notas-celular');
  // Names in the other languages.
  await page.size(1366, 768);
  for (const [code, wanted] of [['en', ['Speaker notes', 'Heading 1']], ['es', ['Notas del orador', 'Título 1']]]) {
    await ev(`(() => { const x = document.querySelector('#language'); x.value = '${code}'; x.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#notes-rich').focus(); })()`);
    await settle();
    assert.deepEqual(await ev("[document.querySelector('#notes-rich').getAttribute('aria-label'), document.querySelector('[data-style-choice] option[value=h3]').textContent]"), wanted);
    assert.equal(await ev("[...document.querySelectorAll('#notes-tools :is(button, select)')].every(x => x.getAttribute('aria-label'))"), true);
  }
  assert.deepEqual(page.runtimeErrors.filter(message => !message.includes('favicon.ico')), []);
  console.log('OK: modo leitura com os títulos e sem as notas, celular e três idiomas.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
