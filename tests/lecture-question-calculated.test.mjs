import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mulberry32 } from '../assets/js/core/random.js';
import { LECTURE_VERSION, LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { createLectureAnswers, lectureAnswers } from '../assets/js/lecture/question-answers.js';
import { emptyLectureForm, LECTURE_FORM_ROWS, lectureFormOf, lectureQuestionNotices, lectureQuestionOf, lectureScriptStart, renameLectureInputs } from '../assets/js/lecture/question-form.js';
import { testLectureScript } from '../assets/js/lecture/question-test.js';
import { bindFunction, compileScript, createScriptContext } from '../assets/js/script/exec/function-module.js';
import { isLectureScripted, lectureNeedsEngine } from '../assets/js/lecture/question.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const p = (...children) => node('p', children);
const shown = name => node('span', [], { 'data-parameter': name });
const parameter = (name, min, max, step) => node('li', [], { 'data-name': name, 'data-min': String(min), 'data-max': String(max), 'data-step': String(step) });
const parameters = (...items) => node('ul', items, { 'data-part': 'parameters' });
const script = source => node('pre', [node('code', [source])], { 'data-part': 'script' });
const field = (name, attrs = {}, ...label) => node('li', label, { 'data-name': name, ...attrs });
const answers = (...items) => node('ul', items, { 'data-part': 'answers' });
const RC = 'function fc = resposta(R, C)\n  fc = 1/(2*pi*R*C*1e-9); % <corte> & "Hz"\nend\n';
const question = (type, parts, attrs = {}) => node('div', [node('div', [p('Com R = ', shown('R'), ' Ω e C = ', shown('C'), ' nF?')], { 'data-part': 'statement' }), ...parts], { 'data-role': 'question', 'data-question': type, ...attrs });
const RANGES = () => parameters(parameter('R', 100, 1000, 100), parameter('C', 10, 220, 10));
const calculated = (...more) => question('calculated', [RANGES(), script(RC), answers(field('fc', { 'data-relative-tolerance': '0.02', 'data-units': 'Hz=1 kHz=0.001' }, p('Frequência de corte'))), ...more]);
const choice = (attrs = {}) => question('calculated-choice', [RANGES(), script('function [certa, erradas] = resposta(R, C)\n  certa = R*C; erradas = [R/C, R+C];\nend')], { 'data-units': 'Hz', ...attrs });
const lesson = (...contents) => ({ version: LECTURE_VERSION, lang: 'pt-BR', title: 'Calculadas', slides: [{ id: 'slide-1', title: 'Exercícios', objects: contents.map((content, index) => ({ id: `questao-${index + 1}`, content })) }] });
const read = content => { validateLecture(lesson(content)); return lectureAnswers.read(content); };
const refuses = (change, path, message, content = calculated()) => {
  change(content);
  assert.throws(() => validateLecture(lesson(content)), error => {
    assert.ok(error instanceof LectureFormatError, String(error));
    assert.deepEqual([error.code, error.path], ['invalid-question', `aula.slides[0].objects[0]${path}`]);
    assert.match(error.message, message);
    return true;
  });
};

test('Lecture L11f: as questões calculadas são válidas, e o arquivo esconde os parâmetros, o script e as tolerâncias', () => {
  const data = lesson(calculated(), choice({ 'data-digits': '4' }));
  const before = structuredClone(data);
  const html = serializeLecture(data);
  assert.deepEqual(data, before);
  assert.match(html, /<p>Com R = <span data-parameter="R"><\/span> Ω e C = <span data-parameter="C"><\/span> nF\?<\/p>/);
  assert.match(html, /<ul data-part="parameters" hidden>\n +<li data-max="1000" data-min="100" data-name="R" data-step="100"><\/li>/);
  assert.ok(html.includes('<pre data-part="script" hidden><code>function fc = resposta(R, C)\n  fc = 1/(2*pi*R*C*1e-9); % &lt;corte&gt; &amp; &quot;Hz&quot;\nend\n</code></pre>'), html);
  assert.match(html, /<ul data-part="answers" hidden>\n +<li data-name="fc" data-relative-tolerance="0.02" data-units="Hz=1 kHz=0.001">\n? *<p>Frequência de corte<\/p>/);
  assert.ok(isLectureScripted(calculated()) && lectureNeedsEngine(data) && !lectureNeedsEngine(lesson(p('x'))));
});

test('Lecture L11f: recusa parâmetros, scripts e respostas incoerentes', () => {
  const part = (content, at) => content.children[at];
  refuses(q => { part(q, 1).children[0].attrs['data-step'] = '0'; }, '.children[1].children[0].data-step', /maior que zero/);
  refuses(q => { part(q, 1).children[0].attrs['data-max'] = '50'; }, '.children[1].children[0].data-max', /máximo/);
  refuses(q => { part(q, 1).children[0].attrs['data-step'] = '1e-12'; }, '.children[1].children[0].data-step', /pequeno demais/);
  // Counted as the values are drawn: these limits are the same Number, or a step is lost in them.
  const limits = (min, max, step) => q => { Object.assign(part(q, 1).children[0].attrs, { 'data-min': min, 'data-max': max, 'data-step': step }); };
  refuses(limits('10000000000000000', '10000000000000001', '1e-310'), '.children[1].children[0].data-step', /pequeno demais/);
  refuses(limits('10000000000000001', '10000000000000000', '1'), '.children[1].children[0].data-max', /máximo/);
  refuses(limits('10000000000000000', '10000000000000004', '1'), '.children[1].children[0].data-step', /pequeno demais/);
  // The step is the distance between two numbers of the computer there, and both values are halfway: they round to the same one.
  for (const [min, max, step] of [['10000000000000003', '10000000000000005', '2'], ['-10000000000000005', '-10000000000000003', '2'], ['10000000000000000', '10000000000000020', '1.9999999999999999999'], ['0', '9e-324', '3e-324']]) {
    refuses(limits(min, max, step), '.children[1].children[0].data-step', /pequeno demais/);
  }
  refuses(limits('1', '1.000000001', '1e-16'), '.children[1].children[0].data-step', /pequeno demais/);
  refuses(limits('0', '1000000001', '1'), '.children[1].children[0].data-step', /pequeno demais/);
  for (const good of [['0', '1000000000', '1'], ['10000000000000000', '10000000000000004', '2'], ['9007199254740989', '9007199254740991', '1'], ['-1e308', '1e308', '1e308'], ['5e-324', '1e-323', '5e-324'], ['0', '0', '1'], ['0.1', '0.3', '0.1']]) {
    const content = calculated();
    limits(...good)(content);
    validateLecture(lesson(content));
  }
  refuses(q => { delete part(q, 1).children[1].attrs['data-min']; }, '.children[1].children[1].data-min', /ponto decimal/);
  refuses(q => { part(q, 1).children[1].attrs['data-name'] = 'R'; }, '.children[1].children[1].data-name', /repetido: R/);
  refuses(q => { part(q, 1).children[1].attrs['data-name'] = '2C'; }, '.children[1].children[1].data-name', /variável/);
  refuses(q => { part(q, 1).children = []; }, '.children[1]', /1 a 12/);
  refuses(q => { part(q, 1).children.push(parameter('Vin', 1, 2, 1)); }, '', /mostrar o parâmetro Vin/);
  refuses(q => { part(q, 0).children[0].children.push(shown('L')); }, '', /não existe: L/);
  refuses(q => { part(q, 2).children[0].children = ['  ']; }, '.children[2]', /Escreva o script/);
  refuses(q => { part(q, 2).children[0].children = ['x'.repeat(65537)]; }, '.children[2]', /64 KB/);
  refuses(q => { part(q, 2).children[0].attrs['data-math'] = 'inline'; }, '.children[2].children[0].data-math', /não aceito/);
  refuses(q => { q.children.splice(2, 1); }, '', /data-part="script"/);
  refuses(q => { q.children.splice(1, 1); }, '', /data-part="parameters"/);
  refuses(q => { q.children.splice(3, 1); }, '', /data-part="answers"/);
  refuses(q => { part(q, 3).children.push(field('tau')); }, '.children[3].children[1]', /diz qual é/);
  refuses(q => { part(q, 3).children[0].attrs['data-tolerance'] = '-1'; }, '.children[3].children[0].data-tolerance', /tolerância/);
  refuses(q => { part(q, 3).children[0].attrs['data-value'] = '1'; }, '.children[3].children[0].data-value', /não aceito/);
  refuses(q => { q.attrs['data-units'] = 'Hz=1 kHz=0.001'; }, '.data-units', /única unidade/, choice());
  refuses(q => { q.attrs['data-digits'] = '11'; }, '.data-digits', /1 a 10/, choice());
  // A parameter is only of a question with a script.
  refuses(q => { q.attrs['data-question'] = 'essay'; q.children.length = 1; }, '.children[0].children[0].children[1]', /data-parameter/);
  // The other texts can show one too.
  validateLecture(lesson(calculated(node('div', [p('Use ', shown('C'))], { 'data-part': 'hint' }))));
});

test('Lecture L11f: a mesma semente dá os mesmos valores, na faixa e no passo', () => {
  const next = mulberry32(2026), own = lectureAnswers.random(2026);
  for (let at = 0; at < 50; at += 1) assert.equal(own(), next());
  const three = question('calculated', [parameters(parameter('R', 100, 1000, 100), parameter('C', '1e-7', '1e-6', '1e-7'), parameter('Vin', 5, 12, .5)), script(RC), answers(field('fc'))]);
  three.children[0].children[0].children.push(shown('Vin'));
  const example = read(three);
  assert.deepEqual(lectureAnswers.variant(example, 2026), [500, 4e-7, 9.5]);
  const seen = [new Set(), new Set(), new Set()];
  for (let seed = 0; seed < 4000; seed += 1) lectureAnswers.variant(example, seed).forEach((value, index) => seen[index].add(value));
  assert.deepEqual([...seen[0]].sort((a, b) => a - b), Array.from({ length: 10 }, (_, k) => 100 * (k + 1)));
  assert.deepEqual([...seen[1]].sort((a, b) => a - b), Array.from({ length: 10 }, (_, k) => Number(`${k + 1}e-7`)));
  assert.deepEqual([...seen[2]].sort((a, b) => a - b), Array.from({ length: 15 }, (_, k) => 5 + k / 2));
  // Exactly the numbers of the file: never over the maximum, nor rounded to zero.
  const values = (...limits) => {
    const content = calculated();
    content.children[1].children[0] = parameter('R', ...limits);
    const { parameters: [{ count, at }] } = read(content);
    return Array.from({ length: Math.min(count, 5) }, (_, place) => at(place));
  };
  assert.deepEqual(values('0', '0.9999999995', '1'), [0]);
  assert.deepEqual(values('1', '10', '4'), [1, 5, 9]);
  assert.deepEqual(values('0.1', '0.3', '0.1'), [.1, .2, .3]);
  assert.deepEqual(values('-0.5', '0.5', '0.25'), [-.5, -.25, 0, .25, .5]);
  assert.deepEqual(values('1e-120', '1e-120', '1e-120'), [1e-120]);
  assert.deepEqual(values('1e-310', '3e-310', '1e-310'), [1e-310, 2e-310, 3e-310]);
  assert.deepEqual(values('1e300', '3E300', '1e300'), [1e300, 2e300, 3e300]);
  assert.deepEqual(values('1000000', '1000000.0003', '1e-4'), [1000000, 1000000.0001, 1000000.0002, 1000000.0003]);
  assert.deepEqual(values('0e-99999999', '0.000', '2.5e-4'), [0]);
});

test('Lecture L11f: a resposta é conferida com o que o script deu, na unidade do aluno', () => {
  const { solve, check } = lectureAnswers;
  const data = read(calculated());
  assert.equal(solve(data, [1591.5494309189535]), 'ready');
  const state = (text, unit = 0) => check(data, { fc: { text, unit } }).state;
  assert.deepEqual([state('1590'), state('1,6', 1), state('1700'), state('1,6'), state(''), state('1.6.0')], ['correct', 'correct', 'incorrect', 'incorrect', 'empty', 'unreadable']);
  for (const outputs of [[NaN], [Infinity], [], [1, 2], [{ re: 1, im: 1 }], [Float64Array.of(1, 2)]]) assert.equal(solve(read(calculated()), outputs), 'invalid');
  // Two fields: half of them is partly right.
  const two = read(question('calculated', [RANGES(), script(RC), answers(field('fc', { 'data-tolerance': '1' }, p('Corte')), field('tau', {}, p('Constante')))]));
  solve(two, [10, 0]);
  assert.deepEqual([check(two, { fc: { text: '11' }, tau: { text: '5' } }).state, check(two, { fc: { text: '9' }, tau: { text: '0' } }).state], ['partial', 'correct']);
  assert.deepEqual(lectureQuestionNotices(question('calculated', [RANGES(), script(RC), answers(field('fc', { 'data-tolerance': '1' }, p('Corte')), field('tau', {}, p('Constante')))])),
    [{ code: 'exact', detail: 'tau' }, { code: 'bare', detail: '' }]);
  // The key that the student sees has only the digits that matter.
  assert.deepEqual([{ value: 1591.5494309, relative: .02 }, { value: 1591.5494309, absolute: .01 }, { value: 1 / 3 }, { value: 0 }].map(lectureAnswers.shorter), [1592, 1591.55, 1 / 3, 0]);
});

test('Lecture L11f: as alternativas calculadas têm os algarismos pedidos e nunca se repetem', () => {
  const { solve, check } = lectureAnswers;
  const options = (outputs, attrs) => { const data = read(choice(attrs)); return [solve(data, outputs), data.options.map(({ content }) => content[0])]; };
  assert.deepEqual(options([1591.549, Float64Array.of(10000, .5, 1.5e-7)]), ['ready', ['1590', '10000', '0.500', '1.50e-7']]);
  assert.deepEqual(options([-2.5, 2.5], { 'data-digits': '1' }), ['ready', ['-3', '3']]);
  assert.deepEqual(options([123456789, 0], { 'data-digits': '5' }), ['ready', ['1.2346e8', '0']]);
  assert.deepEqual(options([1.001, Float64Array.of(1.002, 3)]), ['repeated', []]);
  for (const outputs of [[1], [1, Float64Array.of()], [1, new Float64Array(10)], [NaN, 1], [1, Float64Array.of(2, NaN)], [1, { re: 1, im: 1 }]]) assert.equal(options(outputs)[0], 'invalid');
  const data = read(choice());
  solve(data, [1, 2]);
  assert.deepEqual([0, 1, null].map(answer => check(data, answer).state), ['correct', 'incorrect', 'empty']);
});

test('Lecture L11f: a página do aluno leva o motor só quando ele é dado, e o motor das questões é autocontido', () => {
  const data = lesson(calculated());
  const scriptOf = html => /<script data-eevl-lecture-player>([\s\S]*)<\/script>/.exec(html)[1];
  assert.match(scriptOf(buildLecturePage(data, { engine: 'AAAA' })), /scripts: \(function createLectureScripts/);
  assert.doesNotMatch(scriptOf(buildLecturePage(data)), /createLectureScripts\(/);
  const alone = new Function(`return (${createLectureAnswers})()`)();
  assert.deepEqual(alone.variant(read(calculated()), 5), lectureAnswers.variant(read(calculated()), 5));
});

const filled = (type, change = {}) => ({ ...emptyLectureForm(type), statement: 'Com {R} Ω e {C} nF?', script: RC, parameters: [{ name: 'R', min: '100', max: '1000', step: '100' }, { name: 'C', min: '0,5', max: '2', step: '0,5' }], ...change });
const wrongOf = (type, change) => { const { field, code, detail } = lectureQuestionOf(filled(type, change)); return detail === undefined ? [field, code] : [field, code, detail]; };

test('Lecture L11f: as calculadas vão para o formulário e voltam iguais', () => {
  const extra = [node('div', [p('Certo, com {R} e ', shown('R'))], { 'data-part': 'feedback', 'data-when': 'correct' }), node('div', [p('Use ', shown('C'), ' em farad')], { 'data-part': 'hint' }),
    node('div', [p(node('code', ['\\frac{R}{C} \\{R\\}'], { 'data-math': 'inline' }))], { 'data-part': 'solution' })];
  const once = (...parts) => { const content = calculated(...parts); content.children[3].children[0].attrs['data-units'] = 'Hz kHz=0.001'; return content; };
  const two = question('calculated', [RANGES(), script(RC), answers(field('fc', { 'data-tolerance': '1', 'data-units': 'Hz kHz=0.001' }, p('Corte com ', shown('R'))), field('tau', {}, p('Constante')))], { 'data-attempts': '2' });
  for (const content of [once(...extra), two, choice({ 'data-digits': '4' }), choice()]) {
    validateLecture(lesson(content));
    for (const comma of [true, false]) {
      const result = lectureQuestionOf(lectureFormOf(structuredClone(content), { comma }));
      assert.equal(result.code, undefined, JSON.stringify(result));
      assert.equal(serializeLecture(lesson(result.content)), serializeLecture(lesson(content)));
    }
  }
  const form = lectureFormOf(calculated(...extra), { comma: true });
  assert.equal(form.statement, 'Com R = {R} Ω e C = {C} nF?');
  assert.deepEqual([form.hints[0], form.feedback.correct, form.solution], ['Use {C} em farad', 'Certo, com \\{R\\} e {R}', '$\\frac{R}{C} \\{R\\}$']);
  assert.deepEqual(form.fields, [{ name: 'fc', label: 'Frequência de corte', tolerance: '', percent: '2', units: { main: 'Hz', others: [{ name: 'kHz', value: '1000' }] } }]);
  // The signs of the text do not get in the name.
  const signs = lectureQuestionOf(filled('calculated', { statement: '*{v_1}* e **{v_2}**_x_', parameters: [1, 2].map(k => ({ name: `v_${k}`, min: '1', max: '2', step: '1' })) }));
  assert.deepEqual(signs.content.children[0].children[0].children, [node('em', [shown('v_1')]), ' e ', node('strong', [shown('v_2')]), '_x_']);
});

test('Lecture L11f: o formulário diz o que falta em uma questão calculada', () => {
  const row = (change, at = 0) => ({ parameters: filled('calculated').parameters.map((item, index) => index === at ? { ...item, ...change } : item) });
  assert.deepEqual(wrongOf('calculated', row({ name: '2R' })), ['parameters.0.name', 'parameter-name']);
  assert.deepEqual(wrongOf('calculated', row({ name: 'R' }, 1)), ['parameters.1.name', 'parameter-twice', 'R']);
  assert.deepEqual(wrongOf('calculated', row({ min: '' })), ['parameters.0.min', 'number']);
  assert.deepEqual(wrongOf('calculated', row({ max: 'dez' })), ['parameters.0.max', 'number']);
  assert.deepEqual(wrongOf('calculated', row({ max: '1' })), ['parameters.0.max', 'parameter-max']);
  assert.deepEqual(wrongOf('calculated', row({ step: '0' })), ['parameters.0.step', 'parameter-step']);
  assert.deepEqual(wrongOf('calculated', row({ step: '1e-9' })), ['parameters.0.step', 'parameter-small']);
  assert.deepEqual(wrongOf('calculated', row({ min: '1e16', max: '1.0000000000000004e16', step: '1' })), ['parameters.0.step', 'parameter-small']);
  assert.deepEqual(wrongOf('calculated', { parameters: [{ name: '', min: '', max: '', step: '' }] }), ['parameters.0.name', 'parameters']);
  assert.deepEqual(wrongOf('calculated', { statement: 'Só {R}' }), ['statement', 'parameter-unseen', 'C']);
  assert.deepEqual(wrongOf('calculated', { hints: ['', 'Veja {L}'] }), ['hints.1', 'parameter-unknown', 'L']);
  assert.deepEqual(wrongOf('calculated', { script: ' \n' }), ['script', 'script-empty']);
  assert.deepEqual(wrongOf('calculated', { fields: [LECTURE_FORM_ROWS.fields(), LECTURE_FORM_ROWS.fields()] }), ['fields.0.label', 'field-label']);
  assert.deepEqual(wrongOf('calculated-choice', { unit: 'k Hz' }), ['unit', 'unit-name']);
  assert.deepEqual(wrongOf('calculated-choice', { digits: '11' }), ['digits', 'digits']);
  // The names of the answers are the ones of the script.
  const named = lectureQuestionOf(filled('calculated', { script: 'function [fc, tau] = resposta(R, C)\nend', fields: ['a', 'b', 'c'].map(label => ({ ...LECTURE_FORM_ROWS.fields(), label })) })).content;
  assert.deepEqual(named.children[3].children.map(({ attrs }) => attrs['data-name']), ['fc', 'tau', 'y3']);
  validateLecture(lesson(named));
});

test('Lecture L11f: a primeira linha do script acompanha os parâmetros, e só ela', () => {
  const code = 'function fc = resposta(R, C)\n  fc = R*C;\nend\nfunction y = outra(R, C)\nend';
  assert.equal(renameLectureInputs(code, ['R', 'C'], ['R', 'C', 'L']), code.replace('resposta(R, C)', 'resposta(R, C, L)'));
  assert.equal(renameLectureInputs(code, ['R'], ['R', 'L']), code);
  assert.equal(renameLectureInputs('function y = resposta()\nend', [], ['x']), 'function y = resposta(x)\nend');
});

/** script-run.js without a Worker: what it runs is checked in lecture-script-engine.test.mjs. */
const direct = {
  async compile(source, { lang } = {}) {
    const { ok, code, errors, functionArity } = compileScript(source, { exportFunctions: ['resposta'], lang });
    if (!ok) throw Object.assign(new Error('syntax'), { kind: 'syntax', errors: errors.map(({ code, message, loc }) => ({ code, message, line: loc?.line ?? null })) });
    return { module: await import(`data:text/javascript,${encodeURIComponent(code)}`), inputs: functionArity.resposta.nin, outputs: functionArity.resposta.nout };
  },
  async run({ module, outputs }, cases) {
    return cases.map((values, at) => {
      try { return bindFunction(module, createScriptContext(), 'resposta', { nargout: outputs })(values); } catch (error) { throw Object.assign(new Error(error.message), { kind: 'run', line: error.line, at }); }
    });
  },
};

test('Lecture L11f: o teste do script diz qual é o problema, com a linha e os valores', async () => {
  const tried = (type, source, scripts = direct, options) => testLectureScript(lectureQuestionOf(filled(type, { script: source })).content, scripts, options);
  const problem = async (...given) => { const { code, detail, line } = await tried(...given); return [code, detail, line]; };
  for (const lang of ['pt-BR', 'en', 'es']) for (const type of ['calculated', 'calculated-choice']) assert.equal(await tried(type, lectureScriptStart(type, ['R', 'C'], lang)), null, `${type} ${lang}`);
  const fc = body => `function y = resposta(R, C)\n  ${body}\nend`;
  const [code, , line] = await problem('calculated', fc('y = (R +;'));
  assert.deepEqual([code, line], ['script-syntax', 2]);
  assert.deepEqual(await problem('calculated', 'function y = resposta(R)\n  y = R;\nend'), ['script-inputs', '1', null]);
  assert.deepEqual(await problem('calculated-choice', fc('y = R;')), ['script-outputs', '1', null]);
  // Only one of the values fails, and it is found among all of them.
  const [found, detail] = await problem('calculated', fc('y = 1/(R - 300)/(C ~= 0.5) + 0*(C == 1.5);'));
  assert.equal(found, 'script-value');
  assert.match(detail, /^R = \d+; C = \d(,5)?$/);
  assert.match((await problem('calculated', fc('y = 1/(C ~= 0.5);'), direct, { lang: 'en' }))[1], /^R = \d+, C = 0\.5$/);
  const [stopped, message, at] = await problem('calculated', fc("v = [1 2]; y = v(R);"));
  assert.deepEqual([stopped, at], ['script-run', 2]);
  assert.match(message, /300|100|\d+.*R = /);
  assert.deepEqual(await problem('calculated-choice', 'function [a, b] = resposta(R, C)\n  a = R; b = R;\nend'), ['script-repeated', '', null]);
  // Two equal options in few of the sets are not a problem: the student gets another one.
  assert.equal(await tried('calculated-choice', 'function [a, b] = resposta(R, C)\n  a = R; b = 300;\nend'), null);
  const failing = kind => ({ ...direct, run: async () => { throw Object.assign(new Error(kind), { kind, at: 0 }); } });
  assert.equal((await problem('calculated', fc('y = R;'), failing('time')))[0], 'script-time');
  assert.equal((await problem('calculated', fc('y = R;'), failing('unavailable')))[0], 'script-engine');
  await assert.rejects(tried('calculated', fc('y = R;'), failing('stopped')), ({ kind }) => kind === 'stopped');
  // All the sets when they are few, and 200 different ones when they are many.
  let count = 0;
  const counting = { ...direct, run: (compiled, cases) => { count = new Set(cases.map(String)).size; assert.equal(count, cases.length); return direct.run(compiled, cases); } };
  await tried('calculated', fc('y = R;'), counting);
  assert.equal(count, 40);
  await testLectureScript(calculated(), counting);
  assert.equal(count, 200);
});

test('Lecture L11f: os limites e o passo guardam os algarismos do arquivo e do professor', () => {
  const limits = question => {
    const { 'data-min': min, 'data-max': max, 'data-step': step } = question.children.find(({ attrs }) => attrs['data-part'] === 'parameters').children[0].attrs;
    return [min, max, step];
  };
  const count = question => lectureAnswers.range(...limits(question)).count;
  const under = '0.99999999999999999';
  const content = calculated();
  Object.assign(content.children.find(({ attrs }) => attrs['data-part'] === 'parameters').children[0].attrs, { 'data-min': '0', 'data-max': under, 'data-step': '1' });
  assert.equal(count(content), 1);
  for (const comma of [false, true]) {
    // Another field changes, and these ones do not.
    const form = lectureFormOf(structuredClone(content), { comma });
    form.attempts = '2';
    const { content: saved } = lectureQuestionOf(form);
    assert.equal(saved.attrs['data-attempts'], '2');
    assert.deepEqual([limits(saved), count(saved)], [['0', under, '1'], 1]);
  }
  const typed = (min, max, step) => {
    const { parameters } = filled('calculated');
    const { content: made } = lectureQuestionOf(filled('calculated', { parameters: [{ ...parameters[0], min, max, step }, ...parameters.slice(1)] }));
    validateLecture(lesson(made));
    return limits(made);
  };
  assert.deepEqual(typed('0', ' 0,99999999999999999 ', '1'), ['0', under, '1']);
  assert.deepEqual(typed('-0,50', '+1.', ',25'), ['-0.50', '1', '0.25']);
  assert.deepEqual(typed('−1,5 × 10^-3', '007e+2', '1E-3'), ['-1.5e-3', '7e2', '1e-3']);
  assert.deepEqual(typed('0,000e9', '1x10^2', '1*10 ^ 0'), ['0', '1e2', '1']);
});
