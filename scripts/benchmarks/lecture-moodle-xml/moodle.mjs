// The Moodle XML of the Lecture in the question bank of a real Moodle: what is imported, and whether the same answers get the same grade there and here.
//   node scripts/benchmarks/lecture-moodle-xml/moodle.mjs <moodle>      (../lecture-scorm/moodle/install.sh makes one, with its database running)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lectureMoodleQuestions, lectureMoodleXml } from '../../../assets/js/lecture/moodle-xml.js';
import { lectureAnswers } from '../../../assets/js/lecture/question-answers.js';
import { lessonOf, NEAR, QUESTIONS } from '../../lib/lecture-moodle-questions.mjs';

const [moodle] = process.argv.slice(2);
if (!moodle) throw new Error('Diga a pasta do Moodle de testes.');

const lesson = lessonOf(QUESTIONS);
const found = lectureMoodleQuestions(lesson), byId = Object.fromEntries(found.map(entry => [entry.id, entry]));
assert.deepEqual(found.filter(({ level }) => level === 'none'), []);
assert.deepEqual(Object.fromEntries(found.filter(({ level }) => level === 'near').map(({ id, notes }) => [id, notes.filter(({ level }) => level === 'near').map(({ code }) => code)])), NEAR);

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
  for (const text of ['1.6e3', '1.6x10^3', '1.6*10^3'].map(written)) add(id, { text, unit: 0 }, { answer: text, ...(units.length > 1 ? { unit: units[0].name } : {}) });
}
for (const text of ["lei de d'Alembert", 'LEI DE D’ALEMBERT', ' lei de d\'Alembert ', 'capacitor', 'CAPTOR', 'cap tor', 'captors', '2*x', '2\\*x', '2ax', 'tensão', 'TENSÃO', 'tensa\u0303o', 'tensao', 'a.b|c(d', 'axb|c(d', '"onda"', '“onda”', 'onda', 'nada']) add('curta', text, { answer: text });
for (const text of ['Volt', 'volt', ' Volt ']) add('exata', text, { answer: text });
const items = ['farad < 1', 'henry', 'henry', 'tesla'];
for (const one of [0, 1, 3, null]) for (const two of [0, 1, 2, 3, null]) for (const three of [1, 3, null]) if ([one, two, three].some(value => value !== null)) add('pares', [one, two, three], { pairs: [one, two, three].map(value => (value === null ? null : items[value])) });
add('texto', 'Minha resposta', { answer: 'Minha resposta', answerformat: '1' });
for (const tipo of [0, 1, 2, null]) for (const ganho of ['-20', written('-20.5'), written('-20.6'), written('0.0000001'), null]) for (const nome of ['d’Alembert', 'a}b#c~d', '*', 'x', null]) for (const eq of [0, 1, null]) {
  if ([tipo, ganho, nome, eq].every(value => value === null)) continue;
  const here = { ...(tipo === null ? {} : { tipo }), ...(ganho === null ? {} : { ganho: { text: ganho } }), ...(nome === null ? {} : { nome }), ...(eq === null ? {} : { eq }) };
  add('lacunas', here, { gaps: [tipo, ganho, nome, eq] });
}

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
assert.equal(there.lacunas.mark, 5);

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
// What is said to be the same is the same, and what is said to be different is.
assert.deepEqual(Object.keys(different).sort(), Object.keys(NEAR).sort());
console.log(`OK: ${cases.length} respostas corrigidas pelo Moodle e pela aula.`);
}
} finally { rmSync(folder, { recursive: true, force: true }); }
