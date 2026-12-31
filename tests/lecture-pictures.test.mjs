// How long a lesson waits for the pictures of its applications (assets/js/lecture/pictures.js).
// With real frames, and what they draw, it is scripts/check-lecture-pdf-apps-browser.mjs.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { lecturePictures } from '../assets/js/lecture/pictures.js';

const TYPE = 'eevl-lesson-picture', SVG = { svg: '<svg/>', width: 10, height: 10 };

/** A lesson with frames that answer what the test says, when it says, and a clock of the test. */
function lesson(options) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const listeners = new Set(), timers = new Set();
  const window = {
    addEventListener: (type, listener) => { assert.equal(type, 'message'); listeners.add(listener); },
    removeEventListener: (type, listener) => listeners.delete(listener),
    setTimeout: (done, time) => { const timer = setTimeout(() => { timers.delete(timer); done(); }, time); timers.add(timer); return timer; },
    clearTimeout: timer => { timers.delete(timer); clearTimeout(timer); },
  };
  let give = null;
  const stopped = new Promise(resolve => { give = resolve; });
  const pictures = lecturePictures(window, options);
  const tell = (source, data) => { for (const listener of [...listeners]) listener({ source, data }); };
  return {
    pictures, tell, stop: give, left: () => [listeners.size, timers.size],
    async pass(time) { for (let done = 0; done < time; done += 1000) { mock.timers.tick(1000); await null; await null; } },
    frame() {
      const asked = [], source = { postMessage: data => asked.push(data) }, result = { ended: false };
      const start = () => { void pictures.ask({ contentWindow: source }, stopped).then(value => { result.ended = true; result.value = value; result.at = Date.now(); }); };
      return { start, result, source, asked, say: (data = {}) => tell(source, { type: TYPE, id: asked[0].id, ...data }) };
    },
  };
}
const each = (name, body) => test(name, async () => { try { await body(); } finally { mock.timers.reset(); } });

each('um quadro que responde, e um que nunca responde', async () => {
  const page = lesson(), good = page.frame(), silent = page.frame();
  good.start(); silent.start();
  assert.deepEqual([good.asked.length, silent.asked.length], [1, 1]);
  good.say();
  await page.pass(4000);
  good.say(SVG);
  await page.pass(1000);
  assert.equal(good.result.value.svg, '<svg/>');
  await page.pass(8000);
  assert.equal(silent.result.ended, false, 'O silêncio conta do último sinal do outro');
  await page.pass(1000);
  assert.deepEqual([silent.result.value, silent.result.at], [null, 14000]);
  assert.deepEqual(page.left(), [0, 0]);
});

each('quem disse que sabe tem mais tempo, e dizer de novo não dá mais', async () => {
  const page = lesson(), frame = page.frame();
  frame.start();
  await page.pass(2000);
  frame.say();
  for (let time = 0; time < 28000; time += 4000) { await page.pass(4000); frame.say(); }
  assert.equal(frame.result.ended, false);
  await page.pass(2000);
  assert.deepEqual([frame.result.value, frame.result.at], [null, 32000]);
  assert.deepEqual(page.left(), [0, 0]);
});

each('os sinais dos outros não passam do prazo total', async () => {
  const page = lesson(), silent = page.frame();
  silent.start();
  for (let time = 0; time < 120000; time += 8000) {
    assert.equal(silent.result.ended, false, String(time));
    const other = page.frame();
    other.start(); other.say(); other.say(SVG);
    await page.pass(8000);
  }
  assert.deepEqual([silent.result.value, silent.result.at, page.pictures.over], [null, 120000, true]);
  // One that opened too late is not waited for.
  const late = page.frame();
  late.start();
  await null; await null;
  assert.deepEqual([late.result.value, late.result.at], [null, 120000]);
  assert.deepEqual(page.left(), [0, 0]);
});

each('enquanto um quadro abre, o silêncio dos outros não conta', async () => {
  const page = lesson(), slow = page.frame();
  slow.start();
  for (let time = 0; time < 25000; time += 1000) { page.pictures.opening(); await page.pass(1000); }
  assert.equal(slow.result.ended, false);
  slow.say(); slow.say(SVG);
  await page.pass(1000);
  assert.equal(slow.result.value.svg, '<svg/>');
});

each('cancelar termina todos na hora, e não deixa nada', async () => {
  const page = lesson(), frames = [page.frame(), page.frame()];
  for (const frame of frames) frame.start();
  frames[0].say();
  await page.pass(1000);
  page.stop();
  await null; await null; await null;
  assert.deepEqual(frames.map(({ result }) => [result.ended, result.value, result.at]), [[true, null, 1000], [true, null, 1000]]);
  assert.deepEqual(page.left(), [0, 0]);
});

each('só vale a resposta da própria janela, com o próprio pedido', async () => {
  const page = lesson(), frame = page.frame(), other = page.frame();
  frame.start();
  const { id } = frame.asked[0];
  page.tell(other.source, { type: TYPE, id, ...SVG });
  page.tell(frame.source, { type: TYPE, id: 'outro', ...SVG });
  page.tell(frame.source, null);
  await page.pass(1000);
  assert.equal(frame.result.ended, false);
  // It could not make it: said, and not waited for.
  frame.say({ svg: null });
  await page.pass(1000);
  assert.equal(frame.result.value.svg, null);
});
