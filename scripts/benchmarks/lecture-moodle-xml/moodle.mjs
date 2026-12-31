// The Moodle XML of the Lecture in the question bank of a real Moodle: what is imported, and whether the same answers get the same grade there and here.
//   node scripts/benchmarks/lecture-moodle-xml/moodle.mjs <moodle>      (../lecture-scorm/moodle/install.sh makes one, with its database running)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLectureCalculated } from '../../../assets/js/lecture/moodle-calculated.js';
import { lectureMoodleQuestions, lectureMoodleXml } from '../../../assets/js/lecture/moodle-xml.js';
import { lectureAnswers } from '../../../assets/js/lecture/question-answers.js';
import { createLectureScripts } from '../../../assets/js/lecture/script-run.js';
import { CALCULATED, CALCULATED_NEAR, lessonOf, NEAR, QUESTIONS, WEIGHT } from '../../lib/lecture-moodle-questions.mjs';
import { LECTURE_ENGINE, withWorker } from '../../lib/lecture-script-worker.mjs';

const [moodle] = process.argv.slice(2);
if (!moodle) throw new Error('Diga a pasta do Moodle de testes.');

const lesson = lessonOf([...QUESTIONS, ...CALCULATED]), DIFFERENT = { ...NEAR, ...CALCULATED_NEAR };
let calculated;
await withWorker(async () => { calculated = await readLectureCalculated(lesson, createLectureScripts(async () => LECTURE_ENGINE)); });
const found = lectureMoodleQuestions(lesson, calculated), byId = Object.fromEntries(found.map(entry => [entry.id, entry]));
assert.deepEqual(found.filter(({ level }) => level === 'none'), []);
assert.deepEqual(Object.fromEntries(found.filter(({ level }) => level === 'near').map(({ id, notes }) => [id, notes.filter(({ level }) => level === 'near').map(({ code }) => code)])), DIFFERENT);

const read = Object.fromEntries(lesson.slides[0].objects.map(({ id, content }) => [id, lectureAnswers.read(content)]));
const folder = mkdtempSync(join(tmpdir(), 'eevl-xml-'));
try {
// Moodle reads the number as its language writes it. Here both are read, always.
for (const [language, separator] of [['en', '.'], ['pt_br', ',']]) {
// Each case: what the student gives here, and the same in Moodle.
const cases = [], written = text => text.replace('.', separator);
const add = (id, here, there) => cases.push({ id, response: there, expected: lectureAnswers.check(read[id], here) });
const subsets = count => Array.from({ length: 2 ** count - 1 }, (_, mask) => Array.from({ length: count }, (_item, index) => index).filter(index => (mask + 1) & (1 << index)));
for (const id of ['uma', 'negativa']) read[id].options.forEach((_, index) => add(id, index, { choice: index }));
for (const id of ['varias', 'todas']) for (const chosen of subsets(read[id].options.length)) add(id, chosen, { choices: chosen });
for (const id of ['verdade', 'mentira']) for (const value of [true, false]) add(id, value, { answer: value ? '1' : '0' });
for (const id of ['corte', 'pequeno', 'escala', 'misturadas']) {
  const { units, answers: list } = read[id], edge = answer => Math.max(answer.absolute, answer.relative * Math.abs(answer.value));
  const values = [0, ...list.flatMap(answer => [0, .5, .999999, 1, 1.000001, 3].flatMap(times => [answer.value + times * edge(answer), answer.value - times * edge(answer)]))];
  units.forEach(({ name, factor }, unit) => {
    for (const value of new Set([...values, ...values.map(number => number * factor)])) add(id, { text: written(String(value)), unit }, { answer: written(String(value)), ...(units.length > 1 ? { unit: name } : {}) });
  });
  for (const text of ['abc', '--1', '1 2 x']) add(id, { text, unit: 0 }, { answer: text, ...(units.length > 1 ? { unit: units[0].name } : {}) });
  for (const text of ['1.6e3', '1.6x10^3', '1.6*10^3'].map(written)) add(id, { text, unit: 0 }, { answer: text, ...(units.length > 1 ? { unit: units[0].name } : {}) });
}
for (const text of ["d'Alembert", 'D’ALEMBERT', ' d\'Alembert ', 'capacitor', 'CAPTOR', 'cap tor', 'captors', '2*x', '2\\*x', '2ax', 'tensão', 'TENSÃO', 'tensa\u0303o', 'tensao', 'a.b|c(d', 'axb|c(d', '"onda"', '“onda”', 'onda', 'nada']) add('curta', text, { answer: text });
for (const text of ["lei de d'Alembert", ' LEI DE D’ALEMBERT ', "lei  de d'Alembert", "lei\tde d'Alembert", "leide d'Alembert"]) add('espacos', text, { answer: text });
for (const value of [true, false]) add('pratica', value, { answer: value ? '1' : '0' });
for (const text of ['Volt', 'volt', ' Volt ']) add('exata', text, { answer: text });
const items = ['farad < 1', 'henry', 'henry', 'tesla'];
for (const one of [0, 1, 3, null]) for (const two of [0, 1, 2, 3, null]) for (const three of [1, 3, null]) if ([one, two, three].some(value => value !== null)) add('pares', [one, two, three], { pairs: [one, two, three].map(value => (value === null ? null : items[value])) });
add('texto', 'Minha resposta', { answer: 'Minha resposta', answerformat: '1' });
for (const tipo of [0, 1, 2, null]) for (const ganho of ['-20', written('-20.5'), written('-20.6'), written('0.0000001'), 'abc', null]) for (const nome of ['d’Alembert', 'a}b#c~d', '*', 'x', null]) for (const eq of [0, 1, null]) {
  if ([tipo, ganho, nome, eq].every(value => value === null)) continue;
  const here = { ...(tipo === null ? {} : { tipo }), ...(ganho === null ? {} : { ganho: { text: ganho } }), ...(nome === null ? {} : { nome }), ...(eq === null ? {} : { eq }) };
  add('lacunas', here, { gaps: [tipo, ganho, nome, eq] });
}
for (const a of ['um', 'x', null]) for (const b of [0, 1, null]) for (const c of ['dois', 'quase', 'x', null]) if ([a, b, c].some(value => value !== null)) add('dividida', Object.fromEntries(Object.entries({ a, b, c }).filter(([, value]) => value !== null)), { gaps: [a, b, c] });
for (const a of ['um', 'x']) for (const b of ['duas palavras', 'duas  palavras', 'x']) add('indivisa', { a, b }, { gaps: [a, b] });
for (const a of ['um', 'x']) for (const b of ['dois', 'x']) add('treino', { a, b }, { gaps: [a, b] });
for (const a of ['um', 'x']) add('treino-uma', { a }, { gaps: [a] });
for (const text of ['5', '6', 'abc']) add('numero', { a: { text } }, { gaps: [text] });

// Every set of values of the file, with answers around the limits of the tolerance, and each unit. In the lesson, the key is what the script gave.
for (const { id } of CALCULATED) calculated.get(id).sets.forEach(({ results }, index) => {
  const { gaps } = read[id], variant = index + 1;
  if (!gaps) {
    assert.equal(lectureAnswers.solve(read[id], [results[0], results.slice(1)]), 'ready');
    // At the half between two numbers, the last digit can be any of the two.
    const texts = read[id].options.map(({ content }, place) => [Number(content[0]), ...[1 - 1e-12, 1 + 1e-12].map(near => Number((results[place] * near).toPrecision(read[id].digits)))]);
    results.forEach((_, place) => { add(id, place, { choice: place }); Object.assign(cases.at(-1), { variant, values: calculated.get(id).sets[index].values, texts }); });
    return;
  }
  lectureAnswers.solve(read[id], results);
  const [{ name, units, absolute, relative }] = gaps, [value] = results, edge = Math.max(absolute, relative * Math.abs(value));
  const limits = [0, .5, .99999, 1.00001, 2].flatMap(times => [value + times * edge, value - times * edge]);
  units.length ? units.forEach(one) : one({ factor: 1 }, 0);
  function one({ name: unit, factor }, place) {
    for (const number of new Set([...limits, ...limits.map(limit => limit * factor)])) {
      add(id, { [name]: { text: written(String(number)), unit: place } }, { answer: written(String(number)), ...(units.length > 1 ? { unit } : {}) });
      Object.assign(cases.at(-1), { variant, values: calculated.get(id).sets[index].values, edge, value });
    }
  }
});

  writeFileSync(join(folder, 'questoes.xml'), lectureMoodleXml(lesson, found));
  writeFileSync(join(folder, 'cases.json'), JSON.stringify(cases));
  const output = execFileSync('php', [join(dirname(fileURLToPath(import.meta.url)), 'import.php'), moodle, join(folder, 'questoes.xml'), join(folder, 'cases.json'), language], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'inherit'] });
  const result = JSON.parse(output.slice(output.lastIndexOf('{"moodle"')));
if (process.env.SHOW) console.log(JSON.stringify(result.questions, null, 1));
assert.equal(result.messages, '');
assert.deepEqual([result.imported, result.separator], [true, separator]);
console.log(`Moodle ${result.moodle}, ${language}: ${result.questions.length} questões importadas em "${result.questions[0].category}".`);

// The texts, as they arrived.
const there = Object.fromEntries(result.questions.map(entry => [entry.id, entry]));
assert.deepEqual([there.uma.name, there.uma.mark, there.uma.penalty, there.uma.hints, there.uma.files.map(([area]) => area)], ['Tipo &< filtro>', 3, .25, 1, ['questiontext', 'generalfeedback']]);
assert.ok(there.uma.text.includes('\\(\\frac{1}{2\\pi RC} &lt; 1\\)') && there.uma.text.includes('\\[V = RI\\tag{1}\\]'), there.uma.text);
assert.deepEqual(there.uma.options, [['<p>\\(f_c = \\left\\{ x \\right\\}\\)</p>', ''], ['<p>metade</p>', '<p>Quase: &quot;50%&quot;.</p>'], ['<p>nada</p>', '']]);
assert.deepEqual([there.pares.options, there.pares.files.map(([area]) => area)], [['farad < 1', 'henry', 'tesla'], ['subquestion']]);
assert.deepEqual(there.lacunas.options, [
  [['passa-baixas ~ 100% = {a} #1 &quot;b&quot; \\x', ''], ['passa-altas', '<p>Não: } ~ # é o contrário.</p>'], ['=nada', '']], [['-20', ''], ['1.0E-7', '']],
  [["d'Alembert", '<p>Boa.</p>'], ['d’Alembert', '<p>Boa.</p>'], ['a}b#c~d', ''], ['\\*', '']], [['<p>\\(\\frac{a}{b} \\left\\{ c \\right\\} \\#\\)</p>', ''], ['<p>\\(x_{1}\\)</p>', '']]]);
// The total of each question is the one of the lesson, but where it is said that it is not.
for (const [id, { mark }] of Object.entries(there)) assert.equal(mark === read[id].weight, !(DIFFERENT[id] ?? []).some(code => WEIGHT.includes(code)), `${id}: ${mark}, ${read[id].weight}`);
assert.deepEqual([there.lacunas.mark, there.dividida.mark, there.indivisa.mark, there.pratica.mark, there.treino.mark, there['treino-uma'].mark], [5, 8, 2, 1, 3, 1]);
// And what the window says that it is there, is.
for (const { id, mark, notes } of found) {
  assert.equal(there[id].mark, mark, id);
  for (const { values } of notes) if (values.there !== undefined) assert.equal(values.there, there[id].mark, id);
}

// The calculated ones, as the student reads them: the values in the text and in the solution, and never in an equation.
const digits = text => Number(text.replace(/^<p>|( \S+)?<\/p>$/g, '').replace(separator, '.'));
cases.forEach((test, index) => {
  if (test.variant === undefined) return;
  const { variants, text, general, hints, answers: options, right } = result.cases[index], shown = test.values.map(value => written(String(value))), at = `${test.id} ${test.variant}`;
  assert.equal(variants, calculated.get(test.id).sets.length, at);
  if (test.id === 'filtro') {
    assert.equal(text, `<p>Corte com R = ${shown[0]} Ω e C = ${shown[1]} nF, em \\(f_c = \\frac{1}{2\\pi {R }{C }} = \\sqrt{R } { =2}\\), &#123;R} e &#123;=1+1}?</p><p>Frequência de corte</p>`);
    assert.deepEqual([general, hints], [`<p>Com ${shown[1]} nF e \\(\\frac{R }{2}\\).</p>`, [`<p>São ${shown[0]} Ω.</p>`]]);
  } else assert.ok(text.startsWith(`<p>Com ${read[test.id].parameters.map(({ name }, place) => `${name} = ${shown[place]}; `).join('')}`), `${at}: ${text}`);
  if (test.texts) {
    // Moodle writes the same number, and not always in the same way. Never two equal ones.
    assert.equal(new Set(options.map(digits)).size, options.length, `${at}: ${options.join(', ')}`);
    options.forEach((option, place) => assert.ok(test.texts[place].some(text => Math.abs(digits(option) - text) <= 1e-9 * Math.abs(text)), `${at}: ${option}, ${test.texts[place]}`));
  } else {
    options.forEach(option => assert.ok(Math.abs(option - test.value) <= 1e-9 * Math.abs(test.value), `${at}: ${option}, ${test.value}`));
    // The right answer that Moodle shows is right.
    assert.ok(Math.abs(Number(right.answer.replace(separator, '.')) - test.value) <= Math.max(test.edge / 5, 1e-8 * Math.abs(test.value)), `${at}: ${right.answer}, ${test.value}`);
  }
});

const different = {};
cases.forEach((test, index) => {
  const { fraction, state } = result.cases[index];
  if (test.id === 'texto') { assert.match(state, /needsgrading/); return; }
  // What cannot be read here takes no attempt; there, it is worth nothing at the end.
  const wanted = ['empty', 'unreadable'].includes(test.expected.state) ? 0 : test.expected.grade / 100;
  if (Math.abs((fraction ?? 0) - wanted) > 1e-5) (different[test.id] ??= []).push({ response: test.response, moodle: fraction, lecture: wanted });
});
for (const id of Object.keys(read)) console.log(`${id}: ${cases.filter(test => test.id === id).length} respostas, ${different[id]?.length ?? 0} com outra nota (${byId[id].level})`);
if (process.env.SHOW) console.log(JSON.stringify(different, null, 1).slice(0, 6000));
assert.ok(different.lacunas.every(({ response }) => response.gaps[1] === 'abc'), 'Só com o número ilegível');
// What is said to be the same is the same, and what is said to be different is.
assert.deepEqual(Object.keys(different).sort(), Object.keys(DIFFERENT).filter(id => DIFFERENT[id].some(code => !WEIGHT.includes(code))).sort());
console.log(`OK: ${cases.length} respostas corrigidas pelo Moodle e pela aula.`);
}
} finally { rmSync(folder, { recursive: true, force: true }); }
