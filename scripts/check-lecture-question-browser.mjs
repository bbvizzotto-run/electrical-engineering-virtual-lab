// The questions of docs/EEVL-LECTURE-QUESTIONS.md: read from the file, answered in the saved lesson, and shown in the editor.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const examples = [...readFileSync(new URL('../docs/EEVL-LECTURE-QUESTIONS.md', import.meta.url), 'utf8').matchAll(/```html\n(<div data-role="question"[^]*?)```/g)].map(([, html]) => html);
const local = examples.filter(html => !/data-question="(?:calculated|algorithm)"/.test(html));
const ID = 'ab'.repeat(16);
const TYPES = ['numeric', 'choice', 'truefalse', 'short', 'matching', 'essay', 'cloze'];
const lesson = (objects, { lang = 'pt-BR', id = ID, theme = '' } = {}) => `<!doctype html>\n<html lang="${lang}">\n<head>\n<meta charset="utf-8">\n<title>Questões</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1"${id ? ` data-lesson-id="${id}"` : ''} lang="${lang}"${theme}>\n  <h1>Questões</h1>\n${objects.map((html, index) => `<section id="slide-${index + 1}">\n<h2>Exercício ${index + 1}</h2>\n${html}\n</section>`).join('\n')}\n</main>\n</body>\n</html>\n`;

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-questions-'));
/** The file as the editor saves it. */
const save = async (name, source) => {
  const file = join(folder, name);
  writeFileSync(file, await ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }, { createLectureMath }] = await Promise.all(['html', 'page', 'math'].map(name => import('/assets/js/lecture/' + name + '.js')));
    const model = parseLectureHtml(${JSON.stringify(source)});
    return buildLecturePage(model, { equations: await createLectureMath(document).all(model) });
  })()`));
  return pathToFileURL(file).href;
};
const open = async address => {
  await cdp('Page.navigate', { url: 'about:blank' });
  await wait(() => ev("location.href === 'about:blank'"), 'Página vazia');
  await cdp('Page.navigate', { url: address });
  await wait(() => ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula salva');
};
const support = async () => {
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main[data-eevl-lecture-version]')"), 'Página de apoio');
};
const Q = type => `document.querySelector('main [data-question="${type}"]')`;
const go = type => ev(`location.hash = 'slide-${TYPES.indexOf(type) + 1}'`).then(() => wait(() => ev(`${Q(type)}.getClientRects().length > 0`), type));
const press = (type, name) => ev(`(() => { const made = [...${Q(type)}.querySelectorAll('.question-tools > button')].find(button => !button.hidden && button.textContent === ${JSON.stringify(name)}); made.focus(); made.click(); })()`);
const write = (type, text, selector = 'input[type="text"]') => ev(`(() => { const field = ${Q(type)}.querySelector(${JSON.stringify(selector)}); field.value = ${JSON.stringify(text)}; field.dispatchEvent(new Event(field.localName === 'select' ? 'change' : 'input', { bubbles: true })); })()`);
const seen = type => ev(`(() => { const q = ${Q(type)}; return { message: q.querySelector('.question-message').textContent, text: q.innerText, buttons: [...q.querySelectorAll('.question-tools > button')].filter(b => !b.hidden).map(b => b.textContent), locked: [...q.querySelectorAll('input, select')].every(x => x.disabled), marks: [...q.querySelectorAll('.question-mark:not([hidden])')].map(x => x.textContent).join('') }; })()`);
const key = async (name, code = name) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: name, code, ...(name === 'Enter' ? { text: '\r', windowsVirtualKeyCode: 13 } : name === 'ArrowRight' ? { windowsVirtualKeyCode: 39 } : {}) }); };

try {
  await page.size(1280, 720);
  await support();
  const result = await ev(`(async () => {
    const { parseLectureHtml: read } = await import('/assets/js/lecture/html.js');
    const { serializeLecture } = await import('/assets/js/lecture/document.js');
    const { lectureAnswers } = await import('/assets/js/lecture/question-answers.js');
    const code = html => { try { read(html); return 'aceito'; } catch (error) { return error.code; } };
    const saved = serializeLecture(read(${JSON.stringify(lesson(local))}));
    const questions = html => read(html).slides.flatMap(({ objects }) => objects).map(({ content }) => lectureAnswers.read(content));
    return {
      types: questions(saved).map(({ type }) => type),
      // The order of the attributes is the one of the file.
      same: serializeLecture(read(saved)) === saved && JSON.stringify(questions(saved)) === JSON.stringify(questions(${JSON.stringify(lesson(local))})),
      open: serializeLecture(read(saved.replaceAll(' hidden>', '>'))) === saved,
      comments: serializeLecture(read(saved.replaceAll('<li', '<!-- gabarito --><li'))) === saved,
      id: saved.includes('data-lesson-id="${ID}"') && read(saved).lessonId === '${ID}',
      wrong: [saved.replace('data-part="options"', 'data-part="options" hidden'), saved.replace('<p>Passa-altas</p>', 'Passa-altas'), saved.replace(/<div data-part="statement">/, '$& solto '), saved.replace('${ID}', 'curto')].map(code),
      scripted: code(${JSON.stringify(lesson(examples.filter(html => !local.includes(html))))}),
    };
  })()`);
  assert.deepEqual(result.types, TYPES);
  for (const name of ['same', 'open', 'comments', 'id']) assert.equal(result[name], true, name);
  assert.deepEqual(result.wrong, ['invalid-question', 'invalid-question', 'invalid-question', 'invalid-id']);
  // The ones with a script are checked in check-lecture-calculated-browser.mjs and check-lecture-algorithm-browser.mjs.
  assert.equal(result.scripted, 'aceito');
  console.log('OK: exemplos do documento lidos e gravados sem mudança.');

  const secrets = ['Isso acontece com a saída no resistor', '10000', 'rad/s', 'campo magnético', 'Depois da amostragem', 'a corrente do capacitor é zero', 'depende só do produto'];
  const address = await save('aula.html', lesson(local));
  const reading = await save('ingles.html', lesson(local, { lang: 'en', id: null, theme: ' data-theme-base="eevl-dark"' }));
  const spanish = await save('espanhol.html', lesson(local.slice(0, 1), { lang: 'es' }));

  // Without scripts, the statement and the options are read, and nothing of the key.
  await cdp('Emulation.setScriptExecutionDisabled', { value: true });
  await cdp('Page.navigate', { url: address });
  await sleep(800);
  await cdp('Emulation.setScriptExecutionDisabled', { value: false });
  const still = await ev("({ text: document.querySelector('main').innerText, gap: document.querySelector('[data-gap]').getBoundingClientRect().width })");
  assert.match(still.text, /Passa-altas/);
  assert.ok(still.gap > 20);
  for (const secret of [...secrets, 'farad']) assert.ok(!still.text.includes(secret), secret);

  await open(address);
  for (const type of TYPES) {
    await go(type);
    const { text, message } = await seen(type);
    assert.equal(message, '');
    for (const secret of secrets) assert.ok(!text.includes(secret), `${type}: ${secret}`);
    await page.shot(`antes-${type}`);
  }
  assert.equal(await ev("document.querySelector('.lecture-bar [data-restart]').hidden"), true);
  console.log('OK: sem JavaScript e antes de responder, o gabarito fica oculto.');

  await go('numeric');
  await press('numeric', 'Conferir');
  assert.equal((await seen('numeric')).message, 'Responda antes de conferir.');
  await write('numeric', '1.600,5');
  await press('numeric', 'Conferir');
  assert.match((await seen('numeric')).message, /dois separadores/);
  await write('numeric', '10.000');
  assert.match((await seen('numeric')).text, /Lido como 10\b/);
  await write('numeric', '10000');
  await ev(`${Q('numeric')}.querySelector('input').focus()`);
  await key('ArrowRight');
  assert.equal(await ev("document.querySelector('.lecture-position').textContent"), '1 / 7');
  await key('Enter');
  let now = await seen('numeric');
  assert.equal(now.message, 'Errado. Tentativas restantes: 2.');
  assert.match(now.text, /rad\/s/);
  assert.match(now.text, /depende só do produto/);
  assert.equal(now.marks, '✗');
  await page.shot('numerica-errada');
  await write('numeric', '1,59');
  await write('numeric', '1', 'select');
  assert.equal((await seen('numeric')).message, 'Tentativas restantes: 2.');
  await press('numeric', 'Conferir');
  now = await seen('numeric');
  assert.equal(now.message, 'Certo.');
  assert.deepEqual([now.buttons, now.locked, now.marks], [['Recomeçar'], true, '✓']);
  assert.match(now.text, /Solução/);
  assert.equal(await ev("document.activeElement.className"), 'question-message');
  await page.shot('numerica-certa');

  await go('choice');
  await ev(`[...${Q('choice')}.querySelectorAll('label')].find(x => x.textContent.includes('Passa-altas')).click()`);
  await press('choice', 'Conferir');
  now = await seen('choice');
  assert.deepEqual([now.message, now.marks], ['Errado.', '✗']);
  assert.match(now.text, /saída no resistor/);
  const order = await ev(`[...${Q('choice')}.querySelectorAll('.question-body')].map(x => x.textContent).join()`);
  await press('choice', 'Ver solução');
  now = await seen('choice');
  assert.match(now.text, new RegExp(`Resposta certa: ${'ABC'[order.split(',').indexOf('Passa-baixas')]}`));
  assert.equal(now.locked, true);
  await page.shot('escolha-solucao');

  await go('truefalse');
  await ev(`${Q('truefalse')}.querySelectorAll('input')[1].click()`);
  await press('truefalse', 'Conferir');
  assert.equal((await seen('truefalse')).message, 'Certo.');

  await go('short');
  await write('short', 'indutor');
  await press('short', 'Conferir');
  assert.match((await seen('short')).text, /campo magnético/);

  await go('matching');
  const pair = (row, text) => ev(`(() => { const select = ${Q('matching')}.querySelectorAll('select')[${row}]; select.value = [...select.options].find(x => x.text.endsWith('${text}')).value; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await pair(0, 'farad');
  await pair(1, 'tesla');
  await press('matching', 'Conferir');
  now = await seen('matching');
  assert.deepEqual([now.message, now.marks], ['Parcialmente certo.', '✓✗']);
  await page.shot('associacao');

  await go('essay');
  await press('essay', 'Ver resposta comentada');
  assert.equal((await seen('essay')).message, 'Responda antes de conferir.');
  await write('essay', 'Linha 1\nLinha 2', 'textarea');
  await press('essay', 'Ver resposta comentada');
  now = await seen('essay');
  assert.equal(now.message, 'Compare a sua resposta com a comentada.');
  assert.match(now.text, /Depois da amostragem/);
  await page.shot('dissertativa');

  await go('cloze');
  await write('cloze', '0', 'select');
  await write('cloze', '18');
  await press('cloze', 'Conferir');
  now = await seen('cloze');
  assert.deepEqual([now.message, now.marks], ['Parcialmente certo.', '✓✗']);
  await press('cloze', 'Ver solução');
  assert.match((await seen('cloze')).text, /Lacuna 1: passa-baixas\s+Lacuna 2: 20 dB/);
  await page.shot('lacunas-solucao');
  console.log('OK: os sete tipos respondidos, com tentativas, pistas, comentários e solução.');

  // The reading has the same questions, in the same state.
  await ev("document.querySelector('.lecture-bar [data-mode]').click()");
  assert.equal((await seen('cloze')).message, 'Parcialmente certo.');
  await page.shot('leitura');
  const before = await Promise.all(TYPES.map(seen));
  await open(address);
  const after = [];
  for (const type of TYPES) { await go(type); after.push(await seen(type)); }
  assert.deepEqual(after.map(({ message, marks, locked }) => [message, marks, locked]), before.map(({ message, marks, locked }) => [message, marks, locked]));
  assert.equal(await ev(`[...${Q('choice')}.querySelectorAll('.question-body')].map(x => x.textContent).join()`), order);
  assert.equal(await ev(`${Q('essay')}.querySelector('textarea').value`), 'Linha 1\nLinha 2');
  console.log('OK: ao abrir de novo, as respostas, a ordem e as tentativas voltam.');

  // Paper: no buttons, and all of the text that was written.
  await cdp('Emulation.setEmulatedMedia', { media: 'print' });
  await ev("window.dispatchEvent(new Event('beforeprint'))");
  assert.deepEqual(await ev(`(() => { const shown = x => x.getClientRects().length > 0; const q = ${Q('essay')}; return [shown(q.querySelector('textarea')), q.querySelector('.question-paper').textContent, shown(q.querySelector('.question-paper')), [...document.querySelectorAll('.question-tools > button')].some(shown)]; })()`), [false, 'Linha 1\nLinha 2', true, false]);
  await ev("window.dispatchEvent(new Event('afterprint'))");
  await cdp('Emulation.setEmulatedMedia', { media: '' });

  await go('essay');
  await press('essay', 'Recomeçar');
  assert.deepEqual((await seen('essay')).buttons, ['Apagar as respostas?']);
  assert.equal(await ev(`${Q('essay')}.querySelector('textarea').value`), 'Linha 1\nLinha 2');
  await press('essay', 'Apagar as respostas?');
  now = await seen('essay');
  assert.deepEqual([now.message, now.buttons, await ev(`${Q('essay')}.querySelector('textarea').value`)], ['', ['Ver resposta comentada'], '']);
  assert.deepEqual(await ev(`Object.keys(JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${ID}'))).length`), 6);
  await ev("(() => { const x = document.querySelector('.lecture-bar [data-restart]'); x.click(); })()");
  assert.equal(await ev("document.querySelector('.lecture-bar [data-restart]').textContent"), 'Apagar as respostas?');
  await page.shot('recomecar-todas');
  await ev("document.querySelector('.lecture-bar [data-restart]').click()");
  // The answers go, and what each one was worth stays: docs/EEVL-LECTURE-SCORE.md.
  assert.deepEqual(await ev(`[Object.values(JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${ID}'))).every(({ answer, tries, grade }) => answer === null && tries === 0 && grade.tried), document.querySelector('.lecture-bar [data-restart]').hidden]`), [true, true]);
  for (const type of TYPES) assert.equal((await seen(type)).message, '');
  console.log('OK: impressão, recomeçar uma questão e recomeçar todas.');

  // An answer to another version of the question is not taken.
  await go('truefalse');
  await ev(`${Q('truefalse')}.querySelectorAll('input')[1].click()`);
  await press('truefalse', 'Conferir');
  await support();
  const changed = await save('aula.html', lesson(local).replace('o capacitor ideal conduz', 'o indutor ideal conduz'));
  await open(changed);
  assert.equal((await seen('truefalse')).message, '');
  // Attempts that ended, and a damaged storage.
  await go('numeric');
  for (const [index, value] of ['1', '2', '3'].entries()) {
    await write('numeric', value);
    await press('numeric', 'Conferir');
    assert.equal((await seen('numeric')).message, ['Errado. Tentativas restantes: 2.', 'Errado. Tentativas restantes: 1.', 'Errado. As tentativas acabaram.'][index]);
  }
  assert.match((await seen('numeric')).text, /Resposta certa: 1591,55 Hz/);
  await ev(`localStorage.setItem('eevl-lecture-answers/1/${ID}', '{')`);
  await open(changed);
  assert.equal((await seen('numeric')).message, '');
  await ev(`localStorage.setItem('eevl-lecture-answers/1/${ID}', JSON.stringify({ 'questao-corte': { hash: 1, tries: 'x' }, outra: null }))`);
  await open(changed);
  assert.equal((await seen('numeric')).message, '');
  await ev('localStorage.clear()');
  console.log('OK: questão mudada, tentativas esgotadas e armazenamento estragado.');

  // Without an identifier the answers are not kept, and the student is told once. In English, on a phone, over a dark theme.
  await page.size(390, 780, true);
  await open(reading);
  for (const type of TYPES) {
    await go(type);
    assert.deepEqual(await ev(`(() => { const q = ${Q(type)}; const box = q.getBoundingClientRect(); return [q.scrollWidth <= q.clientWidth + 1, box.right <= innerWidth + 1, [...q.querySelectorAll('button')].filter(b => !b.hidden).map(b => b.textContent)[0]]; })()`), [true, true, type === 'essay' ? 'Show the sample answer' : 'Check'], type);
    await page.shot(`celular-${type}`);
  }
  await go('truefalse');
  await ev(`${Q('truefalse')}.querySelectorAll('input')[0].click()`);
  await press('truefalse', 'Check');
  now = await seen('truefalse');
  assert.equal(now.message, 'Wrong.');
  assert.match(now.text, /are not kept/);
  assert.equal(await ev("[...document.querySelectorAll('.question-lost')].filter(x => !x.hidden).length"), 1);
  assert.equal(await ev('localStorage.length'), 0);
  await page.shot('celular-errado');
  await open(spanish);
  assert.match((await seen('numeric')).text, /Comprobar/);
  await page.size(1280, 720);
  // In a frame without an origin, as some platforms do, there is no storage.
  await support();
  await ev(`(async () => { const frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.srcdoc = ${JSON.stringify(readFileSync(new URL(address), 'utf8'))}; const ready = new Promise(done => frame.addEventListener('load', done, { once: true })); document.body.replaceChildren(frame); await ready; })()`);
  const inner = await page.frame();
  await wait(() => inner.ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula em um quadro');
  await inner.ev(`(() => { location.hash = 'slide-3'; const q = ${Q('truefalse')}; q.querySelectorAll('input')[1].click(); q.querySelector('.question-check').click(); })()`);
  assert.deepEqual(await inner.ev(`(() => { const q = ${Q('truefalse')}; return [q.querySelector('.question-message').textContent, q.querySelector('.question-lost').hidden]; })()`), ['Certo.', false]);
  console.log('OK: inglês, espanhol, celular, tema escuro e quadro sem armazenamento.');

  // Images and equations in the options, in the pairs and in a gap; several answers; and a question with a place of its own on the slide.
  await page.size(1280, 720);
  await support();
  const image = `<img alt="Curva" src="data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60" width="120" height="60"><path d="M0 50Q60-40 120 50" fill="none" stroke="#c33" stroke-width="4"/></svg>').toString('base64')}">`;
  const math = latex => `<p><code data-math="inline">${latex}</code></p>`;
  const rich = [
    `<div data-role="question" data-question="choice" data-multiple="true" id="varias" data-area="content" data-layout-x="449" data-layout-y="86" data-layout-width="425" data-layout-height="376" data-layout-layer="0"><div data-part="statement"><p>Quais valem a potência no resistor?</p></div><ol data-part="options"><li data-grade="50">${math('RI^2')}</li><li data-grade="50">${math('V^2/R')}</li><li>${math('V/R')}</li></ol><div data-part="feedback" data-when="partial"><p>Falta uma, ou há uma a mais.</p></div></div>`,
    `<div data-role="question" data-question="choice" id="meia"><div data-part="statement"><p>Escolha.</p></div><ol data-part="options"><li data-grade="100"><p>Inteira</p></li><li data-grade="50"><p>Meia</p></li><li><p>Nada</p></li></ol></div><div data-role="question" data-question="numeric" id="meio-numero"><div data-part="statement"><p>Quanto?</p></div><ul data-part="answers"><li data-value="2"></li><li data-value="3" data-grade="50"></li></ul></div><div data-role="question" data-question="cloze" id="meias-lacunas"><div data-part="statement"><p><span data-gap="a"></span> e <span data-gap="constructor"></span></p></div><div data-part="gap" data-name="a" data-gap-type="choice"><ol data-part="options"><li data-grade="100"><p>sim</p></li><li data-grade="50"><p>talvez</p></li></ol></div><div data-part="gap" data-name="constructor" data-gap-type="short"><ul data-part="answers"><li data-value="x"></li><li data-value="y" data-grade="50"></li></ul></div></div>`,
    `<div data-role="question" data-question="matching" id="pares"><div data-part="statement"><p>Ligue.</p></div><dl data-part="pairs"><dt>${image}</dt><dd>${math('\\sin x')}</dd><dt><p>Reta</p></dt><dd>${math('ax+b')}</dd><dt><p>Outra reta</p></dt><dd>${math('ax+b')}</dd></dl></div>`,
    `<div data-role="question" data-question="cloze" id="rica"><div data-part="statement"><p>A potência é <span data-gap="p"></span> e o nome é <span data-gap="n"></span>.</p></div><div data-part="gap" data-name="p" data-gap-type="choice"><ol data-part="options"><li data-grade="100">${math('VI')}</li><li>${math('V/I')}<div data-part="feedback"><p>Isso é a resistência.</p></div></li></ol></div><div data-part="gap" data-name="n" data-gap-type="short"><ul data-part="answers"><li data-value="joule"></li></ul></div></div>`,
  ];
  await open(await save('rica.html', lesson(rich).replace('<section id="slide-1">', '<section id="slide-1" data-layout="two-columns">')));
  const act = (id, code) => ev(`(() => { const q = document.getElementById('${id}'); ${code}; q.querySelector('.question-check').click(); return [q.querySelector('.question-message').textContent, [...q.querySelectorAll('.question-mark:not([hidden])')].map(x => x.textContent || x.dataset.state).join('')]; })()`);
  const pick = '(select, index) => { select.selectedIndex = index; select.dispatchEvent(new Event("change", { bubbles: true })); }';
  assert.deepEqual(await act('varias', "q.querySelectorAll('input').forEach(x => x.click())"), ['Parcialmente certo.', '✓✓✗']);
  assert.match(await ev("document.getElementById('varias').innerText"), /Falta uma/);
  await page.shot('rica-1');
  assert.deepEqual(await act('varias', "q.querySelectorAll('input')[2].click()"), ['Certo.', '✓✓']);
  // Half right is not wrong, and is not said only by the color.
  await ev("location.hash = 'slide-2'");
  await sleep(200);
  const spoken = id => ev(`[...document.querySelectorAll('#${id} .question-mark:not([hidden])')].map(x => x.getAttribute('aria-label'))`);
  assert.deepEqual([await act('meia', "q.querySelectorAll('input')[1].click()"), await spoken('meia')], [['Parcialmente certo.', 'partial'], ['parcialmente certa']]);
  assert.deepEqual(await act('meia', "q.querySelectorAll('input')[2].click()"), ['Errado.', '✗']);
  assert.deepEqual([await act('meio-numero', "const x = q.querySelector('input'); x.value = '3'; x.dispatchEvent(new Event('input'))"), await spoken('meio-numero')], [['Parcialmente certo.', 'partial'], ['parcialmente certa']]);
  assert.deepEqual(await act('meias-lacunas', `const s = q.querySelector('select'); s.value = '1'; s.dispatchEvent(new Event('change')); const x = q.querySelector('input'); x.value = 'y'; x.dispatchEvent(new Event('input'))`), ['Parcialmente certo.', 'partialpartial']);
  await ev("document.querySelectorAll('#meia input')[1].click()"); await ev("document.querySelector('#meia .question-check').click()");
  await page.shot('parcial');
  await ev("location.hash = 'slide-3'");
  await sleep(200);
  // Two equal items appear once.
  assert.equal(await ev("document.querySelectorAll('#pares .question-items > li').length"), 2);
  assert.deepEqual(await act('pares', `const pick = ${pick}; const [a, b, c] = q.querySelectorAll('select'); pick(a, 1); pick(b, 2); pick(c, 2)`), ['Certo.', '✓✓✓']);
  await page.shot('rica-2');
  await ev("location.hash = 'slide-4'");
  await sleep(200);
  assert.deepEqual(await act('rica', "q.querySelectorAll('input[type=radio]')[1].click(); const x = q.querySelector('input[type=text]'); x.value = 'Joule'; x.dispatchEvent(new Event('input'))"), ['Parcialmente certo.', '✗✓']);
  assert.match(await ev("document.getElementById('rica').innerText"), /Lacuna 1:\s*Isso é a resistência/);
  await ev("[...document.querySelectorAll('#rica .question-tools > button')].find(x => x.textContent === 'Ver solução').click()");
  assert.equal(await ev("document.querySelectorAll('#rica .question-right svg').length"), 1);
  await page.shot('rica-3');
  console.log('OK: imagens, equações, várias respostas, itens iguais e questão com posição.');

  // The editor: opens, shows, copies and saves the questions, and gives the lesson its identifier.
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("!!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(lesson(local, { id: null }))}], 'aula.html', { type: 'text/html' })); const x = document.querySelector('#lesson-file'); x.files = data.files; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(() => ev("!!document.querySelector('#sheet [data-question=\"numeric\"]')"), 'Questão no editor');
  assert.deepEqual(await ev("(() => { const q = document.querySelector('#sheet [data-question]'); return [q.inert, q.innerText.includes('rad/s'), q.querySelector('.question-check').textContent]; })()"), [true, false, 'Conferir']);
  const at = await ev("(() => { const b = document.querySelector('#sheet [data-question] input').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()");
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
  await wait(() => ev("document.querySelector('#object-properties').textContent.includes('Numeric answer')"), 'Painel da questão');
  await page.shot('editor');
  // Copied and pasted, moved by the keyboard, and undone.
  const count = () => ev("document.querySelectorAll('#sheet .stage-object:not(.object-ghost) [data-question]').length");
  const keys = async (name, code, value) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: name, code, windowsVirtualKeyCode: value, modifiers: 2 }); };
  await ev("(() => { window.data = new DataTransfer(); document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: window.data, bubbles: true, cancelable: true })); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: window.data, bubbles: true, cancelable: true })); })()");
  await wait(async () => await count() === 2, 'Questão colada');
  await keys('z', 'KeyZ', 90);
  await wait(async () => await count() === 1, 'Desfazer');
  await ev(`(() => { window.savedFiles = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return create.call(URL, blob); }; window.showSaveFilePicker = undefined; })()`);
  const savedAgain = async count => { await ev("document.querySelector('#save-lesson').click()"); await wait(() => ev(`window.savedFiles.length === ${count}`), 'Salvar'); return ev('window.savedFiles.at(-1).text()'); };
  const first = await savedAgain(1);
  const [, given] = /data-lesson-id="([0-9a-f]{32})"/.exec(first);
  await sleep(300);
  assert.equal(/data-lesson-id="([0-9a-f]{32})"/.exec(await savedAgain(2))[1], given);
  assert.equal([...first.matchAll(/data-question="[a-z]+"/g)].length >= 7, true);
  // What the teacher tries in the presentation is not kept.
  await ev("document.querySelector('#present').click()");
  await wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('.question-check')"), 'Apresentação no editor');
  assert.deepEqual(await ev(`(() => { const d = document.querySelector('#presentation iframe').contentDocument; const q = d.querySelector('[data-question="numeric"]'); const x = q.querySelector('input'); x.value = '1591,5'; x.dispatchEvent(new d.defaultView.Event('input', { bubbles: true })); q.querySelector('.question-check').click(); return [q.querySelector('.question-message').textContent, q.querySelector('.question-lost').hidden, Object.keys(localStorage).some(k => k.startsWith('eevl-lecture-answers'))]; })()`), ['Certo.', true, false]);
  await page.shot('editor-apresentacao');
  console.log('OK: no editor, a questão aparece, é salva com o identificador da aula e pode ser testada ao apresentar.');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  rmSync(folder, { recursive: true, force: true });
  await page.close();
}
