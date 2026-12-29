// The narration of a saved lesson: it starts at a click, the slides go on by themselves, pause, position, going back and skipping, the caption,
// a slide without speech, one that waits for the student, the reading, paper, and an isolated frame.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

// Silence: frames of 24 ms, MPEG-2 layer III, 8 kbit/s, 24 kHz, mono.
const silence = seconds => Buffer.concat(Array.from({ length: Math.round(seconds / .024) }, () => Buffer.from([0xff, 0xf3, 0x14, 0xc4, ...Array(20).fill(0)]))).toString('base64');
const speech = (text, seconds) => `<aside data-role="narration" hidden>${text.map(line => `<p>${line}</p>`).join('')}${seconds ? `<audio preload="none" src="data:audio/mpeg;base64,${silence(seconds)}"></audio>` : ''}</aside>`;
const box = (id, extra = '') => `<div data-role="text" id="${id}"${extra}><p>Um</p><p>Dois</p></div>`;
const question = '<div data-role="question" data-question="numeric" id="conta"><div data-part="statement"><p>Quanto é 1 + 1?</p></div><ul data-part="answers" hidden><li data-value="2"></li></ul></div>';
const SLIDES = [
  box('um', ' data-appear="items"') + speech(['Primeira fala, com 3 &lt; 4.', 'Segunda parte.'], 1.6),
  box('dois') + speech(['Fala do segundo slide.'], 3),
  box('tres') + speech(['Só texto.'], 0),
  box('quatro'),
  question + speech(['Responda à questão.'], 1),
  box('seis') + speech(['Fim.'], 1),
];
const lesson = lang => `<!doctype html>\n<html lang="${lang}"><head><meta charset="utf-8"><title>Aula</title></head><body><main data-eevl-lecture-version="1" data-lesson-id="${'ab'.repeat(16)}" lang="${lang}"><h1>Aula</h1>${
  SLIDES.map((content, index) => `<section id="slide-${index + 1}"><h2>Slide ${index + 1}</h2>${content}</section>`).join('')}</main></body></html>`;

const page = await launchPage({ shots: process.env.SHOTS, args: ['--autoplay-policy=document-user-activation-required', '--mute-audio'] });
const { ev, wait, cdp, sleep } = page;
const folder = mkdtempSync(join(tmpdir(), 'eevl-narration-'));
const build = source => ev(`(async () => {
  const [{ parseLectureHtml }, { serializeLecture }, { buildLecturePage }] = await Promise.all(['html', 'document', 'page'].map(name => import('/assets/js/lecture/' + name + '.js')));
  const model = parseLectureHtml(${JSON.stringify(source)}), html = buildLecturePage(model);
  const same = serializeLecture(parseLectureHtml(html)) === serializeLecture(model);
  const refused = change => { try { parseLectureHtml(change(${JSON.stringify(source)})); return null; } catch (error) { return error.code; } };
  return { html, same, texts: model.slides.map(({ narration }) => narration?.text ?? null), refused: [
    refused(text => text.replace('<audio ', '<audio autoplay ')), refused(text => text.replace('audio/mpeg', 'audio/ogg')),
    refused(text => text.replace('<p>Só texto.</p>', '<p><b>Só</b></p>')), refused(text => text.replace('<p>Só texto.</p>', '')),
    refused(text => text.replace('</aside>', '</aside><aside data-role="narration" hidden><p>Outra</p></aside>')) ] };
})()`);
const save = (name, html) => { const file = join(folder, name); writeFileSync(file, html); return pathToFileURL(file).href; };
// Of the document that is shown, in the page or in its frame.
const STATE = `(() => {
  const strip = document.querySelector('.lecture-narration'), button = document.querySelector('[data-narration]'), note = strip.querySelector('.narration-note');
  return { slide: document.querySelector('main > section:not([hidden])').id, on: button.textContent === '❚❚', strip: !strip.hidden, time: strip.querySelector('.narration-time').textContent,
    caption: strip.querySelector('.narration-caption').hidden ? null : strip.querySelector('.narration-caption').innerText, note: note.textContent,
    waiting: document.querySelectorAll('main > section:not([hidden]) [data-lecture-waiting]').length };
})()`;
const state = () => ev(STATE);
const until = (check, label) => wait(async () => { const now = await state(); return check(now) && now; }, label);
async function press(selector, target = page, [left, top] = [0, 0]) {
  const [x, y] = await target.ev(`(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: x + left, y: y + top, button: 'left', clickCount: 1 });
}
async function key(name, code) { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code }); }
const next = () => key('ArrowRight', 39), back = () => key('ArrowLeft', 37);
async function open(url) {
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Page.navigate', { url });
  await wait(() => ev("!!document.querySelector('.lecture-bar')"), 'the lesson');
}

try {
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main')"), 'the site');
  const built = await build(lesson('pt-BR')), english = await build(lesson('en'));
  assert.equal(built.same, true, 'the lesson opened and saved again is the same');
  assert.deepEqual(built.texts, ['Primeira fala, com 3 < 4.\nSegunda parte.', 'Fala do segundo slide.', 'Só texto.', null, 'Responda à questão.', 'Fim.']);
  assert.deepEqual(built.refused, ['unsupported-attribute', 'invalid-narration', 'invalid-narration', 'invalid-narration', 'invalid-narration']);
  const url = save('aula.html', built.html);

  await page.size(1280, 720);
  await open(url);
  let now = await state();
  assert.deepEqual([now.slide, now.on, now.strip, now.waiting], ['slide-1', false, false, 2], 'nothing plays before a click');
  assert.equal(await ev("document.querySelector('[data-narration]').getAttribute('aria-label')"), 'Ouvir a narração');

  // It starts, what waits for a click is shown, and the slides go on by themselves.
  await press('[data-narration]');
  now = await until(({ on, time }) => on && /\/ 0:01$/.test(time), 'the first speech');
  assert.deepEqual([now.slide, now.strip, now.waiting, now.caption.replace(/\s*\n\s*/g, '|')], ['slide-1', true, 0, 'Primeira fala, com 3 < 4.|Segunda parte.']);
  await page.shot('narration-slide');
  now = await until(({ slide }) => slide === 'slide-2', 'the second slide');
  assert.deepEqual([now.on, now.caption], [true, 'Fala do segundo slide.']);

  // Pause keeps the place, and going on starts from it.
  await sleep(600);
  await press('[data-narration]');
  const { currentTime: stopped } = await ev("({ currentTime: Number(document.querySelector('.narration-row input').value) })");
  await sleep(500);
  assert.equal((await state()).on, false);
  assert.ok(stopped > .1 && stopped < 2, `paused at ${stopped}`);
  assert.ok(Math.abs(await ev("Number(document.querySelector('.narration-row input').value)") - stopped) < .3, 'the pause keeps the place');
  await press('[data-narration]');
  await sleep(400);
  assert.ok(await ev("Number(document.querySelector('.narration-row input').value)") > stopped, 'it goes on from there');

  // The student goes back and forward, and the audio is the one of the slide.
  await ev('document.activeElement.blur()');
  await back();
  now = await until(({ slide, time }) => slide === 'slide-1' && /\/ 0:01$/.test(time), 'the first slide again');
  assert.equal(now.on, true);
  await next();
  await until(({ slide, time }) => slide === 'slide-2' && /\/ 0:0[23]$/.test(time), 'the second slide again');
  // Near the end, by the position.
  await ev("(() => { const place = document.querySelector('.narration-row input'); place.value = place.max - .5; for (const type of ['input', 'change']) place.dispatchEvent(new Event(type)); })()");
  // A slide with text and no audio, and one without any speech, stay until the student goes on. The narration waits.
  now = await until(({ slide }) => slide === 'slide-3', 'the slide with text only');
  assert.deepEqual([now.on, now.caption, now.time], [true, 'Só texto.', '']);
  await sleep(700);
  assert.equal((await state()).slide, 'slide-3');
  await next();
  now = await until(({ slide }) => slide === 'slide-4', 'the slide without speech');
  assert.deepEqual([now.on, now.caption, now.note], [true, null, 'Este slide não tem fala.']);
  await next();
  // The question waits for the student, also after its speech.
  now = await until(({ slide, note }) => slide === 'slide-5' && note, 'the end of the speech of the question');
  assert.equal(now.note, 'Fim da fala deste slide. Avance quando quiser.');
  await sleep(500);
  assert.equal((await state()).slide, 'slide-5');
  await next();
  await until(({ slide, on }) => slide === 'slide-6' && on, 'the last slide');
  now = await until(({ on }) => !on, 'the end');
  assert.equal(now.slide, 'slide-6');

  // The caption can be hidden, and stays hidden in the next slides.
  await press('.lecture-narration button');
  assert.equal((await state()).caption, null);
  await ev('document.activeElement.blur()');
  await back();
  now = await until(({ slide }) => slide === 'slide-5', 'back to the question');
  assert.deepEqual([now.caption, now.on], [null, false], 'a pause stays a pause');

  // The reading is silent. Paper has none of it.
  await press('[data-narration]');
  await press('[data-mode]');
  assert.deepEqual(await ev("[document.querySelector('[data-narration]').hidden, document.querySelector('.lecture-narration').hidden, document.querySelector('[data-narration]').title]"), [true, true, 'Ouvir a narração']);
  await press('[data-mode]');
  assert.equal(await ev("document.querySelector('[data-narration]').hidden"), false);
  await press('[data-narration]');
  await cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await ev("getComputedStyle(document.querySelector('.lecture-narration')).display"), 'none');
  await cdp('Emulation.setEmulatedMedia', { media: '' });

  // A phone: everything fits the width, and the slide keeps most of the height.
  await page.size(360, 700);
  await open(url);
  await press('[data-narration]');
  await until(({ on }) => on, 'the narration on a phone');
  const fits = await ev("[document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('.lecture-bar > :not([hidden]), .narration-row > *')].filter(item => item.getClientRects().length && !item.matches('.lecture-announcement')).every(item => { const { left, right } = item.getBoundingClientRect(); return left >= -1 && right <= innerWidth + 1; }), document.querySelector('main').offsetHeight / innerHeight > .6]");
  assert.deepEqual(fits, [true, true, true]);
  await page.shot('narration-phone');

  // In an isolated frame, as in a learning platform.
  await page.size(1280, 720);
  await cdp('Page.navigate', { url: save('quadro.html', '<!doctype html><iframe sandbox="allow-scripts" src="aula.html" width="1200" height="650"></iframe>') });
  await sleep(2000);
  const frame = await wait(() => page.frame(), 'the frame');
  await wait(() => frame.ev("!!document.querySelector('.lecture-bar')"), 'the lesson in the frame');
  const corner = await ev("(() => { const { x, y } = document.querySelector('iframe').getBoundingClientRect(); return [x + 2, y + 2]; })()");
  await press('[data-narration]', frame, corner);
  await wait(async () => (await frame.ev(STATE)).slide === 'slide-2', 'the second slide in the frame');

  await open(save('english.html', english.html));
  assert.equal(await ev("document.querySelector('[data-narration]').title"), 'Play the narration');

  // The teacher: the text and the MP3 of each slide, below it.
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('#sheet [data-object]')"), 'the editor');
  await ev(`(() => { window.savedFiles = []; const create = URL.createObjectURL; URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) window.savedFiles.push(blob); return create.call(URL, blob); };
    const language = document.querySelector('#language'); language.value = 'pt-BR'; language.dispatchEvent(new Event('change')); })()`);
  const choose = async (selector, files) => {
    const { root } = await cdp('DOM.getDocument', {});
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
    await cdp('DOM.setFileInputFiles', { nodeId, files });
  };
  const write = (name, bytes) => { const file = join(folder, name); writeFileSync(file, bytes); return file; };
  const plain = `<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Aula</title></head><body><main data-eevl-lecture-version="1" lang="pt-BR"><h1>Aula</h1>${
    [1, 2, 3, 4].map(number => `<section id="slide-${number}"${number === 2 ? ' data-skip="true"' : ''}><h2>Slide ${number}</h2>${box(`caixa-${number}`)}</section>`).join('')}</main></body></html>`;
  await choose('#lesson-file', [write('plain.html', plain)]);
  await wait(() => ev("document.querySelectorAll('.slide-choice').length === 4"), 'the lesson in the editor');
  const visible = selector => ev(`document.querySelector(${JSON.stringify(selector)}).getClientRects().length > 0`);
  await ev("document.querySelector('#show-narration').click()");
  assert.deepEqual([await visible('#narration-field'), await visible('#notes-field'), await visible('#narration-listen'), await ev('document.activeElement.id')], [true, false, false, 'narration-field']);
  await cdp('Input.insertText', { text: 'O filtro limita a banda.' });
  // The caption is plain text: the shortcuts of the marks write nothing in it.
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66, modifiers: 2 });
  await cdp('Input.insertText', { text: '\n\nDepois  vem ' });
  assert.equal(await ev("document.querySelector('#narration-field').value"), 'O filtro limita a banda.\n\nDepois  vem ', 'the field keeps what is typed');
  await cdp('Input.insertText', { text: 'a amostragem.' });
  assert.equal(await ev("document.querySelector('#tab-narration').hasAttribute('data-written')"), true);

  // Several files go to this slide and to the next ones that are shown, in the order of their names.
  const status = () => ev("document.querySelector('#status').textContent");
  const sounds = [['Fala 10.mp3', 2], ['Fala 2.mp3', 1]].map(([name, seconds]) => write(name, Buffer.from(silence(seconds), 'base64')));
  await choose('#narration-file', sounds);
  await wait(async () => /2 áudios colocados, do slide 1 ao 3/.test(await status()), 'the audios');
  await wait(() => ev("/^0:01 · 0,0 MB · todos os áudios/.test(document.querySelector('#narration-info').textContent)"), 'the length of the audio');
  await page.shot('narration-editor');
  const undo = "document.querySelector('#undo')";
  await ev(`${undo}.click()`);
  assert.equal(await visible('#narration-listen'), false, 'the two audios are one step of the history');
  assert.match(await ev("document.querySelector('#narration-field').value"), /amostragem/);
  await ev("document.querySelector('#redo').click()");
  assert.equal(await visible('#narration-listen'), true);

  await ev("document.querySelector('#narration-listen').click()");
  await wait(() => ev("document.querySelector('#narration-listen').textContent === 'Parar'"), 'the audio in the editor');
  await ev("document.querySelector('#tab-notes').click()");
  assert.deepEqual([await visible('#narration-field'), await visible('#notes-field')], [false, true]);
  await ev("document.querySelector('#tab-narration').click()");
  await wait(() => ev("document.querySelector('#narration-listen').textContent === 'Ouvir'"), 'silence behind another text');

  // What is not an MP3, and more files than slides, change nothing.
  await choose('#narration-file', [write('engano.mp3', 'RIFF e mais nada')]);
  await wait(async () => /não é um MP3.*engano\.mp3/.test(await status()), 'the wrong file');
  await choose('#narration-file', [write('cortado.mp3', Buffer.from('ID3 sem som nenhum'))]);
  await wait(async () => /não é um MP3.*cortado\.mp3/.test(await status()), 'a file that does not open', 20000);
  await choose('#narration-file', [...sounds, write('a.mp3', 'x'), write('b.mp3', 'x')]);
  await wait(async () => /4 arquivos, e há 3 slides/.test(await status()), 'too many files');
  await ev("document.querySelector('[data-slide=\"slide-4\"]').click()");
  assert.deepEqual([await visible('#narration-listen'), await ev("document.querySelector('#narration-field').value"), await ev("document.querySelector('#tab-narration').hasAttribute('data-written')")], [false, '', false]);
  await ev("document.querySelector('[data-slide=\"slide-3\"]').click()");
  await wait(() => ev("/^0:02/.test(document.querySelector('#narration-info').textContent)"), 'the audio of the other slide');
  await ev("document.querySelector('#save-lesson').click()");
  await wait(() => ev('window.savedFiles.length > 0'), 'the saved lesson');
  const narrations = await ev(`(async () => { const { parseLectureHtml } = await import('/assets/js/lecture/html.js');
    return parseLectureHtml(await window.savedFiles.at(-1).text()).slides.map(({ narration }) => narration ? [narration.text ?? null, narration.audio?.length ?? 0] : null); })()`);
  const long = seconds => 'data:audio/mpeg;base64,'.length + silence(seconds).length;
  assert.deepEqual(narrations, [['O filtro limita a banda.\nDepois vem a amostragem.', long(1)], null, [null, long(2)], null]);
  await ev("document.querySelector('#narration-remove').click()");
  assert.equal(await visible('#narration-listen'), false);

  // What changes while a file is read: a text, and then the whole lesson, with slides of the same ids. No audio is placed in either.
  await ev(`(() => { window.confirm = () => true; const read = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function (file) { setTimeout(() => read.call(this, file), 1200); }; })()`);
  await choose('#narration-file', [sounds[0]]);
  await ev("(() => { const field = document.querySelector('#narration-field'); field.focus(); field.value = 'Outra fala.'; field.dispatchEvent(new Event('input')); })()");
  await wait(async () => /A aula mudou enquanto/.test(await status()), 'the change during the reading');
  assert.deepEqual([await visible('#narration-listen'), await ev("document.querySelector('#narration-field').value")], [false, 'Outra fala.']);
  await choose('#narration-file', [sounds[0]]);
  await choose('#lesson-file', [write('other.html', plain.replaceAll('Slide ', 'Outro '))]);
  await wait(() => ev("document.querySelector('#slide-title').value === 'Outro 1'"), 'the other lesson');
  assert.equal(await ev("document.querySelector('#narration-choose').disabled"), true, 'the file is still being read');
  await wait(async () => /A aula mudou enquanto/.test(await status()), 'the other lesson during the reading');
  assert.deepEqual([await visible('#narration-listen'), await ev("document.querySelector('#undo').disabled"), await ev("document.querySelector('#narration-choose').disabled"), await ev("document.querySelectorAll('.slide-choice').length")], [false, true, false, 4]);
  await ev("document.querySelector('[data-slide=\"slide-3\"]').click()");
  assert.equal(await visible('#narration-listen'), false);

  // On a phone the field and its buttons fit.
  await page.size(390, 780);
  assert.equal(await ev("[...document.querySelectorAll('.narration-tools > *, .notes-bar button')].every(item => { const { left, right } = item.getBoundingClientRect(); return left >= -1 && right <= innerWidth + 1; })"), true);
  await page.shot('narration-editor-phone');
  assert.deepEqual(page.runtimeErrors.filter(text => !/focus-without-user-activation|favicon/.test(text)), []);
  console.log('Lecture narration: OK');
} finally {
  await page.close();
  rmSync(folder, { recursive: true, force: true });
}
