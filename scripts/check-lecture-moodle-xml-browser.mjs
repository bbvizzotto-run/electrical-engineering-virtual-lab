// The questions of the lesson for the question bank of Moodle: the window of the editor, what is ticked, the reasons and the file.
// What the real Moodle does with the file is scripts/benchmarks/lecture-moodle-xml/moodle.mjs. See docs/EEVL-LECTURE-MOODLE-XML.md.
import assert from 'node:assert/strict';
import { launchPage, sleep } from './lib/browser-page.mjs';
import { openLesson } from './lib/lecture-scorm.mjs';

const statement = text => `<div data-part="statement"><p>${text}</p></div>`;
const options = (...grades) => `<ol data-part="options">${grades.map((grade, index) => `<li${grade ? ` data-grade="${grade}"` : ''}><p>opção ${index + 1}</p></li>`).join('')}</ol>`;
const question = (id, type, inner, attrs = '') => `<div data-role="question" data-question="${type}"${attrs} id="${id}">${inner}</div>`;
const calculated = (id, text, body) => question(id, 'calculated', `${statement(`${text} <span data-parameter="x"></span>?`)}<ul data-part="parameters" hidden><li data-name="x" data-min="1" data-max="50" data-step="1"></li></ul>
    <pre data-part="script" hidden><code>function y = resposta(x)\n${body}\nend</code></pre><ul data-part="answers" hidden><li data-name="y" data-tolerance="0.01"></li></ul>`);
const slide = (id, content, attrs = '') => `<section${attrs} id="s-${id}"><h2>${id}</h2>${content}</section>`;
const lessonOf = (title, slides) => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${'ce'.repeat(16)}" lang="pt-BR">\n<h1>${title}</h1>\n${slides.join('\n')}\n</main>\n</body>\n</html>`;
const LESSON = lessonOf('Filtro RC &amp; 2ª lei', [
  slide('inicio', '<div data-role="text" id="texto"><p>Só na aula.</p></div>'),
  slide('eq', `<div data-role="text" id="eqs"><p><code data-math="display" id="eq-1" data-number="">V = RI</code></p></div>${question('escolha', 'choice', `${statement('Pela equação <a data-ref="eq-1"></a>, com <code data-math="inline">f &lt; 1</code>?')}${options('100', '')}`)}`),
  slide('perto', question('todas', 'choice', `${statement('Marque duas.')}${options('50', '50', '')}`, ' data-multiple="true"')),
  slide('treino', question('pratica', 'truefalse', statement('Só para treinar.'), ' data-answer="true" data-weight="0"')),
  slide('fora', question('estranha', 'choice', `${statement('Nota que não existe lá.')}${options('100', '37')}`)),
  slide('calculada', calculated('dobro', 'Dobro de', '  y = 2*x;')),
  slide('laco', calculated('soma', 'Soma até', '  y = 0;\n  for k = 1:x\n    y = y + k;\n  end')),
  slide('oculto', question('oculta', 'truefalse', statement('Verdade?'), ' data-answer="true"'), ' data-skip="true"'),
]);

const page = await launchPage({ shots: process.env.SHOTS }), { ev, wait } = page;
const press = id => ev(`(document.querySelector('#${id}').click(), 1)`);
const open = async () => { await press('moodle-xml-export'); await wait(() => ev("document.querySelector('#moodle-xml-dialog').open"), 'Janela'); };
const state = () => ev(`({ groups: [...document.querySelectorAll('#moodle-xml-report h3')].map(item => item.textContent), accept: [document.querySelector('#moodle-xml-accept').textContent, document.querySelector('#moodle-xml-accept').disabled],
  rows: [...document.querySelectorAll('.moodle-question')].map(row => [row.querySelector('label > span').textContent, row.querySelector('.detail').textContent, row.querySelector('input').checked, row.querySelector('input').disabled]),
  reasons: [...document.querySelectorAll('.moodle-reason')].map(item => item.textContent) })`);
const saved = () => ev('window.savedFiles.length');
const message = () => ev("document.querySelector('#status').textContent");

try {
  await page.size(1280, 900);
  await openLesson(page, LESSON, 'filtro.html');
  await open();
  const first = await state();
  assert.deepEqual(first.groups, ['Mesma correção e mesmo peso no Moodle (3)', 'Correção ou peso diferentes no Moodle (2)', 'Não podem ir (2)', 'Antes de usar']);
  // What is graded in another way is not ticked, and what cannot go cannot be ticked.
  assert.deepEqual(first.rows, [
    ['Pela equação (1), com f < 1?', 'Slide 2 · Múltipla escolha · ID escolha', true, false], ['Dobro de […]?', 'Slide 6 · Calculada · ID dobro', true, false], ['Verdade?', 'Slide 8 · Verdadeiro ou falso · ID oculta', true, false], ['Marque duas.', 'Slide 3 · Múltipla escolha · ID todas', false, false],
    ['Só para treinar.', 'Slide 4 · Verdadeiro ou falso · ID pratica', false, false],
    ['Nota que não existe lá.', 'Slide 5 · Múltipla escolha · ID estranha', false, true], ['Soma até […]?', 'Slide 7 · Calculada · ID soma', false, true]]);
  assert.match(first.reasons.join('\n'), /Tem alternativa que vale 0%[^]*só prática[^]*a nota máxima dela é 1,[^]*O Moodle não aceita nota de 37%[^]*a linha 3 do script tem algo que não cabe nela/);
  assert.match(await ev("document.querySelector('#moodle-xml-report').textContent"), /Vão todos os valores possíveis \(50\)/);
  assert.match(await ev("document.querySelector('.moodle-question').textContent"), /Cita algo que fica fora da questão/);
  assert.deepEqual(first.accept, ['Baixar (3)', false]);
  await page.shot('moodle-xml-janela');
  await ev("(document.querySelectorAll('.moodle-question input')[3].click(), document.querySelectorAll('.moodle-question input')[2].click(), 1)");
  assert.deepEqual((await state()).accept, ['Baixar (3)', false]);
  await press('moodle-xml-accept');
  await wait(async () => await saved() === 1, 'Arquivo');
  assert.equal(await message(), 'filtro-questoes.xml baixado. A aula não mudou.');
  const file = await ev("window.savedFiles[0].text()");
  const read = await ev(`(() => { const xml = new DOMParser().parseFromString(${JSON.stringify(file)}, 'application/xml'); const text = path => xml.querySelector(path)?.textContent;
    return { error: !!xml.querySelector('parsererror'), category: text('category > text'), names: [...xml.querySelectorAll('question > name > text')].map(item => item.textContent), first: text('question[type="multichoice"] > questiontext > text'),
      formula: text('question[type="calculated"] > answer > text'), values: xml.querySelectorAll('dataset_item').length }; })()`);
  assert.deepEqual(read, { error: false, category: '$course$/top/Filtro RC & 2ª lei', names: ['Pela equação (1), com f < 1?', 'Marque duas.', 'Dobro de […]?'].map(name => name.replace(/<(?=\S)/g, '< ')), first: '<p>Pela equação (1), com \\(f &lt; 1\\)?</p>', formula: '2*{x}', values: 50 });

  // Nothing chosen: nothing to download. Giving up, by the button or by Escape, downloads nothing.
  await open();
  await ev("(document.querySelectorAll('.moodle-question input:checked').forEach(box => box.click()), 1)");
  assert.deepEqual((await state()).accept, ['Baixar', true]);
  await press('moodle-xml-cancel');
  await wait(async () => await message() === 'Exportação cancelada. A aula não mudou.', 'Desistência');
  await open();
  assert.deepEqual((await state()).accept, ['Baixar (3)', false], 'A escolha começa de novo');
  await ev("(document.querySelector('#moodle-xml-dialog').close(), 1)");
  await sleep(200);
  assert.equal(await saved(), 1);
  await press('moodle-xml-export');
  await wait(() => ev("document.querySelector('#moodle-xml-dialog').open"), 'Abre depois de fechar');
  await press('moodle-xml-cancel');

  // Another language, in a narrow window.
  await ev("(() => { const x = document.querySelector('#language'); x.value = 'es'; x.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()");
  await page.size(390, 780);
  await open();
  const narrow = await state();
  assert.equal(narrow.groups[0], 'Misma corrección y mismo peso en Moodle (3)');
  assert.ok(await ev("(box => box.scrollWidth <= box.clientWidth && document.querySelector('#moodle-xml-dialog').getBoundingClientRect().right <= innerWidth)(document.querySelector('#moodle-xml-report'))"), 'Cabe na tela estreita');
  await page.shot('moodle-xml-estreita');
  await press('moodle-xml-cancel');
  await page.size(1280, 900);

  // A lesson with nothing to export says so, and offers no file.
  await openLesson(page, lessonOf('Vazia', [slide('so', '<div data-role="text" id="t"><p>x</p></div>')]), 'vazia.html');
  await open();
  assert.deepEqual([await state(), await ev("document.querySelector('#moodle-xml-summary').textContent")], [{ groups: [], accept: ['Baixar', true], rows: [], reasons: [] }, 'Esta aula não tem questões.']);
  await press('moodle-xml-cancel');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: questões para o banco do Moodle, com escolha, motivos e arquivo.');
} finally { await page.close(); }
