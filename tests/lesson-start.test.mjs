import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { connectLesson, createLessonAsk, flowFromLesson, joinLessonGroup, lessonFigures, lessonFlow, LESSON_MESSAGES, lessonRun, lessonRunOf, LESSON_START, readLessonStart, validLessonStart } from '../assets/js/lesson-start.js';
import { summarizeSignals } from '../assets/js/fastsim/workspace-summary.js';
import { createLiveBuffer, liveSignals } from '../assets/js/fastsim/live-buffer.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('a simulation knows from its address that it is in a slide, and whether the teacher prepares it', () => {
  assert.equal(readLessonStart(''), null);
  assert.equal(readLessonStart('?lesson=0'), null);
  assert.deepEqual(readLessonStart('?lesson=1&lang=pt-BR&theme=dark'), { lang: 'pt-BR', theme: 'dark', setup: false, part: '', figure: 1, vars: null, group: '' });
  assert.deepEqual(readLessonStart('?lesson=1&setup=1&theme=blue&part=figure'), { lang: '', theme: '', setup: true, part: '', figure: 1, vars: null, group: '' });
});

test('in a slide each frame shows one part: which figure, which rows of the workspace, and the group of its simulation', () => {
  assert.deepEqual(readLessonStart('?lesson=1&part=figure&figure=2&group=s3-a1'), { lang: '', theme: '', setup: false, part: 'figure', figure: 2, vars: null, group: 's3-a1' });
  const ws = readLessonStart('?lesson=1&part=workspace&vars=' + encodeURIComponent('Vo, iL ,Vo,,'));
  assert.deepEqual(ws.vars, ['Vo', 'iL']);
  assert.deepEqual(readLessonStart('?lesson=1&part=workspace&vars=').vars, []);
  const odd = readLessonStart('?lesson=1&part=Fig<1>&figure=0&group=a%20b');
  assert.equal(odd.part, '', 'an unknown word: the first part of the application');
  assert.equal(odd.figure, 1);
  assert.equal(odd.group, '', 'a group of letters, digits, _ and - only');
});

test('the parts of one simulation talk in their group: run, edit and Back to the start, never to themselves', () => {
  const channels = [];
  class Channel {
    constructor(name) { this.name = name; channels.push(this); }
    postMessage(data) { for (const c of channels) if (c !== this && c.name === this.name && !c.closed) c.onmessage?.({ data }); }
    close() { this.closed = true; }
  }
  const got = { a: [], b: [], c: [] };
  let clock = 0;
  const now = () => ++clock;
  const a = joinLessonGroup('s1', m => got.a.push(m), { Channel, now });
  const b = joinLessonGroup('s1', m => got.b.push(m), { Channel, now });
  joinLessonGroup('s2', m => got.c.push(m), { Channel, now });
  assert.equal(joinLessonGroup('', () => {}, { Channel }), null, 'a frame alone');
  assert.equal(joinLessonGroup('s1', () => {}, { Channel: null }), null, 'no channel in the browser');
  assert.equal(channels[0].name, 'eevl-lesson-s1');
  a.send({ type: 'model', model: 'evlm m' });
  a.send({ type: 'other' });
  b.send({ type: 'restore' });
  assert.deepEqual(got.b, [{ type: 'model', model: 'evlm m', at: 1 }]);
  assert.deepEqual(got.a, [{ type: 'restore', at: 3 }]);
  assert.deepEqual(got.c, [], 'another simulation of the lesson hears nothing');
  // A message that comes after a newer one, sent or heard, is left out: a late result never covers Back to the start.
  channels[1].onmessage({ data: { type: 'state', state: {}, at: 2 } });
  assert.equal(got.b.length, 1, 'older than the Back to the start that b sent');
  channels[0].onmessage({ data: { type: 'state', state: {}, at: 2 } });
  assert.equal(got.a.length, 1, 'older than the Back to the start that a heard');
  channels[0].onmessage({ data: { type: 'state', state: {} } });
  assert.equal(got.a.length, 1, 'a message without its moment');
  // An edit being typed counts from its moment, before it is sent.
  const sentBefore = clock + 1;
  clock += 5; b.touch();
  channels[1].onmessage({ data: { type: 'state', state: {}, at: sentBefore } });
  assert.equal(got.b.length, 1, 'a result sent before the edit is left out');
  a.send({ type: 'live', model: 'evlm m', figures: { figures: [] } });
  assert.equal(got.b.at(-1).type, 'live', 'the figures of a run in progress');
  // A part opened later asks; the answer goes to the group like any state, with the part it is for.
  a.send({ type: 'ask', id: 'x1' });
  assert.deepEqual(got.b.at(-1), { type: 'ask', id: 'x1', at: clock });
  // Nothing to send: said, and it leaves the order of the others as it was.
  const before = clock;
  clock += 5; b.send({ type: 'same', to: 'x1' });
  assert.deepEqual([got.a.at(-1).type, got.a.at(-1).to], ['same', 'x1']);
  const heard = got.a.length;
  channels[0].onmessage({ data: { type: 'state', state: {}, to: 'x1', at: before } });
  assert.equal(got.a.length, heard + 1, 'the state of another part, sent before that, still counts');
  b.close(); a.send({ type: 'restore' });
  assert.equal(got.b.length, 3);
});

test('the power flow of the regions goes in a lesson as JSON and comes back as the map of region-flow.js', () => {
  const results = new Map([['R1', { result: { region: 'R1', ok: true, v: Float64Array.of(1, 0.98) }, signature: 'abc' }]]);
  const kept = lessonFlow(results);
  assert.deepEqual(kept, [['R1', { result: { region: 'R1', ok: true, v: [1, 0.98] }, signature: 'abc' }]]);
  assert.deepEqual(flowFromLesson(JSON.parse(JSON.stringify(kept))), new Map(kept));
  assert.equal(lessonFlow(new Map()), null);
  assert.equal(lessonFlow(null), null);
  for (const odd of [null, [], [['R1']], [[1, {}]], 'x']) assert.equal(flowFromLesson(odd), null, JSON.stringify(odd));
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
  // The lesson is presented in a frame of its editor, the window at the top.
  const editor = {};
  editor.parent = editor;
  const lesson = { parent: editor, postMessage: (message, origin) => posted.push({ message, origin }) };
  const host = { parent: lesson, addEventListener: (type, fn) => type === 'message' && listeners.push(fn) };
  const deliver = (source, data) => listeners.forEach(fn => fn({ source, data }));
  return { host, lesson, editor, posted, deliver };
}

test('the lesson gives the start, the teacher saves one, and Back to the start goes to the last of them', () => {
  const { host, lesson, editor, posted, deliver } = frame();
  const opened = [];
  let screen = { app: 'fast-sim', model: 'evlm 1\nmodel a', figures: null };
  let told = null;
  const connection = connectLesson({ host, apply: (state, { others } = {}) => { opened.push(state); told = others; }, capture: () => screen });
  connection.ready({ parts: ['circuit', 'figure', 'Bad part'] });
  assert.deepEqual(posted[0], { message: { type: LESSON_MESSAGES.ready, parts: ['circuit', 'figure'] }, origin: '*' }, 'the parts that the application offers, as words');
  assert.equal(connection.restore(), false, 'no start yet');
  // Only the window that holds the frame (or one around it) gives a start, with the version of this protocol.
  deliver({}, { type: LESSON_MESSAGES.start, state: { version: 1, model: 'x' } });
  deliver(host, { type: LESSON_MESSAGES.start, state: { version: 1, model: 'x' } });
  deliver(lesson, { type: LESSON_MESSAGES.start, state: { version: 9, model: 'x' } });
  deliver(lesson, { type: 'other', state: { version: 1 } });
  assert.equal(opened.length, 0);
  const start = { version: 1, model: 'evlm 1\nmodel b', figures: null };
  deliver(lesson, { type: LESSON_MESSAGES.start, state: start });
  assert.deepEqual(opened, [start]);
  assert.equal(connection.restore(), true);
  assert.deepEqual(opened.at(-1), start);
  // The editor around the lesson gives the start from its own window.
  const fromEditor = { version: 1, model: 'evlm 1\nmodel c', figures: null };
  deliver(lesson, { type: LESSON_MESSAGES.start, state: start });
  assert.equal(told, undefined, 'a lesson that does not say it');
  for (const odd of [true, -1, 1.5, '2']) { deliver(lesson, { type: LESSON_MESSAGES.start, state: start, others: odd }); assert.equal(told, undefined); }
  deliver(lesson, { type: LESSON_MESSAGES.start, state: start, others: 2 });
  assert.equal(told, 2, 'two parts are open');
  deliver(editor, { type: LESSON_MESSAGES.start, state: fromEditor });
  assert.deepEqual(opened.at(-1), fromEditor);
  deliver(lesson, { type: LESSON_MESSAGES.start, state: start });
  const saved = connection.save();
  assert.deepEqual(posted.at(-1).message, { type: LESSON_MESSAGES.save, state: { ...screen, version: 1 } });
  assert.deepEqual(saved, { ...screen, version: 1 });
  connection.restore();
  assert.deepEqual(opened.at(-1), saved, 'Back to the start goes to what was saved');
  screen = null;
  assert.equal(connection.save(), null, 'nothing to save: nothing goes to the lesson');
  assert.equal(posted.filter(p => p.message.type === LESSON_MESSAGES.save).length, 1);
});

test('how a slide runs: as the teacher saved it, else live only when the model has commands', () => {
  const off = {live: false, continuous: false, window: 1, realtime: false};
  assert.deepEqual(lessonRun(), off);
  assert.deepEqual(lessonRun({live: 1, continuous: 'yes', window: -2, realtime: null}), off, 'only true switches something on, and the window is a positive number');
  const saved = {live: false, continuous: true, window: 2.5, realtime: true};
  assert.deepEqual(lessonRunOf({run: saved}, true), saved, 'the choice of the teacher wins over the widgets');
  assert.deepEqual(lessonRunOf({}, true), {...off, live: true});
  for (const state of [{}, null, undefined, {run: 'live'}]) assert.deepEqual(lessonRunOf(state, false), off);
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

test('FastSim in a slide: one part per frame, the language and theme of the lesson, no service worker, the bar of the lesson', async () => {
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
  assert.match(app, /const LESSON_PARTS = \['circuit', 'figure', 'workspace', 'params'\];/);
  assert.match(app, /lesson\.ready\(\{parts: LESSON_PARTS\}\);/);
  assert.match(app, /lessonGroup = joinLessonGroup\(lessonStart\.group,/);
  assert.match(app, /workspace: wsPanel\.rows\(\), flow: lessonFlow\(regionFlow\?\.capture\(\)\)/);
  assert.match(app, /regionFlow\?\.restore\(flowFromLesson\(state\.flow\)\)/);
  // Every analysis shares its result with the other parts: the transient run (also a live one that is stopped), its analysis, the sweeps, the RMS dynamics and the flow.
  assert.equal(app.match(/\n\s*lessonRunEnded\(\);/g).length, 6);
  for (const done of ["'run.sweepDone', {ms}));\n      lessonRunEnded();", "tourEvent('sim:finished');\n      lessonRunEnded();\n    }", "syncRegionFlow(); tourEvent('sim:finished');\n      lessonRunEnded();"]) assert.ok(app.includes(done), done);
  for (const part of ['circuit', 'figure', 'workspace', 'params']) assert.match(css, new RegExp(`:root\\[data-lesson-part\\]\\[data-lesson-part=${part}\\]`), part);
  assert.match(css, /:root:hover \.fs-part-bar,\.fs-part-bar:focus-within,:root\.fs-part-shown \.fs-part-bar/);
  for (const lang of ['pt-BR', 'en', 'es']) for (const key of ['lesson.restore', 'lesson.restoreTip', 'lesson.save', 'lesson.saveTip', 'lesson.restored', 'lesson.noStart', 'lesson.saved', 'lesson.notSaved', 'lesson.waitRun', 'lesson.widgetStopped'])
    assert.ok(locales[lang][key], `${lang} ${key}`);
});

test('a live run that was stopped, as signals: vectors together again, and the counts and values of the samples held', () => {
  const b = createLiveBuffer({maxPoints: 20}), t = Array.from({length: 1000}, (_, i) => i);
  b.append(t, {y: Float64Array.from(t, (v) => (v === 999 ? 0.5 : v % 2)), v: [Float64Array.from(t), Float64Array.from(t, (x) => -x)], d: Float64Array.of(7, 8)}, {d: [100, 900]});
  const s = liveSignals(b);
  assert.equal(s.t.length, 1000); assert.ok(Object.entries(s.signals).every(([k, y]) => [y].flat().every((c) => c.length === (s.times[k] ?? s.t).length)), 'every column follows its instants'); assert.deepEqual(Object.keys(s.signals).sort(), ['d', 'v', 'y']);
  assert.equal(s.signals.y.at(-1), 0.5); assert.deepEqual([s.signals.v.length, s.signals.v[0].at(-1), s.signals.v[1].at(-1)], [2, 999, -999]);
  assert.deepEqual([[...s.signals.d], [...s.times.d]], [[7, 8], [100, 900]]);
  assert.deepEqual(liveSignals(createLiveBuffer()), {t: new Float64Array(0), signals: {}, times: {}});
});

test('a live run that was stopped: the workspace counts the samples of each signal', () => {
  const rows = (b) => { const s = liveSignals(b); return summarizeSignals(s.t, s.signals).map((r) => [r.name, r.rows, r.cols, r.min, r.max, r.last]); };
  // Only discrete signals: the common time is empty in the plot, and the workspace is not.
  const only = createLiveBuffer({maxPoints: 4});
  only.append(Float64Array.from([0, 1, 2, 3, 4, 5, 6, 7]), {d: Float64Array.of(1, 2, 3)}, {d: Float64Array.of(0, 3, 6)});
  assert.deepEqual(rows(only), [['d', 3, 1, 1, 3, 3]]);
  // Continuous and discrete, a vector with columns of different extremes, more samples than the plot draws.
  const mixed = createLiveBuffer({maxPoints: 4}), t = Array.from({length: 40}, (_, i) => i), td = t.filter((x) => x % 4 === 0);
  mixed.append(t, {u: Float64Array.from(t), v: [Float64Array.from(td, (x) => Math.sin(x)), Float64Array.from(td)]}, {v: td});
  assert.deepEqual(rows(mixed).map((r) => r.slice(0, 3)), [['u', 40, 1], ['v', 10, 2]]);
  assert.deepEqual(rows(mixed)[1].slice(4), [36, 36]);
  // A sampling period longer than the window: the plot has no point, and the last sample is still the value of the signal.
  const slow = createLiveBuffer({windowSec: 1});
  slow.append([0, 1, 2, 3], {d: Float64Array.of(5)}, {d: [0]});
  assert.deepEqual(slow.snapshot().series.d, []); assert.deepEqual(rows(slow), [['d', 1, 1, 5, 5, 5]]);
  // A buffer that compacts itself keeps the last instant.
  const long = createLiveBuffer({hardLimit: 10});
  long.append(t, {u: Float64Array.from(t)});
  assert.equal(rows(long)[0].at(-1), 39); assert.equal(rows(long)[0][1], long.length);
});

/** A part that asks: what it sent, and whether the page is marked for the picture. */
function asker(options = {}) {
  const part = { sent: [], marked: false, answered: [] };
  part.ask = createLessonAsk({ send: message => part.sent.push(message), mark: waiting => { part.marked = waiting; }, ...options });
  part.start = others => { part.ask.start(others); part.to = part.sent.find(({ type }) => type === 'ask')?.id; };
  part.gets = message => part.ask.takes({ to: part.to, ...message });
  return part;
}

test('a part opened later waits for all the parts that the lesson counted, and not for the first one that has nothing to send', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const part = asker();
    part.start(3);
    assert.deepEqual([part.sent.map(({ type }) => type), part.marked], [['ask'], true]);
    // One has nothing, and says it twice; another one is busy. The state comes long after them.
    assert.equal(part.gets({ type: 'same', from: 'a' }), false);
    part.gets({ type: 'same', from: 'a' });
    part.gets({ type: 'same', from: 'b' });
    part.ask.takes({ type: 'same', from: 'c', to: 'other' });
    mock.timers.tick(5000);
    assert.equal(part.marked, true);
    assert.equal(part.gets({ type: 'state', state: {} }), true);
    assert.equal(part.marked, false);
    assert.equal(part.gets({ type: 'state', state: {} }), false, 'only once');
    // Nobody has anything new.
    const none = asker();
    none.start(2);
    none.gets({ type: 'same', from: 'a' });
    assert.equal(none.marked, true);
    none.gets({ type: 'same', from: 'b' });
    assert.equal(none.marked, false);
    assert.equal(none.gets({ type: 'state', state: {} }), true, 'one that was busy still sends what it has');
    // One was closed: the wait has an end.
    const gone = asker({ wait: 4000 });
    gone.start(2);
    gone.gets({ type: 'same', from: 'a' });
    mock.timers.tick(3999);
    assert.equal(gone.marked, true);
    mock.timers.tick(1);
    assert.deepEqual([gone.marked, gone.gets({ type: 'state', state: {} })], [false, false]);
  } finally { mock.timers.reset(); }
});

test('the first part, Back to the start, and a part that is asked before it knows', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const first = asker(), told = [];
    first.start(0);
    assert.equal(first.marked, false, 'nobody to wait for');
    first.ask.answer(false, () => told.push('first'));
    assert.deepEqual(told, ['first']);
    // The second one still does not know: it answers the third one only then, or at once when something was done in it.
    const second = asker();
    second.start(1);
    second.ask.answer(false, () => told.push('second'));
    assert.deepEqual(told, ['first']);
    second.ask.answer(true, () => told.push('changed'));
    assert.deepEqual(told, ['first', 'changed']);
    second.gets({ type: 'same', from: 'first' });
    assert.deepEqual(told, ['first', 'changed', 'second']);
    // Back to the start: no other question, and a late answer does not count.
    const back = asker();
    back.start(1);
    back.start();
    assert.deepEqual([back.marked, back.sent.length, back.gets({ type: 'state', state: {} })], [false, 1, false]);
    // A lesson that does not count the parts marks nothing, and takes the answer as before.
    const old = asker();
    old.start(undefined);
    assert.equal(old.marked, false);
    assert.equal(old.gets({ type: 'state', state: {} }), true);
    // Each part has its own name.
    first.ask.same('x'); second.ask.same('x');
    const [one, two] = [first, second].map(({ sent }) => sent.at(-1));
    assert.deepEqual([one.type, one.to, one.from === two.from], ['same', 'x', false]);
  } finally { mock.timers.reset(); }
});
