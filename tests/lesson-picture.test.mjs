import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerPictures, isAround } from '../assets/js/lesson-picture-ask.js';
import { settled } from '../assets/js/lesson-picture.js';
import { PICTURE_MESSAGE } from '../assets/js/lesson-picture-message.js';

/** A window in a frame of the lesson, which is in a frame of the editor. */
function windows() {
  const editor = { name: 'editor' };
  editor.parent = editor;
  const lesson = { parent: editor, sent: [], postMessage(message, origin) { this.sent.push([message, origin]); } };
  const listeners = [];
  const host = { parent: lesson, addEventListener: (type, listener) => { assert.equal(type, 'message'); listeners.push(listener); } };
  return { editor, lesson, host, tell: (data, source) => listeners.forEach(listener => listener({ data, source })) };
}

test('Retrato: só a janela da aula, ou uma em volta dela, é atendida', () => {
  const { editor, lesson, host } = windows();
  assert.equal(isAround(lesson, host), true);
  assert.equal(isAround(editor, host), true);
  assert.equal(isAround(host, host), false);
  assert.equal(isAround({ parent: lesson }, host), false, 'Outro quadro da mesma aula não pede');
  assert.equal(isAround(null, host), false);
});

test('Retrato: a aplicação avisa que vai responder, e a falha também é uma resposta', async () => {
  const { editor, lesson, host, tell } = windows();
  answerPictures(host);
  for (const [data, source] of [[null, lesson], ['x', lesson], [{ type: 'outra', id: 'a' }, lesson], [{ type: PICTURE_MESSAGE }, lesson], [{ type: PICTURE_MESSAGE, id: '<x>' }, lesson],
    [{ type: PICTURE_MESSAGE, id: 'a'.repeat(65) }, lesson], [{ type: PICTURE_MESSAGE, id: 'a' }, null], [{ type: PICTURE_MESSAGE, id: 'a' }, { parent: lesson }]]) tell(data, source);
  assert.deepEqual(lesson.sent, []);
  // The code of the lesson runs in the window of the editor, and the answer goes to the window that holds the frame.
  tell({ type: PICTURE_MESSAGE, id: 'p1' }, editor);
  assert.deepEqual(lesson.sent, [[{ type: PICTURE_MESSAGE, id: 'p1' }, '*']]);
  // There is no page here to take a picture of.
  for (let turn = 0; turn < 200 && lesson.sent.length < 2; turn++) await new Promise(resolve => { setTimeout(resolve, 10); });
  assert.deepEqual(lesson.sent[1], [{ type: PICTURE_MESSAGE, id: 'p1', svg: null, width: 0, height: 0 }, '*']);
});

/** A page whose changes and pending elements the test decides. */
function changing() {
  const page = { pending: false, change: null, document: { documentElement: {}, querySelector: selector => { assert.equal(selector, '[data-picture="wait"]'); return page.pending ? {} : null; } } };
  page.MutationObserver = class { constructor(told) { page.change = told; } observe() {} disconnect() { page.change = null; } };
  return page;
}
const pause = time => new Promise(resolve => { setTimeout(resolve, time); });

test('Retrato: espera quem diz que ainda está carregando, e o que ele desenha depois', async () => {
  const page = changing(), times = { quiet: 40, limit: 120, patience: 2000 };
  let ended = false;
  page.pending = true;
  const waiting = settled(page, times).then(() => { ended = true; });
  await pause(300);
  assert.equal(ended, false, 'Parada, e passou do limite: ainda carrega');
  page.pending = false;
  page.change();
  await waiting;
  // One that never says it is ready does not hold the picture.
  const stuck = changing();
  stuck.pending = true;
  const from = Date.now();
  await settled(stuck, { ...times, patience: 200 });
  assert.ok(Date.now() - from >= 190);
});

test('Retrato: uma página que não para de mudar tem limite, e a parada não espera por ele', async () => {
  const page = changing(), beat = setInterval(() => page.change?.(), 10);
  const from = Date.now();
  await settled(page, { quiet: 60, limit: 200 });
  clearInterval(beat);
  assert.ok(Date.now() - from >= 190);
  const still = Date.now();
  await settled(changing(), { quiet: 30, limit: 5000 });
  assert.ok(Date.now() - still < 2000);
});
