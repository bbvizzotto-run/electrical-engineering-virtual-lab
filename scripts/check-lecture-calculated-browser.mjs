// Questions with a script in the saved lesson, opened from the computer: the values of each student, the key that the script gives, other
// values, what stays when the lesson opens again, scripts that fail, and the presentation of the editor.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const { engine } = JSON.parse(readFileSync(new URL('../data/lecture-script-engine.json', import.meta.url), 'utf8'));
const guide = readFileSync(new URL('../docs/EEVL-LECTURE-AI.md', import.meta.url), 'utf8');
const example = type => new RegExp(`<div data-role="question" data-question="${type}"[^]*?\\n</div>\\n`).exec(guide)[0];
const extra = '<div data-part="hint" hidden><p>Com C = <span data-parameter="C"></span> nF, converta para farad.</p></div><div data-part="solution" hidden><p>Use 1/(2πRC).</p></div></div>\n';
const calculated = example('calculated').replace(/<\/div>\n$/, () => extra);
const choice = example('calculated-choice');
const variant = (id, html, change) => change(html).replace(/id="questao-[^"]*"/, `id="${id}"`);
const QUESTIONS = [
  ['questao-calculada', calculated],
  ['questao-calculada-escolha', choice],
  ['laco', variant('laco', calculated, html => html.replace('  fc = 1', '  while true\n  end\n  fc = 1'))],
  ['sintaxe', variant('sintaxe', choice, html => html.replace('certa = 12*', 'certa = 12*(('))],
  // One option can be the same as the right one: with R1 equal to R2 the seed goes ahead.
  ['sorteio', variant('sorteio', calculated, html => html.replace('fc = 1/', 'fc = rand + 1/'))],
  ['iguais', variant('iguais', choice, html => html.replaceAll('data-min="150" data-max="950"', 'data-min="100" data-max="200"').replaceAll('data-max="900"', 'data-max="200"'))],
  ['uma', variant('uma', calculated, html => html.replace(/data-question="calculated"/, '$& data-attempts="1"'))],
  ['duas', variant('duas', calculated, html => html.replace('function fc = resposta(R, C)', 'function [fc, tau] = resposta(R, C)\n  tau = R*C*1e-9;')
    .replace('</ul>\n<div data-part="hint"', '</ul>\n<div data-part="hint"').replace(/(<p>Frequência de corte<\/p><\/li>)/, '$1\n    <li data-name="tau" data-relative-tolerance="0.02" data-units="s ms=1000"><p>Constante de tempo</p></li>'))],
];
const lesson = (lang = 'pt-BR', own = 'cd') => `<!doctype html>\n<html lang="${lang}">\n<head>\n<meta charset="utf-8">\n<title>Calculadas</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${own.repeat(16)}" lang="${lang}">\n<h1>Calculadas</h1>\n${
  QUESTIONS.map(([, html], index) => `<section id="slide-${index + 1}">\n<h2>Questão</h2>\n${html}</section>`).join('\n')}\n</main>\n</body>\n</html>\n`;

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-calculated-'));
const save = async (name, source, own = engine) => {
  const file = join(folder, name);
  writeFileSync(file, await ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }] = await Promise.all(['html', 'page'].map(name => import('/assets/js/lecture/' + name + '.js')));
    return buildLecturePage(parseLectureHtml(${JSON.stringify(source)}), { engine: ${JSON.stringify(own)} });
  })()`));
  return pathToFileURL(file).href;
};
const open = async address => {
  await cdp('Page.navigate', { url: 'about:blank' });
  await wait(() => ev("location.href === 'about:blank'"), 'Página vazia');
  await cdp('Page.navigate', { url: address });
  await wait(() => ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula salva');
};
const Q = id => `document.getElementById('${id}')`;
const go = id => ev(`location.hash = 'slide-${QUESTIONS.findIndex(([own]) => own === id) + 1}'`).then(() => wait(() => ev(`${Q(id)}.getClientRects().length > 0`), id));
const idle = (id, time) => wait(() => ev(`${Q(id)}.getAttribute('aria-busy') === 'false'`), `Conta de ${id}`, time);
const press = async (id, name, time) => {
  await ev(`[...${Q(id)}.querySelectorAll('.question-tools > button')].find(x => !x.hidden && x.textContent === ${JSON.stringify(name)}).click()`);
  await idle(id, time);
};
const write = (id, text, at = 0) => ev(`(() => { const x = ${Q(id)}.querySelectorAll('input[type="text"]')[${at}]; x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input')); })()`);
const values = id => ev(`[...${Q(id)}.querySelectorAll('[data-part="statement"] [data-parameter]')].map(x => Number(x.textContent.replace(',', '.')))`);
const seen = id => ev(`(() => { const q = ${Q(id)}; return { message: q.querySelector('.question-message').textContent, marks: [...q.querySelectorAll('.question-mark:not([hidden])')].map(x => x.dataset.state),
  buttons: [...q.querySelectorAll('.question-tools > button')].filter(x => !x.hidden).map(x => x.textContent), solution: q.querySelector('.question-solution').hidden ? null : q.querySelector('.question-solution').innerText.replace(/\\s+/g, ' '),
  hints: [...q.querySelectorAll('[data-part="hint"]')].filter(x => !x.hidden).map(x => x.innerText.replace(/\\s+/g, ' ')), options: [...q.querySelectorAll('.question-options .question-body')].map(x => x.textContent) }; })()`);
const local = value => String(Number(value.toPrecision(5))).replace('.', ',');
const cutoff = ([R, C]) => 1 / (2 * Math.PI * R * C * 1e-9);

try {
  await page.size(1280, 720);
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main[data-eevl-lecture-version]')"), 'Página de apoio');
  const address = await save('aula.html', lesson());
  const bare = await save('sem-motor.html', lesson('pt-BR', 'ab'), '');
  const english = await save('english.html', lesson('en', 'ef'));
  await open(address);

  const id = 'questao-calculada';
  const first = await values(id);
  assert.ok(first[0] >= 100 && first[0] <= 1000 && first[0] % 100 === 0 && first[1] >= 10 && first[1] <= 220 && first[1] % 10 === 0, String(first));
  assert.equal(await ev(`${Q(id)}.querySelectorAll('[data-part="parameters"], [data-part="script"], [data-part="answers"]').length`), 0);
  assert.deepEqual((await seen(id)).buttons, ['Conferir', 'Ver solução', 'Novos valores']);
  await press(id, 'Conferir');
  assert.equal((await seen(id)).message, 'Responda antes de conferir.');
  await write(id, '1');
  await press(id, 'Conferir');
  const wrong = await seen(id);
  assert.deepEqual([wrong.message, wrong.marks, wrong.solution], ['Errado.', ['incorrect'], null]);
  assert.deepEqual(wrong.hints, [`Pista Com C = ${first[1]} nF, converta para farad.`]);
  await write(id, local(cutoff(first)));
  await press(id, 'Conferir');
  assert.deepEqual([(await seen(id)).message, (await seen(id)).marks], ['Certo.', ['correct']]);
  await page.shot('calculada-certa');
  // The same values, answer and marks when the lesson opens again.
  await open(address);
  await idle(id);
  assert.deepEqual([await values(id), (await seen(id)).message, (await seen(id)).marks], [first, 'Certo.', ['correct']]);
  await press(id, 'Novos valores');
  const second = await values(id);
  assert.notDeepEqual(second, first);
  assert.deepEqual([(await seen(id)).message, await ev(`${Q(id)}.querySelector('input').value`)], ['', '']);
  // In kHz, and then the solution, with the key of these values.
  await ev(`(() => { const x = ${Q(id)}.querySelector('select'); x.value = '1'; x.dispatchEvent(new Event('change')); })()`);
  await write(id, local(cutoff(second) / 1000));
  await press(id, 'Conferir');
  assert.equal((await seen(id)).message, 'Certo.');
  await press(id, 'Novos valores');
  const third = await values(id);
  await press(id, 'Ver solução');
  const { solution, message } = await seen(id);
  const [, digits] = /Resposta certa: ([\d,]+) Hz Use/.exec(solution);
  assert.ok(Math.abs(Number(digits.replace(',', '.')) / cutoff(third) - 1) < .002, `${solution} ${cutoff(third)}`);
  assert.equal(message, 'Solução aberta. Use “Novos valores” para tentar de novo.');
  await page.shot('calculada-solucao');
  console.log('OK: a questão calculada mostra valores sorteados, confere em Hz e kHz, guarda a variante e dá outra.');

  const pick = 'questao-calculada-escolha';
  await go(pick);
  await idle(pick);
  const [R1, R2] = await values(pick);
  const texts = [12 * R2 / (R1 + R2), 12 * R1 / (R1 + R2), 12 * R2 / R1].map(value => `${value.toFixed(Math.max(0, 2 - Math.floor(Math.log10(value)))).replace('.', ',')} V`);
  const { options } = await seen(pick);
  assert.deepEqual([...options].sort(), [...texts].sort());
  const mark = index => ev(`${Q(pick)}.querySelectorAll('input[type=radio]')[${index}].click()`);
  await mark(options.findIndex(text => text !== texts[0]));
  await press(pick, 'Conferir');
  assert.deepEqual([(await seen(pick)).message, (await seen(pick)).marks], ['Errado.', ['incorrect']]);
  await mark(options.indexOf(texts[0]));
  await press(pick, 'Conferir');
  assert.deepEqual([(await seen(pick)).message, (await seen(pick)).marks], ['Certo.', ['correct']]);
  await page.shot('escolha-calculada');
  await open(address);
  await go(pick);
  await idle(pick);
  assert.deepEqual([(await seen(pick)).options, (await seen(pick)).message, (await seen(pick)).marks], [options, 'Certo.', ['correct']]);
  await press(pick, 'Novos valores');
  assert.equal((await seen(pick)).options.length, 3);
  assert.deepEqual([(await seen(pick)).message, await ev(`${Q(pick)}.querySelectorAll(':checked').length`)], ['', 0]);
  console.log('OK: a múltipla escolha calculada mostra a certa e as erradas do script, em ordem sorteada, e volta igual.');

  await go('iguais');
  await idle('iguais');
  for (let turn = 0; turn < 6; turn += 1) {
    const { options } = await seen('iguais');
    assert.equal(new Set(options).size, 3, options.join());
    const [one, two] = await values('iguais');
    assert.ok(options.includes(`${(12 * two / (one + two)).toFixed(2).replace('.', ',')} V`));
    await press('iguais', 'Novos valores');
  }
  await go('duas');
  const pair = await values('duas');
  await write('duas', local(cutoff(pair)));
  await write('duas', '5', 1);
  await press('duas', 'Conferir');
  assert.deepEqual([(await seen('duas')).message, (await seen('duas')).marks], ['Parcialmente certo.', ['correct', 'incorrect']]);
  await page.shot('duas-respostas');
  await press('duas', 'Ver solução');
  assert.match((await seen('duas')).solution, /Frequência de corte: [\d,]+ Hz Constante de tempo: [\d,]+(?: × 10\^-?\d+)? s/);
  console.log('OK: alternativas iguais trocam de valores, e uma questão com duas respostas dá parcialmente certo.');

  // A script that fails takes no attempt, and the page goes on.
  await go('sintaxe');
  await idle('sintaxe');
  assert.deepEqual([(await seen('sintaxe')).message, (await seen('sintaxe')).buttons, (await seen('sintaxe')).options], ['O script desta questão falhou. Avise o professor.', ['Novos valores'], []]);
  await go('laco');
  await write('laco', '1');
  const started = Date.now();
  await ev(`${Q('laco')}.querySelector('.question-check').click()`);
  await sleep(700);
  assert.equal((await seen('laco')).message, 'Calculando…');
  await idle('laco', 6000);
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual([(await seen('laco')).message, (await seen('laco')).marks], ['O script desta questão falhou. Avise o professor.', []]);
  assert.equal(await ev(`JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${'cd'.repeat(16)}')).laco.tries`), 0);
  await go('sorteio');
  await write('sorteio', '1');
  await press('sorteio', 'Conferir');
  assert.equal((await seen('sorteio')).message, 'O script desta questão falhou. Avise o professor.');
  // The values change while the script runs: what it gave before does not count.
  await go('laco');
  await ev(`${Q('laco')}.querySelector('.question-check').click()`);
  await press('laco', 'Novos valores');
  assert.deepEqual([(await seen('laco')).message, (await seen('laco')).buttons], ['', ['Conferir', 'Ver solução', 'Novos valores']]);
  console.log('OK: um script com erro ou sem fim avisa, sem gastar tentativa nem travar a aula.');

  // The key takes long, and the student changes the answer: the only attempt is for the next click, and not for what is half written.
  await go('uma');
  const once = await values('uma');
  await ev("(() => { const send = Worker.prototype.postMessage; Worker.prototype.postMessage = function (...given) { setTimeout(() => send.apply(this, given), 700); }; })()");
  const tries = () => ev(`JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${'cd'.repeat(16)}')).uma.tries`);
  const click = () => ev(`${Q('uma')}.querySelector('.question-check').click()`);
  const off = () => ev(`${Q('uma')}.querySelector('.question-check').disabled`);
  await write('uma', '5');
  await click();
  assert.equal(await off(), true);
  await sleep(400);
  assert.equal((await seen('uma')).message, 'Calculando…');
  await write('uma', '1');
  assert.deepEqual([(await seen('uma')).message, await off(), await ev(`${Q('uma')}.getAttribute('aria-busy')`)], ['', false, 'true']);
  await idle('uma', 6000);
  assert.deepEqual([(await seen('uma')).message, (await seen('uma')).marks, await tries(), await ev(`${Q('uma')}.querySelector('input').disabled`)], ['', [], 0, false]);
  // Asked again while the key is still not there: it is the new answer that counts.
  await press('uma', 'Novos valores');
  const later = await values('uma');
  assert.notDeepEqual(later, once);
  await write('uma', '5');
  await click();
  await write('uma', local(cutoff(later)));
  await click();
  assert.deepEqual([(await seen('uma')).message, await off()], ['Calculando…', true]);
  await idle('uma', 6000);
  assert.deepEqual([(await seen('uma')).message, (await seen('uma')).marks, await tries()], ['Certo.', ['correct'], 1]);
  console.log('OK: mudar a resposta durante o cálculo cancela a conferência, sem gastar a tentativa.');
  await open(address);

  await open(bare);
  await write(id, '1');
  await press(id, 'Conferir');
  assert.equal((await seen(id)).message, 'Esta questão não pode ser conferida neste navegador ou página.');
  await open(english);
  assert.deepEqual((await seen(id)).buttons, ['Check', 'Show solution', 'New values']);
  await go(pick);
  await idle(pick);
  assert.match((await seen(pick)).options[0], /^\d+(\.\d+)? V$/);
  console.log('OK: sem o motor, a questão diz que não pode ser conferida; em inglês, o ponto é o decimal.');

  // On a phone, in the reading.
  await open(address);
  await page.size(390, 844, true);
  await ev("document.querySelector('.lecture-bar [data-mode]').click()");
  await sleep(300);
  assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'));
  await ev(`${Q('duas')}.scrollIntoView()`);
  await page.shot('leitura-celular');
  await page.size(1280, 720);

  // The editor: shown, presented and saved with the engine.
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("!!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(lesson())}], 'aula.html', { type: 'text/html' })); const x = document.querySelector('input[type=file][accept*="html"]'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
  await wait(() => ev("!!document.querySelector('#sheet [data-question=\"calculated\"]')"), 'Questão no editor');
  assert.equal(await ev("getComputedStyle(document.querySelector('#sheet [data-parameter=\"R\"]'), '::before').content"), '"R"');
  await ev("(() => { const b = document.querySelector('#sheet [data-question]').getBoundingClientRect(); window.at = { x: b.x + 20, y: b.y + 10 }; })()");
  const at = await ev('window.at');
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
  await wait(() => ev("/Editar questão|Edit question/.test(document.querySelector('#object-properties').textContent)"), 'Painel');
  await page.shot('editor');
  await ev("document.querySelector('#present').click()");
  const D = "document.querySelector('#presentation iframe').contentDocument";
  await wait(() => ev(`!!${D}?.querySelector('.question-check')`), 'Apresentação');
  const shown = await ev(`[...${D}.querySelectorAll('#${id} [data-part="statement"] [data-parameter]')].map(x => Number(x.textContent))`);
  await ev(`(() => { const x = ${D}.querySelector('#${id} input'); x.value = ${JSON.stringify(local(cutoff(shown)))}; x.dispatchEvent(new Event('input')); ${D}.querySelector('#${id} .question-check').click(); })()`);
  await wait(() => ev(`${D}.querySelector('#${id} .question-message').textContent === 'Certo.'`), 'Conferir ao apresentar');
  await ev("document.querySelector('#presentation').close?.()");
  await ev(`(() => { window.savedFiles = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return create.call(URL, blob); }; })()`);
  await ev("document.querySelector('#save-lesson').click()");
  await wait(() => ev('window.savedFiles.length === 1'), 'Salvar');
  const saved = await ev('window.savedFiles[0].text()');
  assert.ok(saved.includes(`<template data-eevl-lecture-engine>${engine}</template>`) && saved.includes('worker-src blob:'));
  console.log(`OK: o editor mostra, apresenta e salva a aula com o motor (${Math.round(saved.length / 1000)} KB).`);
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  rmSync(folder, { recursive: true, force: true });
  await page.close();
}
