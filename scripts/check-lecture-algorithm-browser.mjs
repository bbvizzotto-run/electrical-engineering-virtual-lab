// The exercise where the student writes a function: the field of code, the check against the function of the teacher, what a wrong answer shows, what
// stays when the lesson opens again, and the form of the teacher in the editor.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const { engine } = JSON.parse(readFileSync(new URL('../data/lecture-script-engine.json', import.meta.url), 'utf8'));
const guide = readFileSync(new URL('../docs/EEVL-LECTURE-AI.md', import.meta.url), 'utf8');
const newton = /<div data-role="question" data-question="algorithm"[^]*?\n<\/div>\n/.exec(guide)[0];
const matrix = `<div data-role="question" data-question="algorithm" data-attempts="2" data-cases="12" data-report="result" id="matriz">
<div data-part="statement"><p>Escreva <code>[V, z] = resposta(n, w)</code>.</p></div>
<ul data-part="parameters" hidden><li data-name="n" data-min="1" data-max="4" data-step="1"></li><li data-name="w" data-min="-1" data-max="1" data-step="0.5"></li></ul>
<pre data-part="script" hidden><code>function [V, z] = resposta(n, w)
  V = w*eye(n);
  z = (1:n)' + 1i*w;
end</code></pre>
<ul data-part="answers" hidden><li data-name="V"></li><li data-name="z" data-relative-tolerance="0.001"></li></ul>
<pre data-part="starter" hidden><code>function [V, z] = resposta(n, w)
  % complete
end</code></pre>
<div data-part="solution" hidden><p>Use eye(n).</p></div></div>
`;
const shown = matrix.replace('id="matriz"', 'id="mostra"').replace(' data-report="result"', '').replace(' data-attempts="2"', '');
const broken = newton.replace('id="questao-algoritmo"', 'id="quebrada"').replace('x = a;', 'x = naoExiste(a);');
const QUESTIONS = [['questao-algoritmo', newton], ['matriz', matrix], ['mostra', shown], ['quebrada', broken]];
const lesson = (lang = 'pt-BR', own = 'ef') => `<!doctype html>\n<html lang="${lang}">\n<head>\n<meta charset="utf-8">\n<title>Algoritmo</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${own.repeat(16)}" lang="${lang}">\n<h1>Algoritmo</h1>\n${
  QUESTIONS.map(([, html], index) => `<section id="slide-${index + 1}">\n<h2>Exercício</h2>\n${html}</section>`).join('\n')}\n</main>\n</body>\n</html>\n`;

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-algorithm-'));
const save = async (name, source) => {
  const file = join(folder, name);
  writeFileSync(file, await ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }] = await Promise.all(['html', 'page'].map(name => import('/assets/js/lecture/' + name + '.js')));
    return buildLecturePage(parseLectureHtml(${JSON.stringify(source)}), { engine: ${JSON.stringify(engine)} });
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
const write = (id, text) => ev(`(() => { const x = ${Q(id)}.querySelector('textarea'); x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input')); })()`);
const press = async (id, name, time) => { await ev(`[...${Q(id)}.querySelectorAll('.question-tools > button')].find(x => !x.hidden && x.textContent === ${JSON.stringify(name)}).click()`); await idle(id, time); };
const seen = id => ev(`(() => { const q = ${Q(id)}; return { message: q.querySelector('.question-message').textContent, details: [...q.querySelectorAll('.question-details:not([hidden]) > p')].map(x => x.textContent),
  buttons: [...q.querySelectorAll('.question-tools > button')].filter(x => !x.hidden).map(x => x.textContent), text: q.querySelector('textarea').value, locked: q.querySelector('textarea').readOnly, solution: !q.querySelector('.question-solution').hidden }; })()`);
const tries = id => ev(`JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${'ef'.repeat(16)}'))?.['${id}']?.tries ?? 0`);
const key = async (name, code, value, modifiers = 0, text) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: name, code, windowsVirtualKeyCode: value, modifiers, ...(type === 'keyDown' && text ? { text } : {}) }); };
const RIGHT = 'function r = resposta(valor, passos)\n  r = valor;\n  while passos > 0\n    r = r - (r^2 - valor)/(2*r);\n    passos = passos - 1;\n  end\nend';

try {
  await page.size(1280, 720);
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main[data-eevl-lecture-version]')"), 'Página de apoio');
  const [address, english] = [await save('aula.html', lesson()), await save('english.html', lesson('en', 'fe'))];
  await open(address);

  const id = 'questao-algoritmo';
  assert.deepEqual(await seen(id), { message: '', details: [], buttons: ['Conferir'], text: 'function x = resposta(a, n)\n    \nend\n', locked: false, solution: false });
  assert.equal(await ev("document.querySelectorAll('[data-role=\"question\"] > :is([data-part=\"script\"], [data-part=\"starter\"], [data-part=\"parameters\"])').length"), 0);
  // As a person writes: Tab indents, Enter keeps the indentation, and Esc lets Tab go to the button.
  await ev(`(() => { const x = ${Q(id)}.querySelector('textarea'); x.focus(); x.setSelectionRange(x.value.indexOf('\\n    ') + 5, x.value.indexOf('\\n    ') + 5); })()`);
  await cdp('Input.insertText', { text: 'x = a;' });
  await key('Enter', 'Enter', 13, 0, '\r');
  await key('Tab', 'Tab', 9);
  await cdp('Input.insertText', { text: "y = 'texto'; % nota" });
  assert.equal((await seen(id)).text, "function x = resposta(a, n)\n    x = a;\n        y = 'texto'; % nota\nend\n");
  assert.deepEqual(await ev(`[...${Q(id)}.querySelectorAll('.question-code [class^="tok-"]')].map(x => x.className + ' ' + x.textContent)`), ['tok-keyword function', "tok-string 'texto'", 'tok-comment % nota', 'tok-keyword end']);
  assert.equal(await ev(`${Q(id)}.querySelector('.question-lines').textContent`), '1\n2\n3\n4\n5');
  // The field is exactly over its colors.
  assert.ok(await ev(`(() => { const [a, b] = ['pre', 'textarea'].map(x => ${Q(id)}.querySelector('.question-code ' + x)); const [p, q] = [a, b].map(x => x.getBoundingClientRect()), [s, t] = [a, b].map(x => getComputedStyle(x)); return Math.abs(p.width - q.width) < 1 && Math.abs(p.height - q.height) < 1 && s.font === t.font && s.padding === t.padding && s.lineHeight === t.lineHeight; })()`));
  await key('Escape', 'Escape', 27);
  await key('Tab', 'Tab', 9);
  assert.equal(await ev('document.activeElement.className'), 'question-check');
  await page.shot('campo');

  // What is not a function yet takes no attempt.
  await write(id, 'function x = resposta(a, n)\n  x = (a;\nend');
  await press(id, 'Conferir');
  assert.match((await seen(id)).message, /^Linha 2: /);
  await write(id, 'function x = resposta(a)\n  x = a;\nend');
  await press(id, 'Conferir');
  assert.equal((await seen(id)).message, 'A função resposta precisa ter estas entradas: a, n.');
  await write(id, ' \n');
  await press(id, 'Conferir');
  assert.equal((await seen(id)).message, 'Escreva a função antes de conferir.');
  assert.equal(await tries(id), 0);
  // Wrong only where there is a step.
  await write(id, 'function x = resposta(a, n)\n  x = a;\nend');
  await press(id, 'Conferir');
  assert.deepEqual([(await seen(id)).message, (await seen(id)).details], ['Errado.', ['x: a sua função deu 100; o esperado é 10.', 'Caso que falhou: a = 100; n = 8.']]);
  await page.shot('errado');
  await write(id, 'function x = resposta(a, n)\n  v = [1 2];\n  x = v(5);\nend');
  await press(id, 'Conferir');
  assert.match((await seen(id)).details[0], /^A sua função parou com erro\. Linha 3: .*fora dos limites/);
  await write(id, 'function x = resposta(a, n)\n  x = a;\n  while n > 0\n  end\nend');
  await press(id, 'Conferir', 9000);
  assert.deepEqual((await seen(id)).details, ['A sua função demorou demais e foi interrompida.', 'Caso que falhou: a = 100; n = 8.']);
  assert.equal(await tries(id), 3);
  await write(id, RIGHT);
  await press(id, 'Conferir');
  assert.deepEqual(await seen(id), { message: 'Certo. Casos testados: 20.', details: [], buttons: ['Recomeçar'], text: RIGHT, locked: true, solution: false });
  await open(address);
  await idle(id);
  assert.deepEqual([(await seen(id)).message, (await seen(id)).text, await tries(id)], ['Certo. Casos testados: 20.', RIGHT, 4]);
  await page.shot('certo');
  // The second click erases what was written.
  await ev(`[...${Q(id)}.querySelectorAll('.question-tools > button')].find(x => x.textContent === 'Recomeçar').click()`);
  assert.equal((await seen(id)).text, RIGHT);
  await ev(`[...${Q(id)}.querySelectorAll('.question-tools > button')].find(x => x.textContent === 'Apagar as respostas?').click()`);
  assert.equal((await seen(id)).text, 'function x = resposta(a, n)\n    \nend\n');
  console.log('OK: o aluno escreve a função com cores e recuo, vê a linha do erro ou o caso que falhou, e a resposta certa fica guardada.');

  // Written again while the check runs: the old text takes no attempt.
  await write(id, 'function x = resposta(a, n)\n  while true\n  end\nend');
  await ev(`${Q(id)}.querySelector('.question-check').click()`);
  await sleep(600);
  assert.equal((await seen(id)).message, 'Testando a sua função…');
  await write(id, RIGHT);
  assert.deepEqual([(await seen(id)).message, await tries(id), await ev(`${Q(id)}.getAttribute('aria-busy')`)], ['', 0, 'false']);
  await press(id, 'Conferir');
  assert.deepEqual([(await seen(id)).message, await tries(id)], ['Certo. Casos testados: 20.', 1]);

  await go('matriz');
  assert.equal((await seen('matriz')).text, 'function [V, z] = resposta(n, w)\n  % complete\nend');
  await write('matriz', 'function [V, z] = resposta(n, w)\n  V = w*eye(n);\n  z = (1:n) + 1i*w;\nend');
  await press('matriz', 'Conferir');
  assert.deepEqual([(await seen('matriz')).message, (await seen('matriz')).details], ['Errado. Tentativas restantes: 1.', []]);
  // The same function again is not another attempt.
  await press('matriz', 'Conferir');
  assert.equal((await seen('matriz')).message, 'Errado. Tentativas restantes: 1.');
  await write('matriz', 'function [V, z] = resposta(n, w)\n  V = w*eye(n);\n  z = (1:n) + 2i*w;\nend');
  await press('matriz', 'Conferir');
  assert.deepEqual([(await seen('matriz')).message, (await seen('matriz')).locked, (await seen('matriz')).solution], ['Errado. As tentativas acabaram.', true, true]);
  await go('mostra');
  await write('mostra', 'function [V, z] = resposta(n, w)\n  V = w*eye(n);\n  z = (1:n) + 1i*w;\nend');
  await press('mostra', 'Conferir');
  assert.deepEqual((await seen('mostra')).details, ['z: a sua saída é 1 × 4; a esperada é 4 × 1 (linhas × colunas). Confira se falta uma transposta.', 'Caso que falhou: n = 4; w = 1.']);
  await write('mostra', "function [V, z] = resposta(n, w)\n  V = w*eye(n);\n  z = (1:n)' - 1i*w;\nend");
  await press('mostra', 'Conferir');
  assert.deepEqual((await seen('mostra')).details, ['z: a sua função deu 1 + 1i; o esperado é 1 − 1i.', 'Caso que falhou: n = 1; w = -1.']);
  await page.shot('complexo');
  await go('quebrada');
  await write('quebrada', RIGHT);
  await press('quebrada', 'Conferir');
  assert.deepEqual([(await seen('quebrada')).message, await tries('quebrada')], ['O script desta questão falhou. Avise o professor.', 0]);
  await open(english);
  await write(id, 'function x = resposta(a, n)\n  x = a;\nend');
  await press(id, 'Check');
  assert.match((await seen(id)).details[0], /^x: your function gave 100; the expected value is 10\.$/);
  // NaN is not zero, also in what the message shows.
  await write(id, 'function x = resposta(a, n)\n  x = complex(a, NaN);\nend');
  await press(id, 'Check');
  assert.deepEqual((await seen(id)).details, ['x: your function gave 1 + NaNi; the expected value is 1 + 0i.', 'Case that failed: a = 1; n = 0.']);
  console.log('OK: dimensões, complexos e tentativas; o professor escolhe não mostrar o caso; um script dele com erro não conta contra o aluno.');

  await open(address);
  await page.size(390, 844, true);
  await ev("document.querySelector('.lecture-bar [data-mode]').click()");
  await sleep(300);
  assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'));
  await ev(`${Q('matriz')}.scrollIntoView()`);
  await page.shot('leitura-celular');
  await page.size(1280, 800);

  // The teacher.
  const D = "document.querySelector('#question-dialog')";
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("!!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { window.savedFiles = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return create.call(URL, blob); }; const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change'));
    [...document.querySelectorAll('button')].find(x => /Adicionar questão/.test(x.textContent + x.title + (x.getAttribute('aria-label') ?? ''))).click(); })()`);
  await wait(() => ev(`${D}.open`), 'Questão nova');
  const type = (field, text) => ev(`(() => { const x = ${D}.querySelector('[data-field="${field}"]'); x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event(x.localName === 'select' ? 'change' : 'input', { bubbles: true })); })()`);
  await ev("(() => { const x = document.querySelector('#question-kind'); x.value = 'algorithm'; x.dispatchEvent(new Event('change')); })()");
  assert.deepEqual(await ev(`[${D}.querySelectorAll('[data-action="put"]').length, ${D}.querySelector('[data-field="script"]').value, ${D}.querySelector('[data-field="cases"]').value, ${D}.querySelectorAll('[data-field^="fields."]').length]`), [0, 'function y = resposta(x)\n  y = 2*x;\nend\n', '10', 2]);
  await type('statement', 'Escreva a função que soma os números de 1 a n.');
  await type('parameters.0.name', 'n');
  assert.match(await ev(`${D}.querySelector('[data-field="script"]').value`), /resposta\(n\)/);
  await type('script', "function [s, v] = resposta(n)\n  s = sum(1:n);\n  v = 'texto';\nend");
  await ev(`${D}.querySelector('[data-action="add"]') && [...${D}.querySelectorAll('button')].find(x => x.textContent === '+ Saída').click()`);
  await type('cases', '5');
  await ev("document.querySelector('#question-use').click()");
  await wait(() => ev("/não deu números em todas as saídas/.test(document.querySelector('#question-wrong').textContent)"), 'Aviso do script', 20000);
  await type('script', 'function [s, v] = resposta(n)\n  s = sum(1:n);\n  v = cumsum(1:n);\nend');
  await type('starter', 'function [s, v] = resposta(n)\n  % seu código\nend');
  await wait(() => ev("/seu código/.test(document.querySelector('#question-preview textarea')?.value)"), 'Prévia', 10000);
  // The preview answers as in the lesson, in its language.
  await ev("(() => { const x = document.querySelector('#question-preview textarea'); x.value = 'function [s, v] = resposta(n)\\n  s = n*(n + 1)/2;\\n  v = (1:n).*(2:n+1)/2;\\nend'; x.dispatchEvent(new Event('input')); document.querySelector('#question-preview .question-check').click(); })()");
  await wait(() => ev("/^(Certo\\. Casos testados|Right\\. Cases tested): 5\\.$/.test(document.querySelector('#question-preview .question-message').textContent)"), 'Conferir na prévia', 10000);
  await page.shot('formulario');
  await ev("document.querySelector('#question-use').click()");
  await wait(() => ev(`!${D}.open`), 'Usar', 20000);
  await wait(() => ev("!!document.querySelector('#sheet [data-question=\"algorithm\"] textarea')"), 'No slide');
  await page.shot('editor');
  await ev("document.querySelector('#save-lesson').click()");
  await wait(() => ev('window.savedFiles.length === 1'), 'Salvar');
  const saved = await ev('window.savedFiles[0].text()');
  assert.match(saved, /<div data-cases="5" data-question="algorithm" data-role="question"/);
  assert.match(saved, /<li data-name="s" data-relative-tolerance="0\.02"><\/li>\s*<li data-name="v" data-relative-tolerance="0\.02"><\/li>/);
  assert.ok(saved.includes('<pre data-part="starter" hidden><code>function [s, v] = resposta(n)\n  % seu código\nend</code></pre>') && saved.includes(engine));
  console.log('OK: o professor cria o exercício no formulário, com prévia que responde, e o script é testado antes de entrar.');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  rmSync(folder, { recursive: true, force: true });
  await page.close();
}
