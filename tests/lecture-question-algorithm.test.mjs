import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { LECTURE_VERSION, LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { createLectureAlgorithm } from '../assets/js/lecture/question-algorithm.js';
import { createLectureAnswers, lectureAnswers } from '../assets/js/lecture/question-answers.js';
import { emptyLectureForm, lectureFormOf, lectureQuestionNotices, lectureQuestionOf, lectureScriptStart } from '../assets/js/lecture/question-form.js';
import { testLectureScript } from '../assets/js/lecture/question-test.js';
import { lectureAsksCode, lectureNeedsEngine } from '../assets/js/lecture/question.js';
import { openLectureScript, sealLectureScript, lectureLockKey, newLectureLock } from '../assets/js/lecture/script-lock.js';
import { createLectureScripts } from '../assets/js/lecture/script-run.js';

const packed = JSON.parse(readFileSync(new URL('../data/lecture-script-engine.json', import.meta.url), 'utf8')).engine;
const rules = createLectureAlgorithm(lectureAnswers);
const range = (name, ...limits) => ({ name, ...lectureAnswers.range(...limits.map(String)) });
const real = (rows, cols, ...re) => ({ rows, cols, re: Float64Array.from(re), im: null });
const complex = (rows, cols, re, im) => ({ rows, cols, re: Float64Array.from(re), im: Float64Array.from(im) });
const exact = { name: 'y', absolute: 0, relative: 0 };
const loose = { name: 'y', absolute: 0, relative: .01 };

test('Lecture L11h: os casos começam pelos limites e pelo zero, não se repetem e são os mesmos para a mesma semente', () => {
  const question = { parameters: [range('a', -2, 7, 2), range('b', 1, 5, 0.5), range('c', 0, 3, 1)], count: 30 };
  const list = rules.cases(question, 7);
  // The maximum is the last value of the range: 7 is not one of -2, 0, 2, 4 and 6.
  assert.deepEqual(list.slice(0, 3), [[-2, 1, 0], [6, 5, 3], [0, 1, 0]]);
  assert.equal(list.length, 30);
  assert.equal(new Set(list.map(String)).size, 30);
  assert.deepEqual(rules.cases(question, 7), list);
  assert.notDeepEqual(rules.cases(question, 8), list);
  assert.deepEqual(rules.cases({ ...question, count: 2 }, 7), list.slice(0, 2));
  // -1, 0.5, 2: zero is not one of them.
  assert.deepEqual(rules.cases({ parameters: [range('a', -1, 2, 1.5)], count: 10 }, 0), [[-1], [2], [.5]]);
  assert.equal(range('a', -1, 1, 0.1).zero, 10);
  assert.deepEqual([range('a', 1, 2, 1).zero, range('a', -2, -1, 1).zero, range('a', 0, 0, 1).zero, range('a', '-1e-7', '1e-7', '1e-7').zero], [null, null, 0, 1]);
  // Fewer sets of values than cases: each one of them once.
  const all = rules.cases({ parameters: [range('a', 0, 2, 1), range('b', 0, 3, 1)], count: 1000 }, 3);
  assert.deepEqual([all.length, new Set(all.map(String)).size], [12, 12]);
  assert.deepEqual(rules.cases({ parameters: [range('a', 5, 5, 1)], count: 10 }, 3), [[5]]);
  assert.equal(rules.cases({ parameters: Array.from({ length: 12 }, () => range('a', 0, 1e9, 1)), count: 1000 }, 3).length, 1000);
});

test('Lecture L11h: a comparação olha linhas, colunas, tolerância, complexos, NaN e Inf', () => {
  const same = (given, wanted, output = exact) => rules.compare([output], [given], [wanted]);
  assert.equal(same(real(1, 3, 1, 2, 3), real(1, 3, 1, 2, 3)), null);
  assert.deepEqual(same(real(3, 1, 1, 2, 3), real(1, 3, 1, 2, 3)), { output: 0, reason: 'size' });
  assert.deepEqual(same(null, real(1, 1, 1)), { output: 0, reason: 'type' });
  assert.deepEqual(same(real(2, 2, 1, 2, 3, 5), real(2, 2, 1, 2, 3, 4)), { output: 0, reason: 'value', element: 3 });
  assert.equal(same(real(0, 0), real(0, 0)), null);
  assert.deepEqual(same(real(1, 0), real(0, 0)), { output: 0, reason: 'size' });
  assert.equal(same(real(1, 1, 101), real(1, 1, 100), loose), null);
  assert.equal(same(real(1, 1, 101.1), real(1, 1, 100), loose).reason, 'value');
  assert.equal(same(real(1, 1, .3), real(1, 1, .1 + .2)), null);
  // What is zero for the teacher comes out as rounding, but only beside larger ones, and never for a small value that is one.
  assert.equal(same(real(1, 2, 1, 6e-17), real(1, 2, 1, 0), loose), null);
  assert.equal(same(real(1, 1, 6e-17), real(1, 1, 0), loose).reason, 'value');
  assert.equal(same(real(1, 1, 6e-17), real(1, 1, 0), { ...loose, absolute: 1e-9 }), null);
  assert.equal(same(real(1, 2, 1, 0), real(1, 2, 1, 1e-9), loose).element, 1);
  // A large element beside it does not make a small one right, and a zero is one only of its own size.
  assert.deepEqual(same(real(1, 2, 1e15, 0), real(1, 2, 1e15, 1)), { output: 0, reason: 'value', element: 1 });
  assert.equal(same(real(1, 2, 1e15, 1.0001), real(1, 2, 1e15, 1)).element, 1);
  assert.equal(same(complex(1, 2, [1e15, 0], [0, 0]), complex(1, 2, [1e15, 0], [0, 1])).element, 1);
  assert.equal(same(complex(1, 2, [1e15, 1], [1e15, 0]), complex(1, 2, [1e15, 1], [1e15, 1])).element, 1);
  assert.equal(same(complex(1, 2, [1, 3e-17], [1, -5e-17]), complex(1, 2, [1, 0], [1, 0])), null);
  assert.equal(same(real(1, 2, 1e15, 20), real(1, 2, 1e15, 0)).element, 1);
  assert.equal(same(complex(1, 1, [3], [4.04]), complex(1, 1, [3], [4]), loose), null);
  assert.equal(same(complex(1, 1, [3], [4.06]), complex(1, 1, [3], [4]), loose).reason, 'value');
  assert.equal(same(complex(1, 1, [3], [-4]), complex(1, 1, [3], [4]), loose).reason, 'value');
  assert.equal(same(complex(1, 1, [2], [1e-16]), real(1, 1, 2)), null);
  assert.equal(same(real(1, 1, 2), complex(1, 1, [2], [1])).reason, 'value');
  assert.equal(same(complex(1, 1, [1e308], [1e308]), complex(1, 1, [1e308], [1e308])), null);
  assert.equal(same(complex(1, 1, [-1e308], [1e308]), complex(1, 1, [1e308], [1e308]), loose).reason, 'value');
  assert.equal(same(real(1, 3, NaN, Infinity, -Infinity), real(1, 3, NaN, Infinity, -Infinity)), null);
  for (const [given, wanted] of [[1, NaN], [NaN, 1], [Infinity, NaN], [-Infinity, Infinity], [1e308, Infinity], [Infinity, 1e308]]) assert.equal(same(real(1, 1, given), real(1, 1, wanted), { ...exact, absolute: 1, relative: 1 }).reason, 'value', `${given} ${wanted}`);
  assert.equal(same(complex(1, 1, [Infinity], [1.001]), complex(1, 1, [Infinity], [1]), loose), null);
  assert.equal(same(complex(1, 1, [Infinity], [2]), complex(1, 1, [Infinity], [1]), loose).reason, 'value');
  // The first output that fails.
  assert.deepEqual(rules.compare([exact, exact], [real(1, 1, 1), real(1, 1, 2)], [real(1, 1, 1), real(1, 1, 3)]), { output: 1, reason: 'value', element: 0 });
});

/** The package in a context of its own, as in lecture-script-engine.test.mjs. */
class PackageWorker {
  static texts = new Map();
  constructor(address) { this.text = PackageWorker.texts.get(address); }
  terminate() { this.ended = true; }
  async postMessage(message) {
    const scope = { console, performance, URL, TextEncoder, TextDecoder, Blob, setTimeout, clearTimeout, atob, Uint8Array, crypto,
      postMessage: data => setTimeout(() => this.ended || this.onmessage({ data: structuredClone(data) })) };
    scope.self = vm.createContext(scope);
    vm.runInContext(await this.text, scope);
    scope.onmessage({ data: message });
  }
}
async function withWorker(use, Worker = PackageWorker) {
  const before = [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL];
  let count = 0;
  globalThis.Worker = Worker;
  URL.createObjectURL = blob => { PackageWorker.texts.set(`blob:${count += 1}`, blob.text()); return `blob:${count}`; };
  URL.revokeObjectURL = address => PackageWorker.texts.delete(address);
  try { await use(createLectureScripts(async () => packed, {}, openLectureScript)); } finally { [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL] = before; }
}

const TEACHER = 'function [y, p] = resposta(a, n)\n  y = a*(1:3);\n  p = [a n; n a];\nend';
const question = (change = {}) => ({ parameters: [range('a', -2, 2, 1), range('n', 0, 4, 1)], outputs: [{ name: 'y', absolute: 0, relative: .01 }, { name: 'p', absolute: 0, relative: 0 }], script: TEACHER, count: 8, ...change });

test('Lecture L11h: a função do aluno roda à parte e é comparada com a do professor', () => withWorker(async scripts => {
  // The functions go to the lesson as text: nothing of the module is around them.
  const own = vm.runInThisContext(`(${createLectureAlgorithm})((${createLectureAnswers})())`);
  const check = (source, change, options) => own.check(question(change), source, scripts, { seed: 5, ...options });
  assert.deepEqual(await check('function [v, m] = resposta(x, k)\n  v = [x 2*x 3*x];\n  m = x*eye(2) + k*[0 1; 1 0];\nend'), { state: 'correct', cases: 8 });
  const column = await check('function [y, p] = resposta(a, n)\n  y = a*(1:3)\';\n  p = [a n; n a];\nend');
  assert.deepEqual([column.state, column.at, column.inputs, column.output, column.reason, column.given.rows, column.given.cols, column.wanted.rows, column.wanted.cols], ['incorrect', 0, [-2, 0], 0, 'size', 3, 1, 1, 3]);
  // Right for the first cases, and wrong where n is not zero.
  const second = await check('function [y, p] = resposta(a, n)\n  y = a*(1:3);\n  p = [a 0; n a];\nend');
  assert.deepEqual([second.at, second.inputs, second.output, second.reason, second.element, second.given.re[2], second.wanted.re[2]], [1, [2, 4], 1, 'value', 2, 0, 4]);
  const text = await check("function [y, p] = resposta(a, n)\n  y = 'abc';\n  p = 1;\nend");
  assert.deepEqual([text.reason, text.output, text.given], ['type', 0, null]);
  // An error is only where it is: the case before it, that is wrong, comes first.
  const stops = await check('function [y, p] = resposta(a, n)\n  y = a*(1:3);\n  p = [a n; n a];\n  v = [1 2];\n  if n > 0\n    y = v(9);\n  end\nend');
  assert.deepEqual([stops.state, stops.at, stops.inputs, stops.reason, stops.line], ['incorrect', 1, [2, 4], 'run', 6]);
  assert.match(stops.message, /fora dos limites/);
  const before = await check('function [y, p] = resposta(a, n)\n  y = 0;\n  p = 0;\n  if n > 0\n    error(\'x\');\n  end\nend');
  assert.deepEqual([before.at, before.reason], [0, 'size']);
  const english = await check('function [y, p] = resposta(a, n)\n  v = [1 2];\n  y = v(9);\n  p = 1;\nend', {}, { lang: 'en' });
  assert.match(english.message, /out of bounds/i);

  assert.deepEqual(await check('function [y, p] = resposta(a, n)\n  y = (a;\nend').then(({ state, problem, line }) => [state, problem, line]), ['unreadable', 'syntax', 2]);
  assert.equal((await check('function [y, p] = resposta(a, n)\n  y = rand; p = 1;\nend')).problem, 'syntax');
  assert.equal((await check('x = 1;')).problem, 'syntax');
  assert.deepEqual(await check('function [y, p] = resposta(a)\n  y = a; p = a;\nend'), { state: 'unreadable', problem: 'inputs', found: 1, wanted: 2 });
  assert.deepEqual(await check('function y = resposta(a, n)\n  y = a;\nend'), { state: 'unreadable', problem: 'outputs', found: 1, wanted: 2 });
}));

test('Lecture L11h: um problema no script do professor não vira erro do aluno, nem diz nada do código', () => withWorker(async scripts => {
  const right = 'function [y, p] = resposta(a, n)\n  y = a*(1:3);\n  p = [a n; n a];\nend';
  for (const script of ['function y = (', 'function y = resposta(a, n)\n  y = a;\nend', "function [y, p] = resposta(a, n)\n  y = 'x'; p = 1;\nend", 'function [y, p] = resposta(a, n)\n  y = segredo(9); p = 1;\nend']) {
    await assert.rejects(rules.check(question({ script }), right, scripts), error => error.kind === 'reference' && error.message === 'reference', script);
  }
  await assert.rejects(rules.check(question(), right, createLectureScripts(async () => 'AAAA')), { kind: 'unavailable' });
  await assert.rejects(rules.check(question(), right, scripts, { signal: AbortSignal.abort() }), { kind: 'stopped' });
  // A hidden script works the same.
  const attrs = await sealLectureScript(TEACHER, await lectureLockKey('uma senha qualquer', newLectureLock()));
  const script = { text: attrs['data-run'], iv: attrs['data-run-iv'], key: attrs['data-run-key'] };
  assert.deepEqual(await rules.check(question({ script }), right, scripts), { state: 'correct', cases: 8 });
}));

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const code = (part, source) => node('pre', [node('code', [source])], { 'data-part': part });
const exercise = (attrs = {}, ...more) => node('div', [node('div', [node('p', ['Escreva a função.'])], { 'data-part': 'statement' }),
  node('ul', [node('li', [], { 'data-name': 'a', 'data-min': '-2', 'data-max': '2', 'data-step': '1' }), node('li', [], { 'data-name': 'n', 'data-min': '0', 'data-max': '4', 'data-step': '1' })], { 'data-part': 'parameters' }),
  code('script', TEACHER), node('ul', [node('li', [], { 'data-name': 'y', 'data-relative-tolerance': '0.01' }), node('li', [], { 'data-name': 'p', 'data-tolerance': '0.001' })], { 'data-part': 'answers' }), ...more],
{ 'data-role': 'question', 'data-question': 'algorithm', ...attrs });
const lesson = content => ({ version: LECTURE_VERSION, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Exercício', objects: [{ id: 'questao-1', content }] }] });

test('Lecture L11h: o exercício é válido, e o arquivo esconde o script, as entradas e o código inicial', () => {
  const data = lesson(exercise({ 'data-cases': '1000', 'data-report': 'result' }, code('starter', 'function y = resposta(a, n)\n  % <aqui>\nend')));
  const html = serializeLecture(validateLecture(data));
  assert.ok(html.includes('<pre data-part="starter" hidden><code>function y = resposta(a, n)\n  % &lt;aqui&gt;\nend</code></pre>'), html);
  assert.ok(lectureNeedsEngine(data) && lectureAsksCode(data) && !lectureAsksCode(lesson(node('div', [node('p', ['x'])], { 'data-role': 'text' }))));
  const read = lectureAnswers.read(data.slides[0].objects[0].content);
  assert.deepEqual([read.count, read.report, read.outputs, read.parameters.map(({ name }) => name)], [1000, 'result', [{ name: 'y', absolute: 0, relative: .01 }, { name: 'p', absolute: .001, relative: 0 }], ['a', 'n']]);
  const bare = lectureAnswers.read(exercise());
  assert.deepEqual([bare.count, bare.report, bare.starter], [10, 'case', 'function [y, p] = resposta(a, n)\n    \nend\n']);
  // Only a lesson that needs it has the field of code and the comparison.
  const asks = buildLecturePage(data, { engine: 'AAAA' });
  assert.match(asks, /function createLectureAlgorithm\(rules\)[^]*function createCodeKeys\(/);
  assert.doesNotMatch(buildLecturePage(lesson(node('div', [node('div', [node('p', ['x'])], { 'data-part': 'statement' })], { 'data-role': 'question', 'data-question': 'truefalse', 'data-answer': 'true' }))), /createLectureAlgorithm\(rules\)/);
});

test('Lecture L11h: recusa o exercício incoerente, com o caminho', () => {
  const refuses = (content, path, message) => assert.throws(() => validateLecture(lesson(content)), error => {
    assert.ok(error instanceof LectureFormatError, String(error));
    assert.equal(error.path, `aula.slides[0].objects[0]${path}`);
    assert.match(error.message, message);
    return true;
  });
  const without = at => { const content = exercise(); content.children.splice(at, 1); return content; };
  const changed = change => { const content = exercise(); change(content.children); return content; };
  for (const cases of ['0', '1001', '2.5', '']) refuses(exercise({ 'data-cases': cases }), '.data-cases', /1 a 1000/);
  refuses(exercise({ 'data-report': 'all' }), '.data-report', /case ou result/);
  refuses(exercise({ 'data-units': 'Hz' }), '.data-units', /não aceito/);
  refuses(without(1), '', /parameters/);
  refuses(without(2), '', /script/);
  refuses(without(3), '', /answers/);
  refuses(changed(parts => { parts[3].children[0].children = [node('p', ['y'])]; }), '.children[3].children[0]', /enunciado/);
  refuses(changed(parts => { parts[3].children[1].attrs['data-name'] = 'y'; }), '.children[3].children[1].data-name', /repetido/);
  refuses(changed(parts => { parts[3].children[0].attrs['data-units'] = 'Hz'; }), '.children[3].children[0].data-units', /não aceito/);
  refuses(changed(parts => { parts[0].children = [node('p', [node('span', [], { 'data-parameter': 'a' })])]; }), '.children[0].children[0].children[0]', /parâmetro/);
  refuses(exercise({}, code('starter', 'x'), code('starter', 'y')), '.children[5]', /único código inicial/);
  refuses(exercise({}, node('pre', ['x'], { 'data-part': 'starter' })), '.children[4]', /starter/);
  refuses(exercise({}, node('div', [node('p', ['x'])], { 'data-part': 'feedback', 'data-when': 'partial' })), '.children[4].data-when', /correct, incorrect/);
});

test('Lecture L11h: o exercício vai para o formulário e volta igual', () => {
  const more = [node('div', [node('p', ['Use um laço, com {a}.'])], { 'data-part': 'hint' }), node('div', [node('p', ['Veja a aula.'])], { 'data-part': 'solution' })];
  for (const content of [exercise(), exercise({ 'data-cases': '50', 'data-report': 'result', 'data-attempts': '3' }, code('starter', 'function y = resposta(a, n)\n  y = 0;\nend\n'), ...more)]) {
    for (const comma of [true, false]) assert.deepEqual(lectureQuestionOf(lectureFormOf(structuredClone(content), { comma })).content, content);
  }
  const form = Object.assign(emptyLectureForm('algorithm'), { statement: 'Dobre {x}.', script: lectureScriptStart('algorithm', ['x'], 'pt-BR') });
  const { content } = lectureQuestionOf(form);
  validateLecture(lesson(content));
  assert.deepEqual([content.children[0].children[0].children, content.children[3].children[0].attrs], [['Dobre {x}.'], { 'data-name': 'y', 'data-relative-tolerance': '0.02' }]);
  // The names of the outputs follow the script.
  const renamed = lectureFormOf(content);
  renamed.script = renamed.script.replaceAll('y = ', 'dobro = ');
  assert.equal(lectureQuestionOf(renamed).content.children[3].children[0].attrs['data-name'], 'dobro');
  const wrongOf = change => { const { field, code: problem } = lectureQuestionOf({ ...form, ...change }); return [field, problem]; };
  assert.deepEqual(wrongOf({ cases: '0' }), ['cases', 'cases']);
  assert.deepEqual(wrongOf({ cases: '1001' }), ['cases', 'cases']);
  assert.deepEqual(wrongOf({ starter: 'x'.repeat(65537) }), ['starter', 'script-long']);
  assert.deepEqual(lectureQuestionNotices(lectureQuestionOf({ ...form, fields: [{ ...form.fields[0], percent: '' }] }).content).map(({ code: notice }) => notice), ['exact', 'bare']);
});

test('Lecture L11h: ao salvar, a função do professor é testada nos limites', () => withWorker(async scripts => {
  const tried = script => { const content = exercise(); content.children[2] = code('script', script); return testLectureScript(content, scripts, { count: 20 }); };
  assert.equal(await tried(TEACHER), null);
  assert.deepEqual(await tried("function [y, p] = resposta(a, n)\n  y = a; p = 1;\n  if n == 0 && a == 0\n    p = 'zero';\n  end\nend"), { code: 'script-type', detail: 'a = 0; n = 0', line: null });
  assert.equal((await tried('function y = resposta(a, n)\n  y = a;\nend')).code, 'script-outputs');
  const stops = await tried('function [y, p] = resposta(a, n)\n  y = [1 2 3](n + 1); p = 1;\nend');
  assert.ok(['script-run', 'script-syntax'].includes(stops.code));
}));
