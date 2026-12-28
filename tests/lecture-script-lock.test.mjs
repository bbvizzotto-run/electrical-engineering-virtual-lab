import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { LECTURE_VERSION, LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { lectureLockChange, lecturePasswordWait, readLectureScript, readLectureScripts } from '../assets/js/lecture/lesson-lock.js';
import { addLectureCopies, addLectureSlides, duplicateLectureSlides } from '../assets/js/lecture/objects.js';
import { lectureAnswers } from '../assets/js/lecture/question-answers.js';
import { lectureFormOf, lectureQuestionOf } from '../assets/js/lecture/question-form.js';
import { testLectureScript } from '../assets/js/lecture/question-test.js';
import { isLectureSealed, lectureNeedsEngine, pruneLectureLock } from '../assets/js/lecture/question.js';
import { lectureBase64Size, lectureLockKey, newLectureLock, openLectureScript, sealLectureScript, unsealLectureScript } from '../assets/js/lecture/script-lock.js';
import { createLectureScripts } from '../assets/js/lecture/script-run.js';

const packed = JSON.parse(readFileSync(new URL('../data/lecture-script-engine.json', import.meta.url), 'utf8')).engine;
const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const p = (...children) => node('p', children);
const shown = name => node('span', [], { 'data-parameter': name });
const RC = 'function y = resposta(R, C)\n  y = 1/(2*pi*R*C);\nend\n';
const parameter = (name, min, max, step) => node('li', [], { 'data-name': name, 'data-min': min, 'data-max': max, 'data-step': step });
const calculated = script => node('div', [node('div', [p('Com R = ', shown('R'), ' e C = ', shown('C'), '?')], { 'data-part': 'statement' }),
  node('ul', [parameter('R', '100', '1000', '100'), parameter('C', '1e-7', '1e-6', '1e-7')], { 'data-part': 'parameters' }), script,
  node('ul', [node('li', [p('Corte')], { 'data-name': 'y', 'data-relative-tolerance': '0.02' })], { 'data-part': 'answers' })], { 'data-role': 'question', 'data-question': 'calculated' });
const plain = (source = RC) => node('pre', [node('code', [source])], { 'data-part': 'script' });
const lesson = (contents, lock) => ({ version: LECTURE_VERSION, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Exercícios', objects: contents.map((content, index) => ({ id: `questao-${index + 1}`, content })) }], ...(lock ? { scriptLock: lock } : {}) });

const bytes = (first, count) => Uint8Array.from({ length: count }, (_, index) => first + index);
const LOCK = { salt: Buffer.from(bytes(0, 16)).toString('base64'), iterations: 600000 };
const key = await lectureLockKey('senha de exemplo', LOCK);
const seal = async (source = RC) => node('p', [], { 'data-part': 'script', ...await sealLectureScript(source, key) });
const runOf = attrs => ({ text: attrs['data-run'], iv: attrs['data-run-iv'], key: attrs['data-run-key'] });

test('Lecture L11g: as duas cópias são as do caso de teste da especificação', async () => {
  const order = [bytes(0x10, 12), bytes(0x30, 32), bytes(0x20, 12)];
  const attrs = await sealLectureScript(RC, key, count => { const next = order.shift(); assert.equal(next.length, count); return next; });
  assert.equal(attrs['data-edit'], 'NMYl1EbSzwQET/ufpbZnlPYzjxR0zjBPPs+PqHQ18DVhY1CsOPMZXFB0GAoXVwDcYxdHESYWoSdkdGNItZeFWJKieuw=');
  assert.equal(attrs['data-run'], 'khgRxLr4EasvXMCD5S2kSin3+j2S5YEgAVPpFRwYdlOV51S8VqCrV9zbH4p75XHpKd7XUkYjyyIsr28Z15enqyW724g=');
  assert.deepEqual(await unsealLectureScript(attrs, key), { source: RC, same: true });
  assert.equal(await openLectureScript(runOf(attrs)), RC);
});

test('Lecture L11g: outra senha não abre, a mesma senha em NFD abre, e cópias trocadas ou alteradas são percebidas', async () => {
  const accents = 'função com ç: Ω\r\n% 😀\n';
  const attrs = await sealLectureScript(accents, key);
  assert.deepEqual(await unsealLectureScript(attrs, key), { source: accents.replace('\r\n', '\n'), same: true });
  await assert.rejects(unsealLectureScript(attrs, await lectureLockKey('senha de exemplO', LOCK)), { kind: 'password' });
  const lock = newLectureLock();
  assert.deepEqual([lectureBase64Size(lock.salt), lock.iterations], [16, 600000]);
  assert.notEqual(lock.salt, newLectureLock().salt);
  const own = await sealLectureScript(RC, await lectureLockKey('lição número um'.normalize('NFC'), lock));
  assert.equal((await unsealLectureScript(own, await lectureLockKey('lição número um'.normalize('NFD'), lock))).source, RC);
  // Every time the keys and the numbers are others.
  const again = await sealLectureScript(accents, key);
  for (const name of Object.keys(attrs)) assert.notEqual(attrs[name], again[name], name);
  assert.equal((await unsealLectureScript({ ...attrs, 'data-run-key': again['data-run-key'] }, key)).same, false);
  const other = await sealLectureScript(RC, key);
  assert.equal((await unsealLectureScript({ ...attrs, 'data-run': other['data-run'], 'data-run-iv': other['data-run-iv'], 'data-run-key': other['data-run-key'] }, key)).same, false);
  // One copy does not serve in the place of the other, even with its own key.
  await assert.rejects(openLectureScript({ text: attrs['data-edit'], iv: attrs['data-edit-iv'], key: attrs['data-run-key'] }));
});

test('Lecture L11g: o tamanho de um Base64, que só tem uma escrita', () => {
  assert.deepEqual(['AAAA', 'AAA=', 'AA==', 'AAB=', 'AB==', 'AAA', 'A===', '', 'AA-A', 'AA AA', undefined].map(lectureBase64Size), [3, 2, 1, -1, -1, -1, -1, -1, -1, -1, -1]);
});

test('Lecture L11g: a aula guarda a trava e as cópias, sem o texto do script', async () => {
  const data = lesson([calculated(await seal()), calculated(await seal('function y = resposta(R, C)\n  y = R;\nend'))], LOCK);
  validateLecture(data);
  assert.ok(isLectureSealed(data.slides[0].objects[0].content) && lectureNeedsEngine(data));
  assert.equal(isLectureSealed(calculated(plain())), false);
  const html = serializeLecture(data);
  assert.ok(html.includes('  <p data-iterations="600000" data-kdf="PBKDF2-SHA-256" data-role="script-lock" data-salt="AAECAwQFBgcICQoLDA0ODw==" hidden></p>\n</main>'), html);
  assert.match(html, /<p data-edit="[^"]+" data-edit-iv="[^"]{16}" data-part="script" data-run="[^"]+" data-run-iv="[^"]{16}" data-run-key="[^"]{44}" hidden><\/p>/);
  assert.doesNotMatch(html, /resposta|2\*pi/);
  const read = lectureAnswers.read(data.slides[0].objects[0].content);
  assert.equal(await openLectureScript(read.script), RC);
  // The lock leaves with the last script that has it.
  const less = structuredClone(data);
  less.slides[0].objects.pop();
  pruneLectureLock(less);
  assert.deepEqual(less.scriptLock, LOCK);
  less.slides[0].objects[0].content = p('x');
  pruneLectureLock(less);
  assert.equal(Object.hasOwn(less, 'scriptLock'), false);
});

test('Lecture L11g: recusa cópias incompletas, trava ausente ou sem uso e scripts à vista e ocultos na mesma aula', async () => {
  const sealed = await seal();
  const refuses = (data, code, path, message) => assert.throws(() => validateLecture(data), error => {
    assert.ok(error instanceof LectureFormatError, String(error));
    assert.deepEqual([error.code, error.path], [code, path]);
    assert.match(error.message, message);
    return true;
  });
  const at = 'aula.slides[0].objects[0].children[2]';
  const changed = (attrs, children = []) => lesson([calculated({ ...sealed, attrs: { ...sealed.attrs, ...attrs }, children })], LOCK);
  for (const name of Object.keys(sealed.attrs).filter(name => name !== 'data-part')) {
    const { [name]: _, ...rest } = sealed.attrs;
    refuses(lesson([calculated({ ...sealed, attrs: rest })], LOCK), 'invalid-question', `${at}.${name}`, /Base64/);
    refuses(changed({ [name]: '???' }), 'invalid-question', `${at}.${name}`, /Base64/);
  }
  refuses(changed({ 'data-edit-iv': 'AAAA' }), 'invalid-question', `${at}.data-edit-iv`, /12 bytes/);
  refuses(changed({ 'data-run-key': 'AAAA' }), 'invalid-question', `${at}.data-run-key`, /32 bytes/);
  refuses(changed({ 'data-run': `AAAA${sealed.attrs['data-run']}` }), 'invalid-question', `${at}.data-run`, /mesmo tamanho/);
  refuses(changed({ 'data-edit': Buffer.alloc(16).toString('base64') }), 'invalid-question', `${at}.data-edit`, /64 KB/);
  refuses(changed({ 'data-x': '1' }), 'invalid-question', `${at}.data-x`, /não aceito/);
  refuses(changed({}, ['x']), 'invalid-question', at, /conteúdo à vista/);
  const whole = Buffer.alloc(65536 + 16).toString('base64');
  validateLecture(changed({ 'data-edit': whole, 'data-run': whole }));
  const over = Buffer.alloc(65536 + 17).toString('base64');
  refuses(changed({ 'data-edit': over, 'data-run': over }), 'invalid-question', `${at}.data-edit`, /64 KB/);

  refuses(lesson([calculated(sealed)]), 'invalid-lock', 'aula.questao-1', /não tem a trava/);
  refuses(lesson([calculated(sealed), calculated(plain())], LOCK), 'invalid-lock', 'aula.questao-2', /à vista/);
  refuses(lesson([calculated(plain())], LOCK), 'invalid-lock', 'aula.scriptLock', /não tem uso/);
  for (const lock of [{ ...LOCK, salt: 'AAAA' }, { ...LOCK, iterations: 599999 }, { ...LOCK, iterations: 10000001 }, { ...LOCK, iterations: NaN }, { ...LOCK, iterations: '600000' }, { ...LOCK, x: 1 }, {}]) {
    refuses(lesson([calculated(sealed)], lock), 'invalid-lock', 'aula.scriptLock', /trava dos scripts/);
  }
});

test('Lecture L11g: uma questão copiada leva a trava, e só entra onde a mesma senha abre todos os scripts', async () => {
  const sealed = calculated(await seal());
  const other = { ...LOCK, salt: Buffer.from(bytes(9, 16)).toString('base64') };
  const refuses = (draft, change, code) => assert.throws(() => change(draft), { kind: 'lock', code });
  const ways = {
    object: (draft, content, scriptLock) => addLectureCopies(draft, 'slide-1', [{ id: 'questao-1', content, scriptLock }], null, { foreign: true }),
    slide: (draft, content, scriptLock) => addLectureSlides(draft, [{ id: 'slide-1', title: 'x', objects: [{ id: 'questao-1', content }] }], 1, { foreign: true, scriptLock }),
  };
  for (const [name, add] of Object.entries(ways)) {
    // A lesson without scripts takes the lock, and one with the same lock keeps it: the same file can be open twice.
    const empty = lesson([p('x')].map(block => node('div', [block], { 'data-role': 'text' })));
    add(empty, sealed, LOCK);
    assert.deepEqual(validateLecture(empty).scriptLock, LOCK, name);
    add(empty, sealed, { ...LOCK });
    assert.deepEqual(validateLecture(empty).scriptLock, LOCK, name);
    refuses(empty, draft => add(draft, sealed, other), 'lock-other');
    refuses(empty, draft => add(draft, sealed, { ...LOCK, iterations: 700000 }), 'lock-other');
    refuses(empty, draft => add(draft, calculated(plain()), undefined), 'lock-mixed');
    for (const missing of [undefined, null, {}, 'x']) {
      refuses(empty, draft => add(draft, sealed, missing), 'lock-other');
      refuses(lesson([node('div', [p('x')], { 'data-role': 'text' })]), draft => add(draft, sealed, missing), 'lock-other');
    }
    const open = lesson([calculated(plain())]);
    refuses(open, draft => add(draft, sealed, LOCK), 'lock-mixed');
    add(open, calculated(plain()), undefined);
    validateLecture(open);
  }
  // What was cut comes back, and a slide can be duplicated.
  const cut = lesson([sealed], LOCK);
  cut.slides.push({ id: 'slide-2', title: 'Fica', objects: [] });
  const [taken] = cut.slides.splice(0, 1);
  pruneLectureLock(cut);
  assert.equal(cut.scriptLock, undefined);
  addLectureSlides(cut, [taken], 0, { scriptLock: LOCK });
  duplicateLectureSlides(cut, ['slide-1']);
  assert.deepEqual([validateLecture(cut).scriptLock, cut.slides.length], [LOCK, 3]);
  // Two questions that come together have to have the same lock.
  refuses(lesson([node('div', [p('x')], { 'data-role': 'text' })]), draft => addLectureCopies(draft, 'slide-1', [{ id: 'a', content: sealed, scriptLock: LOCK }, { id: 'b', content: sealed, scriptLock: other }]), 'lock-other');
});

test('Lecture L11g: o formulário muda os textos sem tocar no script oculto', async () => {
  const content = calculated(await seal());
  for (const comma of [true, false]) {
    const form = lectureFormOf(structuredClone(content), { comma });
    assert.deepEqual([form.script, form.sealed], ['', content.children[2]]);
    assert.deepEqual(lectureQuestionOf(form).content, content);
    form.solution = 'Veja a aula 3.';
    const { content: next } = lectureQuestionOf(form);
    assert.deepEqual(next.children.slice(0, 4), content.children);
    validateLecture(lesson([next], LOCK));
  }
});

/** A Worker of the package, as in lecture-script-engine.test.mjs. `subtle` false: the one of an isolated frame. */
const workerWith = subtle => class {
  static texts = new Map();
  constructor(address) { this.text = this.constructor.texts.get(address); }
  terminate() { this.ended = true; }
  async postMessage(message) {
    this.constructor.sources = [...this.constructor.sources ?? [], message.source];
    const scope = { console, performance, URL, TextEncoder, TextDecoder, Blob, setTimeout, clearTimeout, atob, Uint8Array, ...(subtle ? { crypto } : {}),
      postMessage: data => setTimeout(() => this.ended || this.onmessage({ data: structuredClone(data) })) };
    scope.self = vm.createContext(scope);
    vm.runInContext(await this.text, scope);
    scope.onmessage({ data: message });
  }
};
async function withWorker(Worker, use) {
  const before = [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL];
  let count = 0;
  globalThis.Worker = Worker;
  URL.createObjectURL = blob => { Worker.texts.set(`blob:${count += 1}`, blob.text()); return `blob:${count}`; };
  URL.revokeObjectURL = address => Worker.texts.delete(address);
  try { await use(); } finally { [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL] = before; }
}

test('Lecture L11g: o Worker abre o script; sem a cifra nele, a página abre; o que falha não diz nada do código', async () => {
  const script = runOf((await seal()).attrs);
  const right = 1 / (2 * Math.PI * 100 * 1e-6);
  const fails = async (promise, kind) => { let found; await assert.rejects(promise, error => { found = error; return error.kind === kind; }); return found; };
  for (const subtle of [true, false]) {
    const Worker = workerWith(subtle);
    await withWorker(Worker, async () => {
      const { compile, run } = createLectureScripts(async () => packed, {}, openLectureScript);
      const compiled = await compile(script);
      const [[value]] = await run(compiled, [[100, 1e-6]]);
      assert.ok(Math.abs(value / right - 1) < 1e-12);
      // The text only goes from the page to the Worker when the Worker cannot open it.
      assert.equal(Worker.sources.includes(RC), !subtle);
      const damaged = await fails(compile({ ...script, key: Buffer.alloc(32).toString('base64') }), 'syntax');
      assert.deepEqual(damaged.errors, [{ code: 'sealed', message: '', line: null }]);
      const wrong = runOf((await seal('function y = resposta(R, C)\n  y = segredo(R;\nend')).attrs);
      const error = await fails(compile(wrong), 'syntax');
      if (subtle) assert.deepEqual(error.errors, [{ code: 'sealed', message: '', line: null }]);
      if (!subtle) await fails(createLectureScripts(async () => packed).compile(script), 'unavailable');
      const tried = async source => testLectureScript(calculated(await seal(source)), { compile, run }, { count: 5 });
      assert.equal(await tried(RC), null);
      assert.deepEqual(await tried('function y = resposta(R, C)\n  y = segredo(R;\nend'), { code: 'script-sealed', detail: '', line: null });
      assert.deepEqual(await tried('function y = resposta(R, C)\n  v = [1 2];\n  y = v(R);\nend'), { code: 'script-sealed', detail: '', line: null });
      assert.equal((await tried('function y = resposta(R)\n  y = R;\nend')).code, 'script-inputs');
    });
  }
});

test('Lecture L11g: criar, trocar e tirar a senha regravam todos os scripts, e a senha errada não abre nenhum', async () => {
  const [first, second] = [RC, 'function y = resposta(R, C)\n  y = R;\nend'];
  const data = lesson([calculated(plain(first)), node('div', [p('x')], { 'data-role': 'text' }), calculated(plain(second))]);
  const start = structuredClone(data);
  assert.deepEqual((await readLectureScripts(data)).map(({ slide, id, source, same }) => [slide, id, source, same]), [[0, 'questao-1', first, true], [0, 'questao-3', second, true]]);
  const hide = await lectureLockChange(await readLectureScripts(data), LOCK, key);
  assert.deepEqual(data, start);
  const hidden = structuredClone(data);
  hide(hidden);
  validateLecture(hidden);
  assert.doesNotMatch(serializeLecture(hidden), /function y/);
  assert.deepEqual((await readLectureScripts(hidden, key)).map(({ source, same }) => [source, same]), [[first, true], [second, true]]);
  const lock = newLectureLock();
  const other = await lectureLockKey('outra senha boa', lock);
  await assert.rejects(readLectureScripts(hidden, other), { kind: 'password' });
  const changed = structuredClone(hidden);
  (await lectureLockChange(await readLectureScripts(hidden, key), lock, other))(changed);
  assert.deepEqual(validateLecture(changed).scriptLock, lock);
  await assert.rejects(readLectureScripts(changed, key), { kind: 'password' });
  assert.equal((await readLectureScript(changed.slides[0].objects[2].content, other)).source, second);
  // Without the password, the lesson is the one of before.
  (await lectureLockChange(await readLectureScripts(changed, other)))(changed);
  assert.deepEqual(changed, start);
});

test('Lecture L11g: a espera entre senhas erradas é 0, 0, 0, 2, 4, 8, 16, 32 e depois 60 s', () => {
  assert.deepEqual(Array.from({ length: 11 }, (_, wrong) => lecturePasswordWait(wrong)), [0, 0, 0, 0, 2, 4, 8, 16, 32, 60, 60]);
});
