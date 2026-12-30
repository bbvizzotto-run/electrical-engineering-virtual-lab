// The grade of a lesson: what the saved file counts while a student answers it, and what the teacher sets. See docs/EEVL-LECTURE-SCORE.md.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const ID = 'ce'.repeat(16);
const statement = '<div data-part="statement"><p>Enunciado.</p></div>', solution = '<div data-part="solution" hidden><p>Explicação.</p></div>';
const truth = (id, attrs = '') => `<div data-role="question" data-question="truefalse" data-answer="true" ${attrs} id="${id}">${statement}${solution}</div>`;
const options = '<ol data-part="options"><li data-grade="100"><p>um</p></li><li data-grade="50"><p>dois</p></li><li><p>três</p></li></ol>';
const QUESTIONS = [
  `<div data-role="question" data-question="choice" data-weight="2" data-penalty="25" id="escolha">${statement}${options}${solution}</div>`,
  truth('vista'), truth('contada', 'data-attempts="1"'), truth('conferida', 'data-reveal="check"'), truth('treino', 'data-weight="0"'), truth('limite', 'data-weight="0" data-attempts="2"'),
  `<div data-role="question" data-question="essay" id="texto">${statement}${solution}</div>`,
  `<div data-role="question" data-question="calculated" data-penalty="10" id="calculada"><div data-part="statement"><p>Dobro de <span data-parameter="x"></span>?</p></div>
    <ul data-part="parameters" hidden><li data-name="x" data-min="1" data-max="50" data-step="1"></li></ul><pre data-part="script" hidden><code>function y = resposta(x)\n  y = 2*x;\nend</code></pre>
    <ul data-part="answers" hidden><li data-name="y" data-tolerance="0.01"></li></ul></div>`,
];
const lesson = objects => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Nota</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${ID}" lang="pt-BR">\n<h1>Nota</h1>
${objects.map((html, index) => `<section id="s${index + 1}"><h2>Questão ${index + 1}</h2>${html}</section>`).join('\n')}\n</main>\n</body>\n</html>`;

const page = await launchPage({ shots: process.env.SHOTS }), { ev, wait, cdp } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-score-'));
const open = async address => {
  await cdp('Page.navigate', { url: 'about:blank' });
  await wait(() => ev("location.href === 'about:blank'"), 'Página vazia');
  await cdp('Page.navigate', { url: address });
  await wait(() => ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula salva');
};
const q = id => `document.querySelector('#${id}')`;
const press = (id, name) => ev(`(() => { [...${q(id)}.querySelectorAll('.question-tools > button')].find(button => !button.hidden && button.textContent === ${JSON.stringify(name)}).click(); return 1; })()`);
const mark = async (id, at) => { await ev(`(${q(id)}.querySelectorAll('input[type=radio]')[${at}].click(), 1)`); await press(id, 'Conferir'); };
const last = () => ev('window.results.at(-1)');
const seen = async id => { const { score, complete, questions } = await last(); const { grade, errors, state } = questions.find(item => item.id === id); return [grade, errors, state, score, complete]; };

try {
  await page.size(1280, 720);
  // Who listens is there before the engine, as the adapter of a Moodle will be.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.results = []; document.addEventListener('eevl-lecture-result', event => window.results.push(JSON.parse(JSON.stringify(event.detail))), true);" });
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("document.readyState === 'complete' && !!document.querySelector('#sheet [data-object]')"), 'Editor');
  const file = join(folder, 'aula.html');
  writeFileSync(file, await ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }] = await Promise.all(['html', 'page'].map(name => import('/assets/js/lecture/' + name + '.js')));
    return buildLecturePage(parseLectureHtml(${JSON.stringify(lesson(QUESTIONS))}), { equations: [], engine: (await (await fetch('/data/lecture-script-engine.json')).json()).engine });
  })()`));
  const address = pathToFileURL(file).href;
  await open(address);

  assert.equal(await ev('window.results.length'), 1, 'O resultado sai ao abrir');
  const first = await last();
  assert.deepEqual([first.format, first.version, first.score, first.complete, first.answered, first.counted], ['eevl-lecture-result', 1, 0, false, 0, 5]);
  assert.deepEqual(first.questions.map(({ id, weight, state }) => [id, weight, state]), [['escolha', 2, 'unanswered'], ['vista', 1, 'unanswered'], ['contada', 1, 'unanswered'], ['conferida', 1, 'unanswered'], ['treino', 0, 'unanswered'], ['limite', 0, 'unanswered'], ['texto', null, 'unchecked'], ['calculada', 1, 'unanswered']]);

  // The best answer, less the mistakes before it. Starting again does not take them back.
  await mark('escolha', 2);
  assert.deepEqual(await seen('escolha'), [0, 1, 'open', 0, false]);
  await press('escolha', 'Conferir');
  assert.deepEqual(await seen('escolha'), [0, 1, 'open', 0, false], 'Clicar duas vezes não é errar duas vezes');
  // Changed, and then as it was: it is the answer that was checked last. After another opening too.
  for (const again of [false, true]) {
    if (again) await open(address);
    await ev(`(${q('escolha')}.querySelectorAll('input')[1].click(), 1)`);
    await mark('escolha', 2);
    assert.deepEqual([...await seen('escolha'), await ev(`${q('escolha')}.querySelector('.question-message').textContent`)], [0, 1, 'open', 0, false, 'Errado.']);
  }
  await press('escolha', 'Recomeçar');
  await mark('escolha', 1);
  assert.deepEqual(await seen('escolha'), [25, 2, 'open', 8.33, false]);
  await open(address);
  assert.deepEqual(await seen('escolha'), [25, 2, 'open', 8.33, false], 'Continua ao reabrir');
  await mark('escolha', 0);
  assert.deepEqual(await seen('escolha'), [50, 2, 'closed', 16.67, false]);
  await press('escolha', 'Recomeçar');
  await mark('escolha', 2);
  assert.deepEqual(await seen('escolha'), [50, 2, 'closed', 16.67, false], 'Treino depois de encerrada');
  console.log('OK: fica a melhor resposta, com desconto por erro, e recomeçar não apaga os erros.');

  // The solution was seen, by request, because the attempts are over, or at each check: after that it is practice.
  await press('vista', 'Ver solução'); await press('vista', 'Recomeçar'); await mark('vista', 0);
  assert.deepEqual((await seen('vista')).slice(0, 3), [0, 0, 'closed']);
  await mark('contada', 1); await press('contada', 'Recomeçar'); await mark('contada', 0);
  assert.deepEqual((await seen('contada')).slice(0, 3), [0, 1, 'closed']);
  await mark('conferida', 1); await mark('conferida', 0);
  assert.deepEqual((await seen('conferida')).slice(0, 3), [0, 1, 'closed']);
  const before = (await last()).score;
  await mark('treino', 0);
  assert.deepEqual([(await seen('treino')).slice(0, 3), (await last()).score], [[100, 0, 'closed'], before]);
  await ev(`(() => { const area = ${q('texto')}.querySelector('textarea'); area.value = 'Minha resposta'; area.dispatchEvent(new Event('input')); return 1; })()`);
  await press('texto', 'Ver resposta comentada');
  assert.deepEqual([(await last()).score, (await last()).questions[6].state], [before, 'unchecked']);
  console.log('OK: solução vista ou tentativas gastas encerram a nota; treino e dissertativa não contam.');

  // Two attempts, with a new start between them and another opening of the lesson: the third one is practice.
  await mark('limite', 1); await press('limite', 'Recomeçar');
  assert.deepEqual((await seen('limite')).slice(0, 3), [0, 1, 'open']);
  await open(address);
  await mark('limite', 1); await press('limite', 'Recomeçar'); await mark('limite', 0);
  assert.deepEqual([(await seen('limite')).slice(0, 3), await ev(`${q('limite')}.querySelector('.question-message').textContent`)], [[0, 2, 'closed'], 'Certo.']);
  console.log('OK: recomeçar não dá mais tentativas à nota.');

  // Other values do not take the mistakes back either.
  const answer = async factor => {
    await ev(`(() => { const field = ${q('calculada')}.querySelector('input[type=text]'); field.value = String(${factor} * Number(${q('calculada')}.querySelector('[data-parameter]').textContent)); field.dispatchEvent(new Event('input')); return 1; })()`);
    const count = await ev('window.results.length');
    await press('calculada', 'Conferir');
    await wait(() => ev(`window.results.length > ${count}`), 'Questão calculada', 30000);
  };
  await answer(3); await press('calculada', 'Novos valores'); await answer(2);
  assert.deepEqual(await seen('calculada'), [90, 1, 'closed', 31.67, true]);
  assert.deepEqual([(await last()).answered, (await last()).complete], [5, true]);
  console.log('OK: questão calculada com outros valores, e a aula terminada:', (await last()).score);

  // The student does not see it here, and all of them started again leave it as it is.
  assert.ok(!/31[,.]67|nota/i.test(await ev("document.body.innerText.replace(/^.*Nota.*$/gm, '')")));
  await ev("(() => { const button = document.querySelector('.lecture-bar [data-restart]'); button.click(); button.click(); return 1; })()");
  await open(address);
  assert.deepEqual([(await last()).score, await ev(`${q('escolha')}.querySelectorAll('input:checked').length`)], [31.67, 0]);
  assert.deepEqual(await ev("Object.keys(localStorage).filter(name => name.startsWith('eevl-lecture-')).sort().map(name => name.split('/')[0])"), ['eevl-lecture-answers']);
  console.log('OK: fora do Moodle a aula não mostra a nota, e Recomeçar todas não a muda.');

  // The storage refuses from the second check on: in the page all goes on, with a notice, and what comes back is the pair of before, whole.
  const kept = () => ev(`(entry => [entry.answer, entry.tries, entry.grade?.errors ?? null])(JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${ID}')).escolha)`);
  await ev("(() => { localStorage.clear(); return 1; })()");
  await open(address);
  await mark('escolha', 2);
  assert.deepEqual(await kept(), [2, 1, 1]);
  await ev("(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; return 1; })()");
  await mark('escolha', 1); await mark('escolha', 0);
  assert.deepEqual([(await seen('escolha')).slice(0, 3), await ev(`!${q('escolha')}.querySelector('.question-lost').hidden`)], [[50, 2, 'closed'], true]);
  assert.deepEqual(await kept(), [2, 1, 1]);
  await open(address);
  assert.deepEqual([(await seen('escolha')).slice(0, 3), await ev(`[...${q('escolha')}.querySelectorAll('input')].findIndex(input => input.checked)`), await ev(`${q('escolha')}.querySelector('.question-message').textContent`)], [[0, 1, 'open'], 2, 'Errado.']);
  // Only the new start is refused, of one question and of all of them: each one says it, and what was there comes back.
  const refuse = "(() => { for (const name of ['setItem', 'removeItem']) Storage.prototype[name] = () => { throw new DOMException('full', 'QuotaExceededError'); }; return 1; })()";
  const says = id => ev(`!${q(id)}.querySelector('.question-lost').hidden`);
  const answerOf = () => ev(`${q('calculada')}.querySelector('input[type=text]').value`);
  await open(address);
  await mark('contada', 1); await answer(3);
  const [value, wrong] = [await ev(`${q('calculada')}.querySelector('[data-parameter]').textContent`), await answerOf()];
  assert.deepEqual([await says('escolha'), await says('contada'), await says('calculada')], [false, false, false]);
  await ev(refuse);
  await press('escolha', 'Recomeçar');
  assert.deepEqual([await says('escolha'), await says('contada'), await ev(`${q('escolha')}.querySelectorAll('input:checked').length`)], [true, false, 0]);
  await press('calculada', 'Novos valores');
  assert.deepEqual([await says('calculada'), await answerOf()], [true, '']);
  await open(address);
  assert.deepEqual([await ev(`${q('escolha')}.querySelectorAll('input:checked').length`), await ev(`${q('calculada')}.querySelector('[data-parameter]').textContent`), await answerOf(), await says('escolha')], [1, value, wrong, false]);
  await ev(refuse);
  await ev("(() => { const button = document.querySelector('.lecture-bar [data-restart]'); button.click(); button.click(); return 1; })()");
  assert.deepEqual([await says('escolha'), await says('contada'), await says('calculada')], [true, true, true]);
  // A writing that works takes the notice away.
  await open(address);
  await ev("(() => { window.set = Storage.prototype.setItem; return 1; })()");
  await ev(refuse); await press('escolha', 'Recomeçar');
  assert.equal(await says('escolha'), true);
  await ev(`(() => { Storage.prototype.setItem = window.set; ${q('escolha')}.querySelectorAll('input')[1].click(); return 1; })()`);
  assert.equal(await says('escolha'), false);
  console.log('OK: Recomeçar e Novos valores também avisam quando o navegador recusa a gravação.');

  // Refused from the start.
  await ev("(() => { localStorage.clear(); return 1; })()");
  await open(address);
  await ev("(() => { localStorage.clear(); return 1; })()");
  await ev(refuse); await mark('escolha', 1); await mark('escolha', 0);
  assert.equal((await seen('escolha'))[2], 'closed');
  await open(address);
  assert.deepEqual([(await seen('escolha')).slice(0, 3), await ev(`${q('escolha')}.querySelectorAll('input:checked').length`)], [[null, 0, 'unanswered'], 0]);
  console.log('OK: resposta e nota são guardadas juntas; se o navegador recusa, a aula avisa, e ao reabrir as duas são as de antes.');

  // The teacher.
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("document.readyState === 'complete' && !!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev("(() => { const language = document.querySelector('#language'); language.value = 'pt-BR'; language.dispatchEvent(new Event('change', { bubbles: true })); window.showSaveFilePicker = undefined; window.savedFiles = []; const make = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return make.call(URL, blob); }; return 1; })()");
  const field = path => `document.querySelector('#question-fields [data-field=${JSON.stringify(path)}]')`;
  const write = (path, text) => ev(`(() => { const x = ${field(path)}; for (let d = x.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await ev("(document.querySelector('#add-question').click(), 1)");
  await wait(() => ev("document.querySelector('#question-dialog').open"), 'Janela da questão');
  assert.equal(await ev(`${field('points')}.closest('details').open`), false, 'O que é comum fica recolhido');
  await write('statement', 'Quanto é 1 + 1?'); await write('options.0.text', '2'); await write('options.1.text', '3');
  await write('points', '2,5');
  await ev("(document.querySelector('#question-use').click(), 1)");
  assert.deepEqual(await ev("[document.querySelector('#question-wrong').textContent, document.activeElement.dataset.field]"), ['O peso na nota é um número inteiro de 0 a 100.', 'points']);
  await write('points', '3'); await write('penalty', '33');
  await ev("(document.querySelector('#question-dialog').scrollTop = 1e6, 1)");
  await page.shot('nota-formulario');
  await ev("(document.querySelector('#question-use').click(), 1)");
  assert.equal(await ev("document.querySelector('#question-dialog').open"), false);
  const saved = await ev("(async () => { const count = window.savedFiles?.length ?? 0; document.querySelector('#save-lesson').click(); for (let turn = 0; turn < 100 && !(window.savedFiles?.length > count); turn++) await new Promise(done => setTimeout(done, 50)); return window.savedFiles?.at(-1)?.text(); })()");
  assert.match(saved, /<div data-penalty="33" data-question="choice"[^>]* data-weight="3"/);
  console.log('OK: peso e desconto no formulário da questão, e no arquivo salvo.');
  assert.deepEqual(page.runtimeErrors, []);
} finally { await page.close(); rmSync(folder, { recursive: true, force: true }); }
