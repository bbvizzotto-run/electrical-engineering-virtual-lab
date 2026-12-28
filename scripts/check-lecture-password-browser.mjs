// The password of the scripts in the editor: create, ask (with the wait after wrong ones), change and remove it, and the questions that are written
// while the scripts are hidden or open. What is saved is opened here with the password, outside of the page.
import assert from 'node:assert/strict';
import { lectureLockKey, sealLectureScript, unsealLectureScript } from '../assets/js/lecture/script-lock.js';
import { launchPage } from './lib/browser-page.mjs';

const RC = 'function fc = resposta(R, C)\n  segredo = 2*pi*R*C*1e-9;\n  fc = 1/segredo;\nend';
const question = (id, source) => `<div data-role="question" data-question="calculated" id="${id}">
<div data-part="statement"><p>Com R = <span data-parameter="R"></span> Ω e C = <span data-parameter="C"></span> nF?</p></div>
<ul data-part="parameters" hidden><li data-name="R" data-min="100" data-max="1000" data-step="100"></li><li data-name="C" data-min="10" data-max="220" data-step="10"></li></ul>
<pre data-part="script" hidden><code>${source}</code></pre>
<ul data-part="answers" hidden><li data-name="fc" data-relative-tolerance="0.02"><p>Corte</p></li></ul></div>`;
const source = `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Senha</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${'cd'.repeat(16)}" lang="pt-BR">\n<h1>Senha</h1>\n<section id="slide-1">\n<h2>Um</h2>\n${question('oculta', RC)}\n</section>\n<section id="slide-2">\n<h2>Dois</h2>\n${
  question('quebrada', 'function fc = resposta(R, C)\n  fc = naoExiste(R);\nend')}\n</section>\n</main>\n</body>\n</html>\n`;
const PASSWORD = 'uma senha de teste';

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const L = "document.querySelector('#lock-dialog')";
const D = "document.querySelector('#question-dialog')";
const write = (dialog, name, text) => ev(`(() => { const x = ${dialog}.querySelector('[data-field="${name}"]'); x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const press = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
const wrong = () => ev("document.querySelector('#lock-wrong').textContent");
const status = () => ev("document.querySelector('#status').textContent");
const state = () => ev(`${L}.open ? ${L}.dataset.state : null`);
const settled = () => wait(() => ev("document.querySelector('#lock-wrong').textContent !== 'Um momento…'"), 'Conta da senha', 15000);
const save = async () => {
  const count = await ev('window.savedFiles.length');
  await press('#save-lesson');
  await wait(() => ev(`window.savedFiles.length === ${count + 1}`), 'Salvar');
  return ev('window.savedFiles.at(-1).text()');
};
const openFile = async (html, name) => {
  await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(html)}], '${name}.html', { type: 'text/html' })); const x = document.querySelector('input[type=file][accept*="html"]'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
  await wait(() => ev(`document.querySelector('#file-name').textContent === '${name}.html'`), name);
  await sleep(150);
};
/** The scripts of a saved lesson, opened with a password: { id: source }. */
async function scriptsOf(html, password) {
  const [, iterations] = /data-iterations="(\d+)"/.exec(html);
  const [, salt] = /data-salt="([^"]+)"/.exec(html);
  const key = await lectureLockKey(password, { salt, iterations: Number(iterations) });
  const parts = [...html.matchAll(/<p (data-edit="[^>]+) hidden><\/p>/g)].map(([, text]) => Object.fromEntries([...text.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])));
  return Promise.all(parts.map(async attrs => { const { source: text, same } = await unsealLectureScript(attrs, key); assert.ok(same); return text; }));
}
const copies = html => [...html.matchAll(/ data-edit="([^"]+)"/g)].map(([, text]) => text);
const editQuestion = async id => {
  await ev(`document.querySelectorAll('#slide-list [data-slide]')[${id === 'oculta' ? 0 : 1}].click()`);
  await wait(() => ev(`!!document.querySelector('#sheet [data-object="${id}"]')`), id);
  const at = await ev("(() => { const b = document.querySelector('#sheet [data-question]').getBoundingClientRect(); return { x: b.x + 20, y: b.y + 10 }; })()");
  for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount, buttons: type === 'mousePressed' ? 1 : 0 });
  await wait(() => ev(`${D}.open`), 'Janela da questão');
};
const use = async () => { await press('#question-use'); await wait(() => ev(`!${D}.open`), 'Usar a questão', 20000); };

try {
  await page.size(1280, 800);
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("!!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { window.savedFiles = []; window.scripts = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); if (blob.type.startsWith('text/plain')) window.scripts.push(blob); return create.call(URL, blob); };
    const click = HTMLAnchorElement.prototype.click; window.names = []; HTMLAnchorElement.prototype.click = function () { if (this.download) window.names.push(this.download); return click.call(this); };
    window.confirm = () => true; const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change')); })()`);

  // A lesson without scripts has nothing to hide.
  await press('#script-password');
  assert.deepEqual([await state(), await ev("document.querySelector('#lock-use').hidden")], ['none', true]);
  await press('#lock-cancel');

  await openFile(source, 'aula');
  await press('#script-password');
  assert.equal(await state(), 'create');
  await page.shot('criar');
  assert.match(await ev(`${L}.textContent`), /não é um cofre.*Não reutilize.*Exporte uma cópia/s);
  await press('[data-export="oculta"]');
  await wait(() => ev('window.scripts.length === 1'), 'Exportar');
  assert.deepEqual([await ev('window.scripts[0].text()'), await ev('window.names[0]')], [RC, 'aula-oculta.evls']);
  await write(L, 'new', 'curta');
  await press('#lock-use');
  await settled();
  assert.equal(await wrong(), 'Use ao menos 10 caracteres.');
  await write(L, 'new', PASSWORD);
  await write(L, 'again', `${PASSWORD}s`);
  await press('#lock-use');
  await settled();
  assert.equal(await wrong(), 'As duas senhas são diferentes.');
  await write(L, 'again', PASSWORD);
  await press('#lock-use');
  await wait(async () => await state() === null, 'Criar a senha', 15000);
  assert.equal(await status(), 'Scripts ocultos. Salve a aula para gravar.');
  const hidden = await save();
  assert.doesNotMatch(hidden, /segredo|naoExiste/);
  assert.equal((await scriptsOf(hidden, PASSWORD))[0], RC);
  await press('#undo');
  assert.match(await save(), /segredo = 2\*pi/);
  await press('#redo');
  assert.deepEqual(copies(await save()), copies(hidden));
  console.log('OK: a senha oculta todos os scripts, com os avisos e a exportação; desfazer e refazer funcionam.');

  // While it is open: the texts change and the copies stay; the script changes and it is ciphered again.
  await editQuestion('oculta');
  assert.deepEqual(await ev(`[${D}.querySelector('.question-script').value, !!${D}.querySelector('.question-locked'), ${D}.querySelector('[data-field="parameters.0.min"]').disabled]`), [RC, true, false]);
  await page.shot('questao-aberta');
  await write(D, 'statement', 'Outro texto, com {R} e {C}.');
  await use();
  const texts = await save();
  assert.ok(texts.includes('Outro texto, com '));
  assert.deepEqual(copies(texts), copies(hidden));
  await editQuestion('oculta');
  await press('#question-use');
  await wait(() => ev(`!${D}.open`), 'Sem mudança');
  assert.deepEqual(copies(await save()), copies(hidden));
  await editQuestion('oculta');
  // From a file, as one that came back from an AI.
  const next = 'function fc = resposta(R, C)\r\n  fc = 1e9/(2*pi*R*C); % importado\r\nend\r\n';
  await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(next)}], 'novo.evls', { type: '' })); const x = document.querySelector('#question-script-file'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
  await wait(() => ev(`/importado/.test(${D}.querySelector('.question-script').value)`), 'Importar');
  await press('#question-dialog [data-action="export-script"]');
  await wait(() => ev('window.scripts.length === 2'), 'Exportar da questão');
  assert.equal(await ev('window.scripts[1].text()'), next.replaceAll('\r', ''));
  await use();
  const changed = await save();
  assert.doesNotMatch(changed, /importado/);
  assert.deepEqual((await scriptsOf(changed, PASSWORD))[0], next.replaceAll('\r', ''));
  assert.equal(copies(changed)[1], copies(hidden)[1]);
  console.log('OK: com a senha, o script aparece na questão; sem mudar o script, as cópias ficam iguais; .evls entra e sai.');

  // The check says where it fails only for who has the password.
  const check = async () => {
    await press('#check-lesson');
    await wait(() => ev("document.querySelector('#check-dialog').open"), 'Conferir aula', 20000);
    const text = await ev("document.querySelector('#check-dialog').textContent");
    await press('#check-close');
    return text;
  };
  assert.match(await check(), /naoExiste/);
  await openFile(changed, 'fechada');
  assert.doesNotMatch(await check(), /naoExiste/);

  // Another day: the file is closed. A cancel leaves it so, and wrong passwords wait more and more.
  await editQuestion('oculta');
  assert.deepEqual(await ev(`[!!${D}.querySelector('.question-script'), ${D}.querySelector('[data-field="parameters.0.min"]').disabled]`), [false, true]);
  await press('#question-dialog [data-action="unlock"]');
  assert.equal(await state(), 'closed');
  await press('#lock-cancel');
  assert.deepEqual([await state(), await ev(`${D}.open && !${D}.querySelector('.question-script')`)], [null, true]);
  await press('#question-dialog [data-action="unlock"]');
  for (let turn = 1; turn <= 4; turn += 1) {
    await write(L, 'password', `senha errada ${turn}`);
    await press('#lock-use');
    await settled();
    assert.match(await wrong(), turn < 4 ? /^Senha errada\.$/ : /^Senha errada\. Tente de novo em [12] s\.$/, `Tentativa ${turn}`);
    assert.equal(await ev("document.querySelector('#lock-use').disabled"), turn === 4);
  }
  await page.shot('espera');
  // To close the window does not end the wait.
  await press('#lock-cancel');
  await press('#question-dialog [data-action="unlock"]');
  assert.equal(await ev("document.querySelector('#lock-use').disabled"), true);
  await wait(() => ev("!document.querySelector('#lock-use').disabled"), 'Fim da espera', 4000);
  await write(L, 'password', PASSWORD);
  await ev(`${L}.querySelector('[data-field="password"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await wait(() => ev(`/importado/.test(${D}.querySelector('.question-script')?.value)`), 'Abrir na questão', 15000);
  await press('#question-use');
  await wait(() => ev(`!${D}.open`), 'Abrir não muda a questão');
  assert.equal(await ev("document.querySelector('#undo').disabled"), true);
  console.log('OK: sem a senha, o script não aparece; a quarta senha errada espera, também ao reabrir a janela.');

  // A new question in a closed lesson asks for the password when it goes in.
  await openFile(changed, 'nova');
  await ev("document.querySelector('#insert-question, [data-insert=\"question\"], #add-question')?.click()");
  if (!await ev(`${D}.open`)) await ev("[...document.querySelectorAll('button')].find(x => /Adicionar questão/.test(x.textContent + x.title + (x.getAttribute('aria-label') ?? ''))).click()");
  await wait(() => ev(`${D}.open`), 'Questão nova');
  await ev("(() => { const x = document.querySelector('#question-kind'); x.value = 'calculated'; x.dispatchEvent(new Event('change')); })()");
  await write(D, 'statement', 'Quanto é o dobro de {x}?');
  await press('#question-use');
  await wait(async () => await state() === 'closed', 'Pedir a senha', 20000);
  await press('#lock-cancel');
  assert.equal(await ev(`${D}.open`), true);
  await wait(() => ev("!document.querySelector('#question-use').disabled"), 'Tentar de novo');
  await press('#question-use');
  await wait(async () => await state() === 'closed', 'Pedir a senha de novo', 20000);
  await write(L, 'password', PASSWORD);
  await press('#lock-use');
  await wait(() => ev(`!${D}.open`), 'Questão nova oculta', 20000);
  const more = await save();
  assert.doesNotMatch(more, /<pre data-part="script"/);
  assert.ok((await scriptsOf(more, PASSWORD)).some(text => text === 'function y = resposta(x)\n  y = 2*x;\nend\n'));
  console.log('OK: uma questão nova numa aula com senha pede a senha e entra com o script oculto.');

  await press('#script-password');
  assert.equal(await state(), 'opened');
  await page.shot('aberta');
  await write(L, 'new', 'a segunda senha');
  await write(L, 'again', 'a segunda senha');
  await press('#lock-use');
  await wait(async () => await state() === null, 'Trocar a senha', 15000);
  assert.equal(await status(), 'Senha trocada. Salve a aula para gravar.');
  const renewed = await save();
  assert.equal((await scriptsOf(renewed, 'a segunda senha')).length, 3);
  await assert.rejects(scriptsOf(renewed, PASSWORD), { kind: 'password' });
  await press('#script-password');
  await press('#lock-remove');
  await wait(async () => await state() === null, 'Tirar a senha', 15000);
  const plain = await save();
  assert.ok(plain.includes('% importado') && !/data-edit|script-lock/.test(plain));
  // The lesson of before the change opens with the password of before, that is still known.
  await press('#undo');
  await press('#undo');
  assert.equal((await scriptsOf(await save(), PASSWORD)).length, 3);
  await press('#script-password');
  assert.equal(await state(), 'opened');
  await press('#lock-cancel');
  console.log('OK: trocar e tirar a senha regravam todos os scripts, e desfazer volta à senha de antes.');

  // Two copies that are not the same script, both of them valid: whoever opens it is told, on every way, until it is saved again.
  const [, salt] = /data-salt="([^"]+)"/.exec(hidden);
  const made = await lectureLockKey(PASSWORD, { salt, iterations: 600000 });
  const [own, other] = await Promise.all(['R + C', 'R - C'].map(text => sealLectureScript(`function fc = resposta(R, C)\n  fc = ${text};\nend`, made)));
  const mixed = { ...own, ...Object.fromEntries(Object.entries(other).filter(([name]) => name.startsWith('data-run'))) };
  const differing = hidden.replace(/<p data-edit=[^>]+>/, `<p data-part="script" ${Object.entries(mixed).map(([name, value]) => `${name}="${value}"`).join(' ')} hidden>`);
  const warned = /O aluno roda outro script/;
  const copy = () => ev(`${D}.querySelector('.question-copies')?.textContent ?? ''`);
  const unlock = async () => { await write(L, 'password', PASSWORD); await press('#lock-use'); };
  await openFile(differing, 'divergente');
  assert.doesNotMatch(await check(), warned);
  await editQuestion('oculta');
  await press('#question-dialog [data-action="unlock"]');
  await unlock();
  await wait(() => ev(`/R \\+ C/.test(${D}.querySelector('.question-script')?.value)`), 'Abrir a questão divergente', 15000);
  assert.match(await copy(), warned);
  assert.match(await status(), /Slide 1 · oculta/);
  await page.shot('divergente');
  // A cancel changes nothing, and nothing is silent after it.
  await press('#question-cancel');
  assert.deepEqual(copies(await save()), copies(differing));
  await editQuestion('oculta');
  assert.match(await copy(), warned);
  await press('#question-cancel');
  const report = await check();
  assert.match(report, warned);
  assert.match(report, /roda um script diferente/);
  await press('#script-password');
  await wait(async () => /é diferente do que a senha abre: Slide 1 · oculta/.test(await wrong()), 'Aviso na janela da senha');
  await press('#lock-cancel');
  await editQuestion('oculta');
  await use();
  const [repaired] = await scriptsOf(await save(), PASSWORD);
  assert.match(repaired, /R \+ C/);
  assert.doesNotMatch(await check(), warned);
  await editQuestion('oculta');
  assert.equal(await copy(), '');
  await press('#question-cancel');
  console.log('OK: duas cópias diferentes são avisadas na questão, na janela da senha e em Conferir aula, até a questão ser salva.');

  await page.size(390, 844, true);
  await press('#script-password');
  await sleep(200);
  assert.ok(await ev(`${L}.scrollWidth <= ${L}.clientWidth`));
  await page.shot('celular');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  await page.close();
}
