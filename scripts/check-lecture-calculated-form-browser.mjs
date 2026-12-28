// The window of the editor for the questions with a script: values, script, answers, preview, the test before it is saved, and "Conferir aula".
import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp } = page;
const js = JSON.stringify;
const F = path => `document.querySelector('#question-fields [data-field=${js(path)}]')`;
const click = selector => ev(`document.querySelector(${js(selector)}).click()`);
const type = async (path, text) => {
  await ev(`(() => { const x = ${F(path)}; for (let d = x.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; x.focus(); x.select(); })()`);
  if (text) await cdp('Input.insertText', { text });
  else await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
};
const add = place => ev(`[...document.querySelectorAll('#question-fields [data-action="add"]')].find(x => x.textContent === ${js(place)}).click()`);
const kind = value => ev(`(() => { const x = document.querySelector('#question-kind'); x.value = ${js(value)}; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const isOpen = () => ev("document.querySelector('#question-dialog').open");
const value = path => ev(`${F(path)}.value`);
const wrong = () => ev("document.querySelector('#question-wrong').textContent");
const note = () => ev("document.querySelector('#question-note').textContent");
const button = () => ev("[document.querySelector('#question-use').textContent, document.querySelector('#question-use').disabled]");
const P = "document.querySelector('#question-preview [data-question]')";
const preview = condition => wait(() => ev(`!!${P} && !document.querySelector('#question-preview').hasAttribute('data-old') && (${condition})`), `Prévia: ${condition}`);
/** Saves the question, and waits for the test of its script. Returns what the window says, or '' when it closed. */
const use = async () => {
  await click('#question-use');
  await wait(async () => !await isOpen() || !(await button())[1], 'Teste do script', 8000);
  return await isOpen() ? wrong() : '';
};
const saved = async () => {
  const count = await ev('window.savedFiles.length');
  await click('#save-lesson');
  await wait(() => ev(`window.savedFiles.length > ${count}`), 'Salvar');
  return ev(`(async () => { const { parseLectureHtml } = await import('/assets/js/lecture/html.js'); const m = parseLectureHtml(await window.savedFiles.at(-1).text()); return m.slides.flatMap(({ objects }) => objects).filter(({ content }) => content.attrs['data-question']).map(({ content }) => content); })()`);
};
const start = async (lang = 'pt-BR') => {
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("document.readyState === 'complete' && !!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { window.confirm = () => true; window.savedFiles = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return create.call(URL, blob); };
    const x = document.querySelector('#language'); x.value = ${js(lang)}; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('#new-lesson');
};

try {
  await page.size(1366, 860);
  await start();
  await click('#add-question');
  await wait(isOpen, 'Janela');
  await kind('calculated');
  // A new one has an example that works, and says what is missing.
  assert.equal(await value('script'), 'function y = resposta(x)\n  y = 2*x;\nend\n');
  await type('statement', 'Calcule a frequência de corte com R = ');
  await wait(async () => /mostrar o valor de x/.test(await note()), 'Aviso do parâmetro');
  await type('parameters.0.name', 'R');
  await type('parameters.0.min', '100');
  await type('parameters.0.max', '1000');
  await type('parameters.0.step', '100');
  await add('+ Parâmetro');
  await type('parameters.1.name', 'C');
  await type('parameters.1.min', '10');
  await type('parameters.1.max', '220');
  await type('parameters.1.step', '10');
  assert.equal(await value('script'), 'function y = resposta(R, C)\n  y = 2*x;\nend\n');
  // The buttons put the value where the text field had its caret.
  await ev(`(() => { const x = ${F('statement')}; x.focus(); x.setSelectionRange(x.value.length, x.value.length); })()`);
  await ev("document.querySelectorAll('#question-fields [data-action=\"put\"]')[0].click()");
  await cdp('Input.insertText', { text: ' Ω e C = ' });
  await ev("document.querySelectorAll('#question-fields [data-action=\"put\"]')[1].click()");
  await cdp('Input.insertText', { text: ' nF.' });
  assert.equal(await value('statement'), 'Calcule a frequência de corte com R = {R} Ω e C = {C} nF.');
  // The example still uses x: the line is said while the teacher writes, and the preview waits.
  await wait(async () => /^Linha 2: .*'x'/.test(await note()), 'Erro com a linha');
  assert.equal(await ev("document.querySelector('#question-preview').hasAttribute('data-old')"), true);
  await page.shot('form-erro');
  assert.match(await use(), /^Linha 2: Função ou variável 'x' não definida\.$/);
  assert.deepEqual(await ev(`[document.activeElement.dataset.field, document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd), document.activeElement.getAttribute('aria-invalid')]`), ['script', '  y = 2*x;', 'true']);
  assert.deepEqual(await button(), ['Salvar assim mesmo', false]);
  await type('script', 'function fc = resposta(R, C)\n  fc = 1/(2*pi*R*C*1e-9);\nend');
  assert.deepEqual([await button(), await wrong()], [['Inserir', false], '']);
  await type('fields.0.units.main', 'Hz');
  await add('+ Outra unidade aceita');
  await type('fields.0.units.others.0.name', 'kHz');
  await type('fields.0.units.others.0.value', '1000');
  await type('solution', 'Use $f_c = 1/(2\\pi RC)$, com R = {R} Ω.');
  await preview(`${P}.querySelectorAll('select option').length >= 2 && /^\\d+$/.test(${P}.querySelector('[data-parameter="R"]').textContent)`);
  // The teacher answers as the student does.
  await ev(`(() => { const [r, c] = [...${P}.querySelectorAll('[data-part="statement"] [data-parameter]')].map(x => Number(x.textContent)); const x = ${P}.querySelector('input'); x.value = String(1/(2*Math.PI*r*c*1e-9)).slice(0, 7).replace('.', ','); x.dispatchEvent(new Event('input')); ${P}.querySelector('.question-check').click(); })()`);
  await wait(() => ev(`${P}.querySelector('.question-message').textContent === 'Certo.'`), 'Resposta na prévia');
  await page.shot('form-calculada');
  assert.equal(await use(), '');
  const [first] = await saved();
  assert.deepEqual(first.children.map(({ attrs }) => attrs['data-part']), ['statement', 'parameters', 'script', 'answers', 'solution']);
  assert.deepEqual(first.children[3].children[0].attrs, { 'data-name': 'fc', 'data-relative-tolerance': '0.02', 'data-units': 'Hz kHz=0.001' });
  assert.deepEqual(first.children[1].children.map(({ attrs }) => Object.values(attrs).join(' ')).length, 2);
  console.log('OK: a questão calculada nasce no formulário, com valores, script, unidades e prévia.');

  // Opened again: the same, and a parameter with a new name goes to the first line of the script.
  const reopen = async () => {
    const at = await ev("(() => { const b = document.querySelector('#sheet [data-question]').getBoundingClientRect(); return { x: b.x + 20, y: b.y + 10 }; })()");
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount, buttons: type === 'mousePressed' ? 1 : 0 });
    await wait(isOpen, 'Abrir de novo');
  };
  await reopen();
  assert.deepEqual([await value('parameters.1.max'), await value('fields.0.percent'), await value('fields.0.units.others.0.value')], ['220', '2', '1000']);
  await type('parameters.1.name', 'Cap');
  assert.match(await value('script'), /^function fc = resposta\(R, Cap\)\n {2}fc = 1\/\(2\*pi\*R\*C\*/);
  assert.equal(await use(), 'O enunciado precisa mostrar o valor de Cap. Use “Pôr no texto”.');
  await type('parameters.1.name', 'C');
  // A value that cannot be an answer, in only one of the sets.
  await type('script', 'function fc = resposta(R, C)\n  fc = 1/(R - 300)*(C + 1);\nend');
  assert.match(await use(), /^O script não deu um número real e finito para cada resposta\. R = 300; C = \d+$/);
  await page.shot('form-valor');
  // A loop that does not end: the window waits, and writing again stops the test.
  await type('script', 'function fc = resposta(R, C)\n  fc = 1;\n  while true\n  end\nend');
  await click('#question-use');
  assert.deepEqual([await button(), await note()], [['Salvar questão', true], 'Testando o script com até 200 conjuntos de valores…']);
  await type('fields.0.percent', '5');
  assert.deepEqual(await button(), ['Salvar questão', false]);
  assert.match(await use(), /^O script demorou demais\. R = \d+; C = \d+$/);
  // The teacher can keep it, and Conferir aula says so.
  assert.equal(await use(), '');
  await click('#check-lesson');
  await wait(() => ev("document.querySelector('#check-dialog').open"), 'Conferir aula', 12000);
  assert.match(await ev("document.querySelector('#check-report').textContent"), /questão com um script que não funciona: O script demorou demais\. R = \d+; C = \d+/);
  await click('#check-close');
  await reopen();
  await click('#question-cancel');
  assert.equal(await isOpen(), false);
  console.log('OK: 200 conjuntos de valores antes de salvar, com a linha ou os valores do erro, e o mesmo aviso em Conferir aula.');

  // With changes that are not saved, the browser asks before it leaves the page.
  await saved();
  await start('en');
  await click('#add-question');
  await wait(isOpen, 'Janela');
  await kind('calculated');
  await kind('calculated-choice');
  const template = await value('script');
  assert.match(template, /^function \[(right, wrong|certa, erradas)\] = resposta\(x\)/);
  await type('statement', 'Which one is twice {x}?');
  await type('unit', 'V');
  await type('digits', '2');
  await preview(`${P}.querySelectorAll('.question-options li').length === 4`);
  await page.shot('form-escolha');
  await type('script', 'function [right, wrong] = resposta(x)\n  right = x;\n  wrong = x;\nend');
  assert.equal(await use(), 'For more than half of the values, two options are the same.');
  await type('script', template);
  assert.equal(await use(), '');
  const [, options] = [null, (await saved()).at(-1)];
  assert.deepEqual(options.attrs, { 'data-question': 'calculated-choice', 'data-role': 'question', 'data-units': 'V', 'data-digits': '2' });
  console.log('OK: a múltipla escolha calculada, em inglês, com a unidade e os algarismos.');

  // On a phone everything fits.
  await reopen();
  await page.size(390, 844, true);
  assert.ok(await ev("document.querySelector('#question-dialog').scrollWidth <= document.querySelector('#question-dialog').clientWidth + 1"));
  await page.shot('form-celular');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  await page.close();
}
