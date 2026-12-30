// The adapter of the SCORM trial (scripts/benchmarks/lecture-scorm) with an LMS of a few lines, that repeats what the real Moodle showed. No browser here:
// the lesson in a Moodle is scripts/benchmarks/lecture-scorm/moodle.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLectureAnswers } from '../assets/js/lecture/question-answers.js';
import { lectureScorm } from '../scripts/benchmarks/lecture-scorm/adapter.js';

const LESSON = 'ab'.repeat(16), KEY = `eevl-lecture-answers/1/${LESSON}`;
const rules = createLectureAnswers();
const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise(done => { setImmediate(done); }); };

/** One attempt of one activity, as Moodle keeps it. */
const attempt = (student = '7') => ({ 'cmi.core.student_id': student, 'cmi.core.student_name': 'Ana', 'cmi.core.lesson_status': 'not attempted', 'cmi.core.credit': 'credit', 'cmi.core.lesson_mode': 'normal' });
/** What the student of a browser has: the network, and the two storages, that all the lessons of a site divide. */
const browser = () => {
  const area = (data = new Map()) => ({ data, getItem: name => data.get(name) ?? null, setItem: (name, value) => data.set(name, String(value)), removeItem: name => data.delete(name) });
  return { online: true, head: null, sessionStorage: area(), localStorage: area() };
};

/** `values`: the attempt in the server. Moodle takes a value as sent before it is, never sends it again, and says "true" when it used sendBeacon. */
function lms(values, tab, { opens = () => 'true', refuses = () => false } = {}) {
  let waiting = {};
  const seen = { ...values };
  return {
    LMSInitialize: () => opens(), LMSGetLastError: () => '0', LMSGetValue: name => seen[name] ?? '',
    LMSSetValue(name, value) { seen[name] = value; waiting[name] = value; return 'true'; },
    LMSCommit(_empty, above) { const sent = waiting; waiting = {}; if (!tab.online) return above.navigator.sendBeacon() && 'true'; if (refuses()) return 'false'; Object.assign(values, sent); return 'true'; },
    LMSFinish() { if (tab.online && !refuses()) Object.assign(values, waiting); waiting = {}; return 'true'; },
  };
}

const element = (tag, attrs = {}, children = []) => ({
  localName: tag, nodeType: 1, id: attrs.id ?? '', childNodes: children, dataset: {}, style: {}, hidden: false, textContent: '', listeners: {},
  getAttributeNames: () => Object.keys(attrs), getAttribute: name => attrs[name] ?? null, setAttribute() {}, append() {}, addEventListener(type, listener) { this.listeners[type] = listener; },
});
const text = data => ({ nodeType: 3, data });
const question = id => element('div', { id, 'data-role': 'question', 'data-question': 'truefalse', 'data-answer': 'true' }, [element('div', { 'data-part': 'statement' }, [element('p', {}, [text('Enunciado.')])])]);

/** Opens the lesson, with two questions. `api` is null out of an LMS. */
async function enter(tab, api, { path = '/pluginfile.php/31/mod_scorm/content/1/index.html', framed = !!api, blocked = null } = {}) {
  const made = [], timers = new Map(), listeners = {};
  let count = 0;
  const main = { dataset: { lessonId: LESSON }, querySelectorAll: () => [question('a'), question('b')] };
  const window = {
    location: { href: `http://moodle${path}`, pathname: path, reload() {} }, console: { warn() {} }, opener: null, sessionStorage: tab.sessionStorage, localStorage: tab.localStorage,
    document: { querySelector: () => main, createElement: tag => { const item = element(tag); made.push(item); return item; }, body: { append() {} } },
    // The timers of the adapter only run when the test says so, but for the ones of zero.
    setTimeout: (run, time) => { count += 1; timers.set(count, { run, time }); if (!time) { const own = count; setImmediate(() => { if (timers.delete(own)) run(); }); } return count; },
    clearTimeout: id => timers.delete(id), addEventListener: (type, listener) => { listeners[type] = listener; },
  };
  if (blocked) for (const name of ['sessionStorage', ...(blocked.get ? ['localStorage'] : [])]) Object.defineProperty(window, name, { configurable: true, ...blocked });
  const above = { API: undefined, navigator: { sendBeacon: () => true }, AbortController, fetch: (...args) => (tab.head ? tab.head(...args) : tab.online ? Promise.resolve({ ok: true, redirected: false }) : Promise.reject(new Error('offline'))) };
  if (api) above.API = { ...api, LMSCommit: empty => api.LMSCommit(empty, above) };
  above.parent = above;
  window.parent = framed ? above : window;
  lectureScorm(window, rules);
  await settle();
  const [notice, words] = made;
  return {
    window, notice: () => [notice.dataset.scormNotice, words.textContent], answers: () => JSON.parse(window.localStorage.getItem(KEY) ?? '{}'),
    async write(answers) { window.localStorage.setItem(KEY, JSON.stringify(answers)); await settle(); },
    /** The timers of up to `limit` ms. */
    async pass(limit) { for (const [id, { run, time }] of [...timers]) if (time <= limit && timers.delete(id)) run(); await settle(); },
    async leave() { listeners.pagehide?.(); await settle(); },
  };
}
const RIGHT = { tries: 1, answer: true, checked: true, done: true };
const waits = tab => [...tab.sessionStorage.data.keys()].filter(name => name.startsWith('eevl-lecture-scorm/')).length;

test('a nota chega ao registro, e a tentativa continua ao reabrir', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab));
  assert.equal(page.notice()[0], 'ready');
  assert.deepEqual([server['cmi.core.score.raw'], server['cmi.core.lesson_status'], JSON.parse(server['cmi.suspend_data']).turn], [undefined, 'incomplete', 0], 'Quem só abre fica sem nota, e a tentativa já tem nome');
  await page.write({ a: RIGHT });
  assert.deepEqual([page.notice()[0], server['cmi.core.score.raw']], ['saved', '50']);
  await page.leave();
  page = await enter(tab, lms(server, tab));
  assert.deepEqual([page.answers(), waits(tab)], [{ a: RIGHT }, 0]);
});

test('o que ficou na aba volta para a mesma tentativa, e para nenhuma outra', async () => {
  const tab = browser(), first = attempt(), second = attempt(), other = attempt();
  let page = await enter(tab, lms(first, tab));
  tab.online = false;
  await page.write({ a: RIGHT });
  assert.equal(page.notice()[0], 'failed');
  assert.match(page.notice()[1], /guardadas nesta aba/);
  await page.leave();
  tab.online = true;
  // Another attempt, and the same package in another activity: both begin with nothing.
  for (const server of [second, other]) {
    page = await enter(tab, lms(server, tab), { path: server === other ? '/pluginfile.php/99/mod_scorm/content/1/index.html' : undefined });
    assert.deepEqual([page.answers(), server['cmi.core.score.raw']], [{}, undefined]);
    await page.leave();
  }
  page = await enter(tab, lms(first, tab));
  assert.deepEqual([page.answers(), first['cmi.core.score.raw'], waits(tab)], [{ a: RIGHT }, '50', 0]);
});

test('sem o nome da tentativa no Moodle nada fica na aba, e a aula avisa', async () => {
  const tab = browser(), first = attempt(), second = attempt();
  tab.online = false;
  let page = await enter(tab, lms(first, tab));
  await page.write({ a: RIGHT });
  assert.equal(page.notice()[0], 'failed');
  assert.match(page.notice()[1], /só estão nesta página/);
  await page.leave();
  assert.equal(waits(tab), 0);
  tab.online = true;
  page = await enter(tab, lms(second, tab));
  assert.deepEqual([page.answers(), second['cmi.core.score.raw']], [{}, undefined]);
});

test('a primeira resposta já não cabe no Moodle: a nota vai, e as respostas ficam na aba', async () => {
  const tab = browser(), server = attempt(), long = { a: RIGHT, b: { tries: 0, answer: 'x'.repeat(5000), checked: false, done: false } };
  tab.online = false;
  let page = await enter(tab, lms(server, tab));
  await page.write(long);
  tab.online = true;
  await page.pass(20000);
  assert.deepEqual([page.notice()[0], server['cmi.core.score.raw'], server['cmi.suspend_data'].length < 4096, waits(tab)], ['full', '50', true, 1]);
  await page.leave();
  page = await enter(tab, lms(server, tab));
  assert.deepEqual(page.answers(), long);
  page = await enter(tab, lms(attempt(), tab));
  assert.deepEqual(page.answers(), {});
});

test('recomeçar tudo leva o zero ao registro, também depois de reabrir', async () => {
  const tab = browser(), server = attempt();
  let page = await enter(tab, lms(server, tab));
  await page.write({ a: RIGHT, b: RIGHT });
  assert.deepEqual([server['cmi.core.score.raw'], server['cmi.core.lesson_status']], ['100', 'completed']);
  await page.write({ b: RIGHT });
  assert.equal(server['cmi.core.score.raw'], '50');
  await page.leave();
  page = await enter(tab, lms(server, tab));
  await page.write({});
  assert.deepEqual([server['cmi.core.score.raw'], server['cmi.core.lesson_status'], page.notice()[1]], ['0', 'incomplete', 'Registrado no Moodle: nota 0 de 100 (0 de 2 questões).']);
});

test('no Moodle sem sessão, nada é lido nem gravado no armazenamento comum', async () => {
  const old = JSON.stringify({ a: RIGHT });
  const cases = [[{ opens: () => 'false' }], [{ opens: () => { throw new Error('API'); } }], [null, { framed: true }], [null, { framed: false }]];
  for (const [options, place] of cases) {
    const tab = browser();
    tab.localStorage.setItem(KEY, old);
    const page = await enter(tab, options && lms(attempt(), tab, options), place);
    assert.equal(page.notice()[0], 'closed');
    assert.deepEqual(page.answers(), {});
    await page.write({ b: RIGHT });
    assert.deepEqual([page.answers(), [...tab.localStorage.data], waits(tab)], [{ b: RIGHT }, [[KEY, old]], 0]);
  }
  // Out of an LMS it is an ordinary lesson.
  const tab = browser();
  tab.localStorage.setItem(KEY, old);
  const page = await enter(tab, null, { path: '/aula.html' });
  assert.deepEqual([page.notice()[0], page.answers()], ['outside', { a: RIGHT }]);
});

test('sem identificação do aluno a nota é registrada, e nada fica na aba', async () => {
  const tab = browser(), server = attempt('');
  tab.localStorage.setItem(KEY, JSON.stringify({ a: RIGHT }));
  const page = await enter(tab, lms(server, tab));
  assert.deepEqual(page.answers(), {});
  await page.write({ b: RIGHT });
  assert.equal(server['cmi.core.score.raw'], '50');
  tab.online = false;
  await page.write({ a: RIGHT, b: RIGHT });
  assert.deepEqual([page.notice()[0], waits(tab), [...tab.localStorage.data.values()]], ['failed', 0, [JSON.stringify({ a: RIGHT })]]);
});

test('registro recusado, e servidor que não responde', async () => {
  const tab = browser(), server = attempt();
  let refused = false;
  let page = await enter(tab, lms(server, tab, { refuses: () => refused }));
  refused = true;
  await page.write({ a: RIGHT });
  assert.deepEqual([page.notice()[0], server['cmi.core.score.raw'], waits(tab)], ['lost', undefined, 1]);
  await page.leave();
  refused = false;
  let stopped = false;
  tab.head = (_address, { signal }) => { signal.addEventListener('abort', () => { stopped = true; }); return new Promise(() => {}); };
  page = await enter(tab, lms(server, tab));
  await page.pass(10000);
  assert.deepEqual([page.notice()[0], stopped, page.answers()], ['failed', true, { a: RIGHT }]);
  tab.head = null;
  await page.pass(20000);
  assert.deepEqual([page.notice()[0], server['cmi.core.score.raw']], ['saved', '50']);
});

test('armazenamento bloqueado: a sessão e a nota continuam, e a aula diz que não há como recuperar', async () => {
  const denied = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
  const broken = { getItem: denied, setItem: denied, removeItem: denied };
  // The property itself, no storage at all, and only the methods.
  for (const property of [{ get: denied }, { value: undefined }, { value: null }, { value: broken }]) {
    const tab = browser(), server = attempt();
    const old = JSON.stringify({ a: RIGHT });
    tab.localStorage.setItem(KEY, old);
    let page = await enter(tab, lms(server, tab), { blocked: property });
    assert.deepEqual([page.notice()[0], page.answers()], ['ready', {}]);
    await page.write({ a: RIGHT });
    assert.deepEqual([page.notice()[0], server['cmi.core.score.raw']], ['saved', '50']);
    tab.online = false;
    await page.write({ a: RIGHT, b: RIGHT });
    assert.equal(page.notice()[0], 'failed');
    assert.match(page.notice()[1], /Não saia da aula: suas respostas só estão nesta página/);
    await page.leave();
    tab.online = true;
    // What the LMS confirmed comes back, and what it did not is lost, as the lesson said.
    page = await enter(tab, lms(server, tab), { blocked: property });
    assert.deepEqual([page.answers(), [...tab.localStorage.data]], [{ a: RIGHT }, [[KEY, old]]]);
    // Without a session either.
    page = await enter(tab, lms(attempt(), tab, { opens: () => 'false' }), { blocked: property });
    await page.write({ b: RIGHT });
    assert.deepEqual([page.notice()[0], page.answers(), tab.localStorage.getItem(KEY)], ['closed', { b: RIGHT }, old]);
  }
});
