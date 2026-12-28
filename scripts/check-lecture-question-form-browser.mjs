// The window where the teacher writes the questions, in the editor. See docs/EEVL-LECTURE-QUESTIONS.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchPage } from './lib/browser-page.mjs';

const examples = [...readFileSync(new URL('../docs/EEVL-LECTURE-QUESTIONS.md', import.meta.url), 'utf8').matchAll(/```html\n(<div data-role="question"[^]*?)```/g)].map(([, html]) => html).filter(html => !/data-question="(?:calculated|algorithm)"/.test(html));
const lesson = objects => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>T</title></head><body><main data-eevl-lecture-version="1" data-lesson-id="${'ab'.repeat(16)}" lang="pt-BR"><h1>T</h1>${objects.map((html, index) => `<section id="slide-${index + 1}"><h2>Exercício ${index + 1}</h2>${html}</section>`).join('')}</main></body></html>`;
const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const js = JSON.stringify;
const F = path => `document.querySelector('#question-fields [data-field=${js(path)}]')`;
const click = selector => ev(`document.querySelector(${js(selector)}).click()`);
const type = async (path, text) => { await ev(`(() => { const x = ${F(path)}; for (let d = x.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; x.focus(); x.select?.(); })()`); await cdp('Input.insertText', { text }); };
const check = (path, value = true) => ev(`(() => { const x = ${F(path)}; if (x.checked !== ${value}) x.click(); })()`);
const pick = (selector, value) => ev(`(() => { const x = ${selector}; x.value = ${js(value)}; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const kind = value => pick("document.querySelector('#question-kind')", value);
const act = name => click(`#question-tools [data-action="${name}"]`);
const add = place => ev(`(() => { const all = [...document.querySelectorAll('#question-fields [data-action="add"]')]; all.find(x => x.textContent === ${js(place)}).click(); })()`);
const isOpen = () => ev("document.querySelector('#question-dialog').open");
const wrong = () => ev("[document.querySelector('#question-wrong').textContent, document.activeElement.dataset.field ?? null]");
const key = async (name, code, value, modifiers = 0) => { for (const kindOf of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: kindOf, key: name, code, windowsVirtualKeyCode: value, modifiers }); };
const use = async () => { await click('#question-use'); assert.deepEqual([await isOpen(), await ev("document.querySelector('#question-wrong').textContent")], [false, '']); };
const start = async (lang = 'pt-BR') => {
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("document.readyState === 'complete' && !!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { window.asked = []; window.confirm = text => { window.asked.push(text); return window.answer ?? true; }; const x = document.querySelector('#language'); x.value = ${js(lang)}; x.dispatchEvent(new Event('change', { bubbles: true })); window.showSaveFilePicker = undefined; window.savedFiles = []; const make = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return make.call(URL, blob); }; })()`);
  // The words of a question are in the language of the lesson.
  await click('#new-lesson');
};
const openLesson = html => ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${js(html)}], 'aula.html', { type: 'text/html' })); const x = document.querySelector('#lesson-file'); x.files = data.files; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** The questions of the saved file, as nodes. */
const saved = async () => {
  const count = await ev('window.savedFiles.length');
  await click('#save-lesson');
  await wait(() => ev(`window.savedFiles.length > ${count}`), 'Salvar');
  return ev(`(async () => { const { parseLectureHtml } = await import('/assets/js/lecture/html.js'); const m = parseLectureHtml(await window.savedFiles.at(-1).text()); return m.slides.flatMap(({ objects }) => objects).filter(({ content }) => content.attrs['data-role'] === 'question').map(({ content }) => content); })()`);
};
const text = node => typeof node === 'string' ? node : node.children.map(text).join('');

try {
  await page.size(1366, 800);
  await start();
  await click('#add-question');
  await wait(isOpen, 'Janela');
  // What is missing is said beside the field, and nothing enters the lesson.
  await click('#question-use');
  assert.deepEqual(await wrong(), ['Escreva o enunciado.', 'statement']);
  await cdp('Input.insertText', { text: 'Qual é a unidade de ' });
  await act('equation');
  await cdp('Input.insertText', { text: 'C' });
  await key('End', 'End', 35);
  await cdp('Input.insertText', { text: '?' });
  await click('#question-use');
  assert.deepEqual(await wrong(), ['Escreva ao menos duas alternativas.', 'options.1.text']);
  await type('options.0.text', 'farad');
  await type('options.1.text', 'henry');
  await type('options.1.feedback', 'Essa é a da indutância.');
  await wait(() => ev("document.querySelector('#question-preview').innerText.includes('henry') && !!document.querySelector('#question-preview code[data-drawn] svg')"), 'Prévia');
  // The preview is answered as in the lesson.
  assert.equal(await ev("(() => { const q = document.querySelector('#question-preview [data-question]'); [...q.querySelectorAll('label')].find(x => x.textContent.includes('henry')).click(); q.querySelector('.question-check').click(); return q.querySelector('.question-message').textContent + q.innerText.includes('indutância'); })()"), 'Errado.true');
  await page.shot('escolha');
  // Moved, and the right one goes along.
  await click('#question-fields .question-rows > li:first-child [data-action="down"]');
  assert.deepEqual(await ev(`[${F('options.1.text')}.value, ${F('options.1.right')}.checked, document.activeElement.dataset.field]`), ['farad', true, 'options.1.text']);
  await add('+ Alternativa');
  assert.equal(await ev('document.activeElement.dataset.field'), 'options.3.text');
  await cdp('Input.insertText', { text: 'tesla' });
  await type('solution', 'A capacitância é dada em **farad**.');
  await type('attempts', '2');
  await key('Enter', 'Enter', 13, 2);
  assert.equal(await isOpen(), false);
  let [first] = await saved();
  assert.deepEqual(first.attrs, { 'data-attempts': '2', 'data-question': 'choice', 'data-role': 'question', 'data-shuffle': 'true' });
  assert.deepEqual(first.children[1].children.map(item => [text(item.children[0]), item.attrs['data-grade'] ?? null]), [['henry', null], ['farad', '100'], ['tesla', null]]);
  assert.equal(first.children[0].children[0].children[1].attrs['data-math'], 'inline');
  console.log('OK: uma questão nova, com erros junto do campo, prévia que responde e linhas que mudam de lugar.');

  // Each of the other types, one per slide.
  const create = async (value, fill) => {
    await ev("document.querySelector('#add-slide').click()");
    await click('#add-question');
    await wait(isOpen, 'Janela');
    await kind(value);
    await fill();
    await use();
  };
  await create('truefalse', async () => { await type('statement', 'O capacitor ideal dissipa energia.'); await click('#question-use'); assert.deepEqual(await wrong(), ['Diga se a afirmação é verdadeira ou falsa.', 'answer']); await check('answer-false'); });
  await create('numeric', async () => {
    await type('statement', 'Qual é a frequência de corte?');
    await type('answers.0.value', '1.591,55');
    await click('#question-use');
    assert.deepEqual(await wrong(), ['Escreva um número, como 1,6 ou 1,6e3.', 'answers.0.value']);
    await type('answers.0.value', '1591,55');
    await type('answers.0.percent', '2');
    await type('units.main', 'Hz');
    await add('+ Outra unidade aceita');
    await cdp('Input.insertText', { text: 'kHz' });
    await type('units.others.0.value', '1000');
    await wait(() => ev("document.querySelectorAll('#question-preview select option').length === 2"), 'Unidades');
    assert.equal(await ev("(() => { const q = document.querySelector('#question-preview'); const x = q.querySelector('input'); x.value = '1,6'; x.dispatchEvent(new Event('input')); const s = q.querySelector('select'); s.value = '1'; s.dispatchEvent(new Event('change')); q.querySelector('.question-check').click(); return q.querySelector('.question-message').textContent; })()"), 'Certo.');
    await page.shot('numerica');
  });
  await create('short', async () => { await type('statement', 'Que componente guarda energia no campo elétrico?'); await type('answers.0.value', 'capacitor'); await add('+ Resposta'); await cdp('Input.insertText', { text: 'condensador' }); await type('answers.1.grade', '50'); await add('+ Pista'); await cdp('Input.insertText', { text: 'Começa com c.' }); });
  await create('matching', async () => { await type('statement', 'Ligue.'); await type('pairs.0.left', 'C'); await type('pairs.0.right', 'farad'); await type('pairs.1.left', 'L'); await type('pairs.1.right', 'henry'); await type('pairs.2.right', 'tesla'); });
  await create('essay', async () => { await type('statement', 'Explique.'); await type('solution', '- Primeiro\n- Segundo'); });
  await create('cloze', async () => {
    await type('statement', 'O filtro passa-baixas atenua 20 dB por década.');
    await ev(`(() => { const x = ${F('statement')}; x.focus(); x.setSelectionRange(9, 21); })()`);
    await act('gap');
    await ev(`(() => { const x = ${F('statement')}; const at = x.value.indexOf('20'); x.focus(); x.setSelectionRange(at, at + 2); })()`);
    await act('gap');
    assert.deepEqual(await ev(`[${F('statement')}.value, ${F('gaps.lacuna-1.answers.0.value')}.value, ${F('gaps.lacuna-2.answers.0.value')}.value]`), ['O filtro [[lacuna-1]] atenua [[lacuna-2]] dB por década.', 'passa-baixas', '20']);
    await pick(F('gaps.lacuna-2.type'), 'numeric');
    await type('gaps.lacuna-2.answers.0.tolerance', '0,5');
    await type('gaps.lacuna-2.weight', '2');
    await page.shot('lacunas');
  });
  const all = await saved();
  assert.deepEqual(all.map(({ attrs }) => attrs['data-question']), ['choice', 'truefalse', 'numeric', 'short', 'matching', 'essay', 'cloze']);
  assert.deepEqual([all[1].attrs['data-answer'], all[2].attrs['data-units'], all[2].children[1].children[0].attrs], ['false', 'Hz kHz=0.001', { 'data-relative-tolerance': '0.02', 'data-value': '1591.55' }]);
  assert.deepEqual([all[3].children[1].children[1].attrs['data-grade'], text(all[3].children[2])], ['50', 'Começa com c.']);
  assert.equal(all[4].children[1].children.length, 6);
  assert.equal(all[5].children[1].children[0].tag, 'ul');
  assert.deepEqual(all[6].children.slice(1).map(({ attrs }) => attrs), [{ 'data-gap-type': 'short', 'data-name': 'lacuna-1', 'data-part': 'gap' }, { 'data-gap-type': 'numeric', 'data-name': 'lacuna-2', 'data-part': 'gap', 'data-weight': '2' }]);
  console.log('OK: os outros seis tipos criados no formulário e salvos na aula.');

  // The questions of a file: opened by a double click, by Enter and by the menu, and saved without a change.
  await start();
  await openLesson(lesson(examples));
  await wait(() => ev("!!document.querySelector('#sheet [data-question=\"numeric\"]')"), 'Aula');
  const original = await saved();
  const point = () => ev("(() => { const b = document.querySelector('#sheet [data-question]').getBoundingClientRect(); return { x: b.x + 40, y: b.y + 15 }; })()");
  for (let index = 0; index < examples.length; index++) {
    await ev(`document.querySelectorAll('#slide-list [data-slide]')[${index}].click()`);
    const at = await point();
    for (const clickCount of index % 2 ? [1] : [1, 2]) for (const kindOf of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: kindOf, ...at, button: 'left', clickCount, buttons: kindOf === 'mousePressed' ? 1 : 0 });
    if (index % 2) await key('Enter', 'Enter', 13);
    await wait(isOpen, `Questão ${index + 1}`);
    assert.equal(await ev("document.querySelector('#question-use').textContent"), 'Salvar questão');
    await use();
  }
  const sorted = node => typeof node === 'string' ? node : { tag: node.tag, attrs: Object.fromEntries(Object.entries(node.attrs).sort()), children: node.children.map(sorted) };
  assert.deepEqual((await saved()).map(sorted), original.map(sorted));
  await ev("document.querySelectorAll('#slide-list [data-slide]')[0].click()");
  const place = await point();
  for (const kindOf of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: kindOf, ...place, button: 'right', clickCount: 1, buttons: kindOf === 'mousePressed' ? 2 : 0 });
  await wait(() => ev("[...document.querySelectorAll('[role=\"menuitem\"]')].some(x => x.textContent.includes('Editar questão'))"), 'Menu');
  await ev("[...document.querySelectorAll('[role=\"menuitem\"]')].find(x => x.textContent.includes('Editar questão')).click()");
  await wait(isOpen, 'Pelo menu');

  // An image takes a line of the text, with its description to be written.
  await ev(`(async () => { const c = document.createElement('canvas'); c.width = 80; c.height = 40; c.getContext('2d').fillRect(0, 0, 80, 40); const data = new DataTransfer(); data.items.add(new File([await new Promise(done => c.toBlob(done))], 'a.png', { type: 'image/png' })); ${F('solution')}.focus(); const x = document.querySelector('#question-image'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
  await wait(() => ev(`${F('solution')}.value.includes('](imagem-1)')`), 'Imagem');
  await cdp('Input.insertText', { text: 'Resposta em frequência' });
  assert.match(await ev(`${F('solution')}.value`), /\n!\[Resposta em frequência\]\(imagem-1\)$/);
  // A change of mind asks before it throws away what was written.
  await ev('window.answer = false');
  await key('Escape', 'Escape', 27);
  assert.deepEqual([await isOpen(), await ev('window.asked.at(-1)')], [true, 'Descartar o que mudou nesta questão?']);
  await use();
  const changed = (await saved())[0].children.at(-1).children.at(-1);
  assert.deepEqual([changed.tag, changed.attrs.alt, changed.attrs.src.startsWith('data:image/png;base64,')], ['img', 'Resposta em frequência', true]);
  await ev("document.querySelector('#workspace').focus()");
  await key('z', 'KeyZ', 90, 2);
  assert.deepEqual(sorted((await saved())[0]), sorted(original[0]));
  // Without a change, it closes at once. The type can be tried, and what was written comes back.
  await click('[data-question=""], #object-properties [data-question]').catch(() => {});
  if (!await isOpen()) { const again = await point(); for (const clickCount of [1, 2]) for (const kindOf of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: kindOf, ...again, button: 'left', clickCount, buttons: kindOf === 'mousePressed' ? 1 : 0 }); }
  await wait(isOpen, 'De novo');
  await kind('essay');
  assert.equal(await ev(`${F('statement')}.value.startsWith('Qual é a frequência')`), true);
  await kind('numeric');
  assert.equal(await ev(`${F('answers.0.value')}.value`), '1591,55');
  const questions = await ev('window.asked.length');
  await click('#question-cancel');
  assert.deepEqual([await isOpen(), await ev('window.asked.length')], [false, questions]);
  console.log('OK: editar pelo duplo clique, por Enter e pelo menu, imagem, desfazer e cancelar.');

  // A blank with a name that every object has, typed, saved and opened again; and a code that keeps its last lines when only something else changes.
  await openLesson(lesson(['<div data-role="question" data-question="essay" id="codigo"><div data-part="statement"><p>Código</p></div><div data-part="solution"><pre data-language="matlab"><code>x = 1;\n\n</code></pre></div></div>', examples.at(-1)]));
  await wait(() => ev("document.querySelector('#sheet [data-question]')?.innerText.includes('Código')"), 'Aula com código');
  const enter = async () => { const spot = await point(); for (const clickCount of [1, 2]) for (const kindOf of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: kindOf, ...spot, button: 'left', clickCount, buttons: kindOf === 'mousePressed' ? 1 : 0 }); await wait(isOpen, 'Janela'); };
  await enter();
  await type('statement', 'Outro enunciado');
  await use();
  assert.deepEqual((await saved())[0].children[1].children[0].children[0].children, ['x = 1;\n\n']);
  await ev("document.querySelectorAll('#slide-list [data-slide]')[1].click()");
  await enter();
  await type('statement', 'Um [[constructor]] aqui.');
  await type('gaps.constructor.answers.0.value', 'nome');
  await use();
  await enter();
  assert.deepEqual(await ev(`[${F('statement')}.value, ${F('gaps.constructor.answers.0.value')}.value]`), ['Um [[constructor]] aqui.', 'nome']);
  assert.equal(await ev("(() => { const q = document.querySelector('#question-preview'); const x = q.querySelector('input'); x.value = 'nome'; x.dispatchEvent(new Event('input')); q.querySelector('.question-check').click(); return q.querySelector('.question-message').textContent; })()"), 'Certo.');
  await click('#question-cancel');

  // What the check of the lesson says about the questions.
  await openLesson(lesson(['<div data-role="question" data-question="numeric" id="a"><div data-part="statement"><p>2 + 2?</p></div><ul data-part="answers"><li data-value="4"></li><li data-value="4" data-grade="50"></li></ul></div>']));
  await wait(() => ev("document.querySelector('#sheet [data-question]')?.innerText.includes('2 + 2')"), 'Aula com avisos');
  await click('#check-lesson');
  await wait(() => ev("document.querySelector('#check-dialog').open"), 'Conferir aula');
  assert.deepEqual(await ev("[...document.querySelectorAll('#check-report [data-code]')].map(x => x.dataset.code)"), ['question-exact', 'question-unreached', 'question-bare']);
  await click('#check-close');

  // On a phone, in English: a decimal point, nothing wider than the window, and the buttons in reach.
  await page.size(390, 780, true);
  await start('en');
  await openLesson(lesson(examples));
  await wait(() => ev("!!document.querySelector('#sheet [data-question=\"numeric\"]')"), 'Aula no celular');
  for (let index = 0; index < examples.length; index++) {
    await ev(`document.querySelectorAll('#slide-list [data-slide]')[${index}].click()`);
    const at = await point();
    for (const clickCount of [1, 2]) for (const kindOf of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: kindOf, ...at, button: 'left', clickCount, buttons: kindOf === 'mousePressed' ? 1 : 0 });
    await wait(isOpen, `Celular ${index + 1}`);
    if (!index) assert.equal(await ev(`${F('answers.0.value')}.value`), '1591.55');
    assert.deepEqual(await ev("(() => { const d = document.querySelector('#question-dialog'); const b = document.querySelector('#question-use').getBoundingClientRect(); return [d.scrollWidth <= d.clientWidth + 1, b.bottom <= innerHeight && b.right <= innerWidth]; })()"), [true, true], `largura ${index + 1}`);
    await page.shot(`celular-${index + 1}`);
    await click('#question-cancel');
  }
  console.log('OK: avisos em Conferir aula, celular e inglês.');
  assert.deepEqual(page.runtimeErrors.filter(item => !item.includes('favicon.ico')), []);
} finally {
  await page.close();
}
