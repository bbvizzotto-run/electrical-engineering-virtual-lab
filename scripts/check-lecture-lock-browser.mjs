// Questions with a hidden script: the saved lesson opened from the computer and inside an isolated frame, and the editor, that keeps the two
// ciphered copies as they are while the rest of the question changes.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lectureLockKey, newLectureLock, sealLectureScript, unsealLectureScript } from '../assets/js/lecture/script-lock.js';
import { launchPage } from './lib/browser-page.mjs';

const { engine } = JSON.parse(readFileSync(new URL('../data/lecture-script-engine.json', import.meta.url), 'utf8'));
const lock = newLectureLock();
const key = await lectureLockKey('uma senha de teste', lock);
const seal = async source => `<p data-part="script" ${Object.entries(await sealLectureScript(source, key)).map(([name, value]) => `${name}="${value}"`).join(' ')} hidden></p>`;
const RC = 'function fc = resposta(R, C)\n  segredo = 2*pi*R*C*1e-9;\n  fc = 1/segredo;\nend\n';
const question = (id, script, { type = 'calculated', answers = '<ul data-part="answers" hidden><li data-name="fc" data-relative-tolerance="0.02" data-units="Hz"><p>Corte</p></li></ul>' } = {}) => `<div data-role="question" data-question="${type}" id="${id}">
<div data-part="statement"><p>Com R = <span data-parameter="R"></span> Ω e C = <span data-parameter="C"></span> nF?</p></div>
<ul data-part="parameters" hidden><li data-name="R" data-min="100" data-max="1000" data-step="100"></li><li data-name="C" data-min="10" data-max="220" data-step="10"></li></ul>
${script}
${answers}</div>`;
const lesson = questions => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Oculta</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" data-lesson-id="${'ab'.repeat(16)}" lang="pt-BR">\n<h1>Oculta</h1>\n${
  questions.map((html, index) => `<section id="slide-${index + 1}">\n<h2>Questão</h2>\n${html}\n</section>`).join('\n')}\n<p data-iterations="${lock.iterations}" data-kdf="PBKDF2-SHA-256" data-role="script-lock" data-salt="${lock.salt}" hidden></p>\n</main>\n</body>\n</html>\n`;
const options = 'function [certa, erradas] = resposta(R, C)\n  certa = R + C;\n  erradas = [R - C, 2*R];\nend';
const source = lesson([question('oculta', await seal(RC)), question('escolha', await seal(options), { type: 'calculated-choice', answers: '' }), question('quebrada', await seal('function fc = resposta(R, C)\n  fc = naoExiste(R);\nend'))]);

const page = await launchPage({ shots: process.env.SHOTS });
const { ev, wait, cdp, sleep } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-lock-'));
const cutoff = ([R, C]) => 1 / (2 * Math.PI * R * C * 1e-9);
/** The document of the lesson, and what a student does in it. `D` is the code that gives it. */
const student = D => {
  const Q = id => `${D}.getElementById('${id}')`;
  const idle = id => wait(() => ev(`${Q(id)}.getAttribute('aria-busy') === 'false'`), `Conta de ${id}`);
  return {
    Q, idle,
    values: id => ev(`[...${Q(id)}.querySelectorAll('[data-part="statement"] [data-parameter]')].map(x => Number(x.textContent.replace(',', '.')))`),
    message: id => ev(`${Q(id)}.querySelector('.question-message').textContent`),
    async check(id, text) {
      await ev(`(() => { const x = ${Q(id)}.querySelector('input[type="text"]'); x.value = ${JSON.stringify(text)}; x.dispatchEvent(new Event('input')); ${Q(id)}.querySelector('.question-check').click(); })()`);
      await idle(id);
    },
  };
};
const local = value => String(Number(value.toPrecision(5))).replace('.', ',');

try {
  await page.size(1280, 720);
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main[data-eevl-lecture-version]')"), 'Página de apoio');
  const built = await ev(`(async () => {
    const [{ parseLectureHtml }, { buildLecturePage }, { serializeLecture }] = await Promise.all(['html', 'page', 'document'].map(name => import('/assets/js/lecture/' + name + '.js')));
    const model = parseLectureHtml(${JSON.stringify(source)});
    const text = serializeLecture(model);
    const refuses = html => { try { parseLectureHtml(html); return null; } catch (error) { return error.code; } };
    const lockOf = /  <p data-iterations[^]*?<\\/p>\\n/.exec(text)[0];
    return { html: buildLecturePage(model, { engine: ${JSON.stringify(engine)} }), same: serializeLecture(parseLectureHtml(text)) === text, lock: model.scriptLock,
      twice: refuses(text.replace(lockOf, lockOf + lockOf)), kdf: refuses(text.replace('PBKDF2-SHA-256', 'PBKDF2-SHA-1')), without: refuses(text.replace(lockOf, '')), few: refuses(text.replace('"600000"', '"6e5"')) };
  })()`);
  assert.deepEqual([built.same, built.lock, built.twice, built.kdf, built.without, built.few], [true, lock, 'invalid-lock', 'invalid-lock', 'invalid-lock', 'invalid-lock']);
  assert.ok(!/segredo|naoExiste/.test(built.html));
  const file = join(folder, 'aula.html');
  writeFileSync(file, built.html);

  // The lesson as a file. The Worker opens the script: its text does not go through the page.
  const posted = "(() => { window.posted = []; const send = Worker.prototype.postMessage; Worker.prototype.postMessage = function (message) { window.posted.push(typeof message.source); return send.call(this, message); }; })()";
  await cdp('Page.navigate', { url: pathToFileURL(file).href });
  await wait(() => ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula salva');
  await ev(posted);
  const own = student('document');
  await own.check('oculta', '1');
  assert.equal(await own.message('oculta'), 'Errado.');
  await own.check('oculta', local(cutoff(await own.values('oculta'))));
  assert.equal(await own.message('oculta'), 'Certo.');
  assert.ok((await ev('window.posted')).every(type => type !== 'string'));
  assert.equal(await ev("document.querySelectorAll('[data-role=\"question\"] [data-part=\"script\"]').length"), 0);
  await ev("location.hash = 'slide-2'");
  await own.idle('escolha');
  const [R, C] = await own.values('escolha');
  assert.deepEqual((await ev(`[...${own.Q('escolha')}.querySelectorAll('.question-options .question-body')].map(x => Number(x.textContent.replace(',', '.').replace(/[^\\d.e-]/g, '')))`)).sort((a, b) => a - b), [R + C, R - C, 2 * R].map(value => Number(value.toPrecision(3))).sort((a, b) => a - b));
  await ev("location.hash = 'slide-3'");
  await own.check('quebrada', '1');
  assert.equal(await own.message('quebrada'), 'O script desta questão falhou. Avise o professor.');
  assert.equal(await ev(`JSON.parse(localStorage.getItem('eevl-lecture-answers/1/${'ab'.repeat(16)}')).quebrada.tries`), 0);
  console.log('OK: o arquivo não tem o texto do script, a conferência funciona, e um erro não diz nada do código.');

  // Inside a frame with an origin of its own, the Worker has no cipher, and the page opens the script.
  const outer = join(folder, 'quadro.html');
  const probe = `<script>addEventListener('load', () => { ${posted.replaceAll('window.posted', 'posted').replace('posted = []', 'globalThis.posted = []')};
    const q = document.getElementById('oculta'), value = name => Number(q.querySelector('[data-part="statement"] [data-parameter="' + name + '"]').textContent.replace(',', '.'));
    const x = q.querySelector('input[type="text"]'); x.value = String(Number((1 / (2 * Math.PI * value('R') * value('C') * 1e-9)).toPrecision(5))); x.dispatchEvent(new Event('input')); q.querySelector('.question-check').click();
    const timer = setInterval(() => { if (q.getAttribute('aria-busy') === 'false') { clearInterval(timer); parent.postMessage({ message: q.querySelector('.question-message').textContent, posted, origin }, '*'); } }, 50); });<\/script>`;
  // The policy of the lesson refuses another script: only this copy goes without it.
  const open = built.html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, '').replace('</body>', () => `${probe}</body>`);
  writeFileSync(outer, `<!doctype html><meta charset="utf-8"><script>addEventListener('message', ({ data }) => { window.answer = data; });<\/script><iframe sandbox="allow-scripts" width="1000" height="600" srcdoc="${open.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe>`);
  await cdp('Page.navigate', { url: pathToFileURL(outer).href });
  await wait(() => ev('!!window.answer'), 'Aula em um quadro isolado', 15000);
  const framed = await ev('window.answer');
  assert.deepEqual([framed.message, framed.origin], ['Certo.', 'null']);
  assert.ok(framed.posted.includes('string'), framed.posted.join());
  console.log('OK: em um quadro isolado, a página abre o script no lugar do Worker, e a conferência funciona.');

  // The editor keeps the copies.
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("!!document.querySelector('#sheet [data-object]')"), 'Editor');
  await ev(`(() => { window.savedFiles = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return create.call(URL, blob); };
    const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(source)}], 'aula.html', { type: 'text/html' })); const x = document.querySelector('input[type=file][accept*="html"]'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
  await wait(() => ev("!!document.querySelector('#sheet #oculta, #sheet [data-object=\"oculta\"]')"), 'Questão no editor');
  const edit = async () => {
    await ev("document.querySelector('#sheet [data-object=\"oculta\"]').focus()");
    const at = await ev("(() => { const b = document.querySelector('#sheet [data-question]').getBoundingClientRect(); return { x: b.x + 20, y: b.y + 10 }; })()");
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount, buttons: type === 'mousePressed' ? 1 : 0 });
    await wait(() => ev("document.querySelector('#question-dialog').open"), 'Janela da questão');
  };
  await edit();
  assert.deepEqual(await ev(`(() => { const d = document.querySelector('#question-dialog'); return [!!d.querySelector('.question-script'), /oculto por uma senha|hidden by a password/.test(d.querySelector('.question-sealed').textContent),
    [...d.querySelectorAll('[data-field^="parameters."]')].every(x => x.disabled), d.querySelector('[data-field="fields.0.percent"]').disabled, [...d.querySelectorAll('[data-action="put"]')].some(x => x.disabled)]; })()`), [false, true, true, false, false]);
  await page.shot('editor-oculta');
  await ev("(() => { const x = document.querySelector('#question-dialog [data-field=\"statement\"]'); x.value = 'Novo texto, com {R} e {C}.'; x.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await wait(() => ev("/Novo texto/.test(document.querySelector('#question-preview').textContent)"), 'Prévia com o script oculto', 10000);
  await ev("document.querySelector('#question-use').click()");
  await wait(() => ev("!document.querySelector('#question-dialog').open"), 'Usar a questão', 15000);
  const save = async count => {
    await ev("document.querySelector('#save-lesson').click()");
    await wait(() => ev(`window.savedFiles.length === ${count}`), 'Salvar');
    return ev(`window.savedFiles[${count - 1}].text()`);
  };
  const saved = await save(1);
  const copies = html => [...html.matchAll(/data-(?:edit|run)(?:-iv|-key)?="[^"]+"/g)].map(([text]) => text).sort();
  assert.ok(saved.includes('Novo texto, com ') && saved.includes(`data-salt="${lock.salt}"`) && saved.includes(engine));
  assert.deepEqual(copies(saved), copies(source));
  const [, edited, iv] = /data-edit="([^"]+)" data-edit-iv="([^"]+)" data-part="script" data-run="/.exec(saved);
  const [run, runIv, runKey] = ['data-run', 'data-run-iv', 'data-run-key'].map(name => new RegExp(` ${name}="([^"]+)"`).exec(saved)[1]);
  assert.deepEqual(await unsealLectureScript({ 'data-edit': edited, 'data-edit-iv': iv, 'data-run': run, 'data-run-iv': runIv, 'data-run-key': runKey }, key), { source: RC, same: true });
  console.log('OK: o editor muda os textos da questão, e as duas cópias e a trava ficam iguais.');

  // The check of the lesson finds the script that fails, and does not say why.
  await ev("document.querySelector('#check-lesson').click()");
  await wait(() => ev("/script oculto|hidden script/.test(document.querySelector('#check-dialog')?.textContent ?? '')"), 'Conferir aula', 20000);
  const report = await ev("document.querySelector('#check-dialog').textContent");
  assert.doesNotMatch(report, /naoExiste/);
  await page.shot('conferir-aula');
  console.log('OK: Conferir aula aponta o script oculto que falha, sem mostrar o código.');

  // Copied and cut questions take their lock along.
  await ev("document.querySelector('#check-close').click()");
  await ev('window.confirm = () => true');
  const free = '<div data-role="text" id="texto"><p>Sem questão</p></div>';
  const plain = question('aberta', '<pre data-part="script" hidden><code>function fc = resposta(R, C)\n  fc = R*C;\nend</code></pre>');
  const otherLock = newLectureLock();
  const [ours, theirs, visible] = [lesson([question('oculta', await seal(RC)), free]), lesson([question('oculta', await seal(RC)), free]).replace(lock.salt, otherLock.salt), lesson([plain, free]).replace(/<p data-iterations[^]*?<\/p>\n/, '')];
  const openLesson = async (html, name) => {
    await ev(`(() => { const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(html)}], '${name}.html', { type: 'text/html' })); const x = document.querySelector('input[type=file][accept*="html"]'); x.files = data.files; x.dispatchEvent(new Event('change')); })()`);
    await wait(() => ev(`document.querySelector('#file-name').textContent === '${name}.html'`), name);
    await sleep(150);
  };
  const clip = type => ev(`(() => { if ('${type}' !== 'paste') window.data = new DataTransfer(); (document.activeElement ?? document).dispatchEvent(new ClipboardEvent('${type}', { clipboardData: window.data, bubbles: true, cancelable: true })); })()`);
  const sealedCount = async () => { const text = await save(await ev('window.savedFiles.length') + 1); return [text.match(/ data-edit="/g)?.length ?? 0, /data-salt="([^"]+)"/.exec(text)?.[1] ?? null]; };
  const status = () => ev("document.querySelector('#status').textContent");
  const slide = index => ev(`document.querySelectorAll('#slide-list [data-slide]')[${index}].focus(), document.querySelectorAll('#slide-list [data-slide]')[${index}].click()`);
  const object = async () => { await ev("document.querySelector('#sheet [data-object=\"oculta\"]').focus()"); await sleep(80); };
  const stage = () => ev("document.querySelector('#workspace').focus()");
  for (const kind of ['object', 'slide']) {
    const put = async () => { if (kind === 'slide') await slide(1); else await stage(); await clip('paste'); await sleep(200); };
    await openLesson(ours, `propria-${kind}`);
    if (kind === 'object') await object(); else await slide(0);
    await clip('cut');
    await sleep(200);
    assert.deepEqual(await sealedCount(), [0, null], `${kind}: recortar a última questão tira a trava`);
    if (kind === 'slide') await slide(0);
    await clip('paste');
    await sleep(200);
    assert.deepEqual(await sealedCount(), [1, lock.salt], `${kind}: colar de volta traz a trava`);
    await openLesson(theirs, `outra-${kind}`);
    await put();
    assert.match(await status(), /outra|não é a desta|not the one of this lesson/);
    assert.deepEqual(await sealedCount(), [1, otherLock.salt], `${kind}: outra senha`);
    await openLesson(visible, `aberta-${kind}`);
    await put();
    assert.match(await status(), /todos ocultos|all hidden/);
    assert.deepEqual(await sealedCount(), [0, null], `${kind}: script à vista`);
    await openLesson(ours, `mesma-${kind}`);
    await put();
    assert.deepEqual(await sealedCount(), [2, lock.salt], `${kind}: mesma trava`);
  }
  console.log('OK: a questão copiada ou recortada leva a trava, e não entra numa aula com outra senha ou com scripts à vista.');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  rmSync(folder, { recursive: true, force: true });
  await page.close();
}
