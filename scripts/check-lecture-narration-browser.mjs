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

  // The items appear with the speech. The order is the one of the file, also with an arrow, whose drawing the reading keeps together.
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await wait(() => ev("location.protocol === 'http:' && !!document.querySelector('main')"), 'the site again');
  const at = (x, y) => ` data-layout-x="${x}" data-layout-y="${y}" data-layout-width="200" data-layout-height="90" data-layout-layer="1"`;
  const paced = speech(['Um, dois, três.'], 3.6).replace('<aside ', '<aside data-cues="0.6 1.5 2.4" ');
  const items = '<div data-role="text" id="itens" data-appear="items"><ul><li>Primeiro</li><li>Segundo<ul><li>dentro</li></ul></li></ul></div>';
  const timed = await build(`<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Tempos</title></head><body><main data-eevl-lecture-version="1" lang="pt-BR"><h1>Tempos</h1>
    <section id="slide-1"><h2>Itens</h2>${items}<p></p>${paced}</section>
    <section id="slide-2"><h2>Desenho</h2><div data-shape="box" data-appear="object" id="caixa-b"${at(400, 100)}>B</div>${items.replace('itens', 'depois')}<div data-shape="box" data-appear="object" id="caixa-a"${at(50, 100)}>A</div><div data-shape="arrow" id="seta" data-appear="object" data-layout-x="250" data-layout-y="145" data-layout-width="150" data-layout-height="1" data-layout-layer="2"></div></section></main></body></html>`.replace('<p></p>', '<div data-role="text" id="fim" data-appear="object"><p>Terceiro</p></div>'));
  assert.equal(timed.same, true, 'the times are kept in the file');
  // What still waits after each step by hand, and the second of the first one.
  const stepLessons = [];
  for (const [name, cues, left, first] of [['zero', '0 1.2', [1, 0], 1.2], ['same', '1 1 2.4', [3, 1, 0], 1], ['near', '1 1.02 2.4', [3, 1, 0], 1], ['short', '1', [3, 0], 1]]) {
    const lines = Array.from({ length: name === 'zero' ? 2 : 3 }, (_, index) => `<p>Item ${index + 1}</p>`).join('');
    const { html } = await build(`<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Passos</title></head><body><main data-eevl-lecture-version="1" lang="pt-BR"><h1>Passos</h1><section id="slide-1"><h2>Antes</h2>${box('antes')}</section><section id="slide-2"><h2>Passos</h2><div data-role="text" id="itens" data-appear="items">${lines}</div>${speech(['Fala.'], 6).replace('<aside ', `<aside data-cues="${cues}" `)}</section><section id="slide-3"><h2>Depois</h2>${box('depois')}</section></main></body></html>`);
    stepLessons.push({ name, left, first, html });
  }
  await open(save('timed.html', timed.html));
  const waiting = () => ev("document.querySelectorAll('main > section:not([hidden]) [data-lecture-waiting]').length");
  const place = () => ev("Number(document.querySelector('.narration-row input').value)");
  assert.equal(await waiting(), 3);
  // When each item arrives, by the clock of the page.
  await ev(`(() => { window.arrivals = []; let left = 3, started = null; const look = () => {
    const now = document.querySelectorAll('#slide-1 [data-lecture-waiting]').length, audio = Number(document.querySelector('.narration-row input').value);
    if (started === null && document.querySelector('.narration-time').textContent && audio > 0) started = performance.now() - audio * 1000;
    if (now < left) { left = now; window.arrivals.push((performance.now() - started) / 1000); }
    if (window.arrivals.length < 3) requestAnimationFrame(look); }; look(); })()`);
  await press('[data-narration]');
  await wait(() => ev('window.arrivals.length === 3'), 'the three items', 8000);
  const arrivals = await ev('window.arrivals');
  assert.ok(arrivals.every((time, index) => Math.abs(time - [.6, 1.5, 2.4][index]) < .2), `items at ${arrivals}`);
  // Going back in the audio hides what was not said yet, and by hand the audio goes to the item.
  await press('[data-narration]');
  const move = seconds => ev(`(() => { const place = document.querySelector('.narration-row input'); place.value = ${seconds}; for (const type of ['input', 'change']) place.dispatchEvent(new Event(type)); })()`);
  await move(1);
  await wait(async () => await waiting() === 2, 'only the first item');
  await ev('document.activeElement.blur()');
  await next();
  await wait(async () => Math.abs(await place() - 1.5) < .05, 'the audio at the second item');
  assert.equal(await waiting(), 1);
  await back();
  await back();
  await wait(async () => await place() < .05, 'the audio at the start');
  assert.deepEqual([await waiting(), await ev("document.querySelector('main > section:not([hidden])').id")], [3, 'slide-1']);
  await press('[data-narration]');
  await wait(async () => await ev("document.querySelector('main > section:not([hidden])').id") === 'slide-2', 'the next slide after the speech', 8000);
  const order = [];
  await ev('document.activeElement.blur()');
  for (let left = await waiting(); left; left = await waiting()) {
    const before = await ev("[...document.querySelectorAll('#slide-2 [data-lecture-waiting]')].map(item => item.textContent.trim() || 'seta')");
    await next();
    const after = await ev("[...document.querySelectorAll('#slide-2 [data-lecture-waiting]')].map(item => item.textContent.trim() || 'seta')");
    order.push(before.filter(text => !after.includes(text)).map(text => text.replace(/\s+/g, '')).join('+'));
  }
  assert.deepEqual(order, ['B', 'Primeiro', 'Segundodentro', 'A', 'seta']);

  // By hand, things of the same time go together, the ones of the start stay, and nothing takes the step back: paused, and while it plays.
  const shownNow = async () => [await ev("document.querySelector('main > section:not([hidden])').id"), await waiting()];
  for (const { name, left, first, html } of stepLessons) {
    await open(save(`${name}.html`, html));
    await next();
    await press('[data-narration]');
    await wait(async () => /\/ 0:0[56]$/.test((await state()).time), 'the audio of the steps');
    await press('[data-narration]');
    await move(0);
    await sleep(250);
    await ev('document.activeElement.blur()');
    const path = [];
    for (const playing of [false, true]) {
      if (playing) { await press('[data-narration]'); await ev('document.activeElement.blur()'); }
      assert.deepEqual(await shownNow(), ['slide-2', left[0]], `${name}: the start`);
      for (const expected of left.slice(1)) {
        await next();
        await sleep(350);
        assert.deepEqual(await shownNow(), ['slide-2', expected], `${name}: forward${playing ? ', playing' : ''}`);
        path.push(await place());
      }
      for (const expected of left.slice(0, -1).reverse()) {
        await back();
        await sleep(350);
        assert.deepEqual(await shownNow(), ['slide-2', expected], `${name}: back${playing ? ', playing' : ''}`);
      }
    }
    // The first forward step takes the audio to the time of what appeared.
    assert.ok(Math.abs(path[0] - first) < .05, `${name}: ${path}`);
    await press('[data-narration]');
    await ev('document.activeElement.blur()');
    await back();
    assert.deepEqual((await shownNow())[0], 'slide-1', `${name}: before the first, the slide before`);
  }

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

  // The times of the items, marked with the audio and changed by hand. Slide 1 has nothing that waits for a click.
  await ev("document.querySelector('[data-slide=\"slide-1\"]').click()");
  assert.deepEqual([await visible('#narration-mark'), /Um item por clique/.test(await ev("document.querySelector('#narration-cue-hint').textContent"))], [false, true]);
  const stepped = plain.replace('id="caixa-1"', 'id="caixa-1" data-appear="items"').replace('<p>Dois</p></div>', `<p>Dois</p><p>Três</p></div>${speech(['Um, dois, três.'], 3)}`);
  await ev('window.confirm = () => true');
  await choose('#lesson-file', [write('stepped.html', stepped)]);
  await wait(() => visible('#narration-mark'), 'the button of the times');
  const marker = () => ev("document.querySelector('#narration-mark').textContent");
  assert.equal(await marker(), 'Marcar tempos dos itens');
  await ev("document.querySelector('#narration-mark').click()");
  assert.equal(await marker(), 'Aparece agora: 1 de 3 · Um');
  assert.deepEqual([await visible('#narration-listen'), await visible('#narration-cancel')], [false, true]);
  await page.shot('narration-marking');
  // Nothing changes when it is given up.
  await sleep(300);
  await ev("document.querySelector('#narration-mark').click()");
  assert.equal(await marker(), 'Aparece agora: 2 de 3 · Dois');
  await ev("document.querySelector('#narration-cancel').click()");
  assert.deepEqual([await marker(), await ev("document.querySelector('#undo').disabled")], ['Marcar tempos dos itens', true]);
  await ev("document.querySelector('#narration-mark').click()");
  for (let index = 0; index < 3; index++) { await sleep(500); await ev("document.querySelector('#narration-mark').click()"); }
  await wait(async () => /3 tempos marcados/.test(await status()), 'the times');
  const times = () => ev("[...document.querySelectorAll('#narration-cue-list input')].map(input => input.valueAsNumber)");
  const found = await times();
  assert.ok(found.length === 3 && found[0] > .3 && found[1] - found[0] > .35 && found[2] - found[1] > .35 && found[2] < 2.6, `times ${found}`);
  await page.shot('narration-times');
  // An item stays between its neighbours.
  const change = (index, value) => ev(`(() => { const input = document.querySelectorAll('#narration-cue-list input')[${index}]; input.value = '${value}'; input.dispatchEvent(new Event('change')); })()`);
  await change(1, '0');
  assert.equal((await times())[1], (await times())[0]);
  await change(2, '2.5');
  assert.equal((await times())[2], 2.5);
  await ev("document.querySelector('#save-lesson').click()");
  await wait(() => ev('window.savedFiles.length > 1'), 'the lesson with the times');
  assert.match(await ev('window.savedFiles.at(-1).text()'), /<aside data-cues="[\d.]+ [\d.]+ 2\.5" data-role="narration" hidden>/);
  await ev(`${undo}.click()`);
  assert.notEqual((await times())[2], 2.5);
  await ev("document.querySelector('#narration-clear').click()");
  assert.deepEqual(await times(), []);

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

  // More items than times: it is said before marking.
  await ev("document.querySelector('#undo').click()");
  await choose('#lesson-file', [write('many.html', stepped.replace('<p>Um</p>', '<p>Um</p>'.repeat(199)))]);
  await wait(async () => /201 itens, e os tempos vão até 200/.test(await ev("document.querySelector('#narration-cue-hint').textContent")), 'the limit of the times');
  assert.equal(await visible('#narration-mark'), false);
  await choose('#lesson-file', [write('fits.html', stepped.replace('<p>Um</p>', '<p>Um</p>'.repeat(198)))]);
  await wait(() => visible('#narration-mark'), 'the most times');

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
