import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { connectLesson, lessonFigures, LESSON_MESSAGES, LESSON_START, readLessonStart, validLessonStart } from '../assets/js/lesson-start.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('a simulation knows from its address that it is in a slide, and whether the teacher prepares it', () => {
  assert.equal(readLessonStart(''), null);
  assert.equal(readLessonStart('?lesson=0'), null);
  assert.deepEqual(readLessonStart('?lesson=1&lang=pt-BR&theme=dark'), { lang: 'pt-BR', theme: 'dark', setup: false });
  assert.deepEqual(readLessonStart('?lesson=1&setup=1&theme=blue'), { lang: '', theme: '', setup: true });
});

test('the figures that go in a lesson: curves reduced, fewer digits, plain arrays, the figures on the screen untouched', () => {
  const n = 20000;
  const x = Float64Array.from({ length: n }, (_, i) => i / 3);
  const y = Float64Array.from({ length: n }, (_, i) => Math.sin(i / 100) + (i === 12345 ? 50 : 0));
  const state = { active: 2, figures: [{ id: 2, pins: [{ x: 1 / 3 }], spec: { id: 2, sgtitle: 'Saída', axes: [{ title: 'y', traces: [{ name: 'y', x, y, colorIndex: 1 }, { name: 'small', x: [0, 1 / 3], y: [NaN, 2] }] }] } }] };
  const kept = lessonFigures(state);
  const [big, small] = kept.figures[0].spec.axes[0].traces;
  assert.ok(Array.isArray(big.x) && big.x.length <= LESSON_START.maxPoints && big.x.length === big.y.length);
  assert.ok(big.y.some(v => v > 49), 'decimate keeps the envelope, with the peak');
  assert.equal(small.x[1], 0.333333, 'six significant digits');
  assert.equal(small.y[0], null, 'a gap of the curve stays a gap');
  assert.equal(kept.figures[0].pins[0].x, 1 / 3, 'single numbers stay as they are');
  assert.equal(kept.figures[0].spec.sgtitle, 'Saída');
  assert.equal(kept.active, 2);
  assert.equal(state.figures[0].spec.axes[0].traces[0].x.length, n, 'the figures on the screen keep all their points');
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(kept)));
  assert.equal(lessonFigures(null), null);
});

/** A frame inside a lesson: what it posts and the messages that reach it. */
function frame() {
  const listeners = [], posted = [];
  const lesson = { postMessage: (message, origin) => posted.push({ message, origin }) };
  const host = { parent: lesson, addEventListener: (type, fn) => type === 'message' && listeners.push(fn) };
  const deliver = (source, data) => listeners.forEach(fn => fn({ source, data }));
  return { host, lesson, posted, deliver };
}

test('the lesson gives the start, the teacher saves one, and Back to the start goes to the last of them', () => {
  const { host, lesson, posted, deliver } = frame();
  const opened = [];
  let screen = { app: 'fast-sim', model: 'evlm 1\nmodel a', figures: null };
  const connection = connectLesson({ host, apply: state => opened.push(state), capture: () => screen });
  connection.ready();
  assert.deepEqual(posted[0], { message: { type: LESSON_MESSAGES.ready }, origin: '*' });
  assert.equal(connection.restore(), false, 'no start yet');
  // Only the window that holds the frame gives a start, with the version of this protocol.
  deliver({}, { type: LESSON_MESSAGES.start, state: { version: 1, model: 'x' } });
  deliver(lesson, { type: LESSON_MESSAGES.start, state: { version: 9, model: 'x' } });
  deliver(lesson, { type: 'other', state: { version: 1 } });
  assert.equal(opened.length, 0);
  const start = { version: 1, model: 'evlm 1\nmodel b', figures: null };
  deliver(lesson, { type: LESSON_MESSAGES.start, state: start });
  assert.deepEqual(opened, [start]);
  assert.equal(connection.restore(), true);
  assert.deepEqual(opened.at(-1), start);
  const saved = connection.save();
  assert.deepEqual(posted.at(-1).message, { type: LESSON_MESSAGES.save, state: { ...screen, version: 1 } });
  assert.deepEqual(saved, { ...screen, version: 1 });
  connection.restore();
  assert.deepEqual(opened.at(-1), saved, 'Back to the start goes to what was saved');
  screen = null;
  assert.equal(connection.save(), null, 'nothing to save: nothing goes to the lesson');
  assert.equal(posted.filter(p => p.message.type === LESSON_MESSAGES.save).length, 1);
});

test('a page that is not in a frame talks to no one', () => {
  const listeners = [];
  const host = { addEventListener: (type, fn) => listeners.push(fn) };
  host.parent = host;
  const connection = connectLesson({ host, apply: () => assert.fail('no start'), capture: () => ({}) });
  connection.ready();
  listeners.forEach(fn => fn({ source: host, data: { type: LESSON_MESSAGES.start, state: { version: 1 } } }));
  assert.equal(connection.start, null);
  assert.equal(validLessonStart([]), null);
});

test('FastSim in a slide: lean view, the language and theme of the lesson, no service worker, the bar of the lesson by Run', async () => {
  const app = await read('experiments/fast-sim/app.js'), css = await read('experiments/fast-sim/fast-sim.css');
  const locales = JSON.parse(await read('experiments/fast-sim/locales.json'));
  assert.match(app, /const lessonStart = readLessonStart\(location\.search\);/);
  assert.match(app, /if \(!lessonStart\) registerPWA\(\);/);
  assert.match(app, /if \(lessonStart\) setupLessonStart\(\);\n\s*else if \(linkedExample\)/);
  assert.match(app, /\$\('#run-progress'\)\.after\(bar\);/);
  assert.match(app, /figures: lessonFigures\(figures\.exportState\(\)\)/);
  // The choices of the reader on the site are not changed by the lesson.
  assert.match(app, /if \(!lessonStart\) store\.set\('eevl-language', lang\);/);
  assert.match(app, /if \(!lessonStart\) store\.set\('eevl-theme', theme\);/);
  assert.match(css, /:root\[data-lesson-start\]:not\(\[data-lesson-setup\]\) \.ce-toolbar>:not\(#run-sim,#pause-sim,#stop-sim,#run-progress,\.fs-lesson-bar\)\{display:none!important\}/);
  for (const lang of ['pt-BR', 'en', 'es']) for (const key of ['lesson.restore', 'lesson.restoreTip', 'lesson.save', 'lesson.saveTip', 'lesson.restored', 'lesson.noStart', 'lesson.saved', 'lesson.notSaved', 'lesson.waitRun'])
    assert.ok(locales[lang][key], `${lang} ${key}`);
});
