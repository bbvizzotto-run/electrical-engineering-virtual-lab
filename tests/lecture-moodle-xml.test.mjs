// The questions of a lesson as Moodle XML (assets/js/lecture/moodle-xml.js). What a real Moodle does with this file is
// scripts/benchmarks/lecture-moodle-xml/moodle.mjs; the window of the editor is scripts/check-lecture-moodle-xml-browser.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lectureMoodleQuestions, lectureMoodleXml } from '../assets/js/lecture/moodle-xml.js';
import { messages } from '../experiments/lecture-l2/messages.js';
import { answers, el, feedback, gap, item, lessonOf, math, NEAR, options, p, part, PNG, question, QUESTIONS, statement } from '../scripts/lib/lecture-moodle-questions.mjs';

const convert = (...objects) => lectureMoodleQuestions(lessonOf(objects));
const one = (...args) => convert(question('q', ...args))[0];
const codes = ({ notes }, level) => notes.filter(note => note.level === level).map(({ code }) => code);
const decoded = xml => xml.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');
const all = lectureMoodleQuestions(lessonOf(QUESTIONS)), byId = Object.fromEntries(all.map(entry => [entry.id, entry]));
const image = src => el('img', { alt: 'x', src });

test('the questions of the trial go, and what Moodle grades in another way is said', () => {
  assert.deepEqual(all.map(({ id }) => id), QUESTIONS.map(({ id }) => id));
  assert.deepEqual(all.filter(({ level }) => level === 'none'), []);
  assert.deepEqual(Object.fromEntries(all.filter(({ level }) => level === 'near').map(entry => [entry.id, codes(entry, 'near')])), NEAR);
});

test('texts: equations with the number of the lesson, images as files, and signs of XML', () => {
  const { xml } = byId.uma;
  assert.match(decoded(xml), /\\\(\\frac\{1\}\{2\\pi RC\} &lt; 1\\\)/);
  assert.match(decoded(xml), /\\\[V = RI\\tag\{1\}\\\]/);
  assert.equal(xml.split(`<file name="imagem-1.png" path="/" encoding="base64">${PNG}</file>`).length, 3);
  assert.match(xml, /<defaultgrade>3<\/defaultgrade><penalty>0\.25<\/penalty>/);
  assert.match(xml, /<single>true<\/single><shuffleanswers>true<\/shuffleanswers>/);
  const written = decoded(convert(question('q', 'truefalse', { 'data-answer': 'true' }, statement(p('\\(a\\) e $$b$$ ', el('a', { href: '#s' }, 'aqui'), el('a', { href: 'https://a.b/?c=1&d=2' }, 'fora')))))[0].xml);
  assert.match(written, /\\<span><\/span>\(a\\\) e \$<span><\/span>\$b\$<span><\/span>\$ aqui<a href="https:\/\/a\.b\/\?c=1&amp;d=2">fora<\/a>/);
});

test('a question that Moodle cannot take says why, and has no XML', () => {
  const reasons = {
    grades: one('choice', {}, statement(), options(item({ 'data-grade': '100' }, p('a')), item({ 'data-grade': '37' }, p('b')))),
    'image-path': one('truefalse', { 'data-answer': 'true' }, statement(image('figuras/a.png'))),
    'gap-units': one('cloze', {}, statement(p(el('span', { 'data-gap': 'g' }))), gap('g', 'numeric', { 'data-units': 'V=1 mV=1000' }, answers(item({ 'data-value': '1' })))),
    'units-scale': one('numeric', { 'data-units': 'F=1 x=1.23456789012e-15' }, statement(), answers(item({ 'data-value': '1' }))),
    'pairs-rich': one('matching', {}, statement(), pairs([p('a'), p(math('x'))], [p('b'), p('y')])),
    'pairs-long': one('matching', {}, statement(), pairs([p('a'), p('x'.repeat(256))], [p('b'), p('y')])),
    'pairs-same': one('matching', {}, statement(), pairs([p('a'), p('x')], [p('b'), p(el('strong', {}, 'x'))])),
  };
  for (const [code, entry] of Object.entries(reasons)) assert.deepEqual([codes(entry, 'none'), entry.level, entry.xml], [[code], 'none', null], code);
  // The limits: what the reason says can go.
  assert.equal(one('matching', {}, statement(), pairs([p('a'), p('x'.repeat(255))], [p('b'), p('y')])).level, 'same');
  assert.throws(() => lectureMoodleXml({ title: 'A' }, Object.values(reasons)), /Nenhuma questão/);
});
function pairs(...list) { return el('dl', { 'data-part': 'pairs' }, ...list.flatMap(([left, right]) => [el('dt', {}, left), el('dd', {}, right)])); }

test('what does not go as it is, is said', () => {
  const noted = (...args) => codes(one(...args), 'info');
  assert.deepEqual(noted('truefalse', { 'data-answer': 'true', 'data-reveal': 'never' }, statement(), part('hint', p('p')), part('solution', p('s'))), ['never', 'hints']);
  assert.deepEqual(noted('numeric', { 'data-units': 'V' }, statement(), answers(item({ 'data-value': '1' })), el('div', { 'data-part': 'feedback', 'data-when': 'correct' }, p('x'))), ['comments', 'unit']);
  assert.deepEqual(noted('truefalse', { 'data-answer': 'true' }, statement()), []);
});

test('another weight, or another reading of the answer, is never offered as the same', () => {
  const near = (...args) => { const entry = one(...args); assert.equal(entry.level, 'near'); return entry.notes.filter(({ level }) => level === 'near').map(({ code, values }) => [code, values]); };
  const value = text => answers(item({ 'data-value': text })), hole = name => el('span', { 'data-gap': name });
  assert.deepEqual(near('truefalse', { 'data-answer': 'true', 'data-weight': '0' }, statement()), [['practice', { there: 1 }]]);
  assert.deepEqual(near('essay', {}, statement(), part('solution', p('s'))), [['essay', {}]]);
  assert.deepEqual(near('short', {}, statement(), value('a b')), [['spaces', {}]]);
  assert.equal(one('short', {}, statement(), value(' ab ')).level, 'same');
  const two = (attrs, first, second) => ['cloze', attrs, statement(p(hole('a'), hole('b'))), gap('a', 'short', first, value('um')), gap('b', 'short', second, value('dois'))];
  // The weight that nobody wrote is 1, and the sum of the gaps is 2.
  assert.deepEqual(near(...two({}, {}, {})), [['cloze-weight', { here: 1, there: 2 }]]);
  assert.deepEqual(near(...two({ 'data-weight': '3' }, {}, {})), [['cloze-weight', { here: 3, there: 2 }]]);
  // Only practice: there it is worth the sum too, and that is what is said.
  assert.deepEqual(near(...two({ 'data-weight': '0' }, {}, {})), [['practice', { there: 2 }]]);
  assert.deepEqual(near(...two({ 'data-weight': '0' }, {}, { 'data-weight': '4' })), [['practice', { there: 5 }]]);
  assert.deepEqual(near('cloze', { 'data-weight': '0' }, statement(p(hole('a'))), gap('a', 'short', {}, value('um'))), [['practice', { there: 1 }]]);
  assert.match(one(...two({ 'data-weight': '0' }, {}, { 'data-weight': '4' })).xml, /<defaultgrade>5<\/defaultgrade>/);
  const weights = (...args) => { const entry = one(...args); assert.equal(entry.level, 'same'); return [...entry.xml.matchAll(/\{(\d+):SHORTANSWER/g)].map(([, weight]) => weight); };
  assert.deepEqual(weights(...two({ 'data-weight': '2' }, {}, {})), ['1', '1']);
  assert.deepEqual(weights(...two({ 'data-weight': '9' }, {}, { 'data-weight': '2' })), ['3', '6']);
  // A number that cannot be read stops the whole question here, and only its gap there. Alone, it is the same.
  const number = gap('b', 'numeric', {}, value('5'));
  assert.deepEqual(near('cloze', { 'data-weight': '2' }, statement(p(hole('a'), hole('b'))), gap('a', 'short', {}, value('um')), number), [['gap-number', {}]]);
  assert.equal(one('cloze', {}, statement(p(hole('b'))), number).level, 'same');
});

test('the name joins the blocks of the statement with a space', () => {
  const entry = one('truefalse', { 'data-answer': 'true', 'data-color': 'red' }, statement(p('Leia.'), el('ul', {}, el('li', {}, 'um'), el('li', {}, 'dois'))));
  assert.deepEqual([entry.title, codes(entry, 'info')], ['Leia. um dois', ['style']]);
});

test('a solution that is never shown does not go to a place that a student sees', () => {
  const { xml } = one('choice', { 'data-reveal': 'never' }, statement(), options(item({ 'data-grade': '100' }, p('a')), item({}, p('b'))), part('solution', p('SEGREDO')));
  assert.doesNotMatch(xml, /SEGREDO/);
});

test('the file has the category of the lesson and only the questions chosen', () => {
  const file = lectureMoodleXml({ title: 'Aula 1/2: R & C' }, [byId.exata, byId.texto]);
  assert.match(file, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<quiz>\n<question type="category"><category><text>\$course\$\/top\/Aula 1\/\/2: R &amp; C<\/text>/);
  assert.deepEqual([...file.matchAll(/<question type="([a-z]+)">/g)].map(([, type]) => type), ['category', 'shortanswer', 'essay']);
});

test('each reason has its text in the three languages', () => {
  const source = readFileSync(new URL('../assets/js/lecture/moodle-xml.js', import.meta.url), 'utf8');
  const used = new Set([...source.matchAll(/note\((?:files \? )?'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap(([, first, second]) => [first, second]).filter(Boolean));
  assert.ok(used.size > 20 && used.has('gap-image'));
  for (const code of used) assert.equal(messages[`moodle-xml-${code}`]?.filter(Boolean).length, 3, code);
});
