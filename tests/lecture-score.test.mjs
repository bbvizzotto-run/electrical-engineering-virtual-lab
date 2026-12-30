import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LECTURE_VERSION, validateLecture } from '../assets/js/lecture/document.js';
import { lectureAnswers } from '../assets/js/lecture/question-answers.js';
import { emptyLectureForm, lectureFormOf, lectureQuestionOf } from '../assets/js/lecture/question-form.js';
import { createLectureScore } from '../assets/js/lecture/question-score.js';

const score = createLectureScore();
const right = { state: 'correct', grade: 100 }, wrong = { state: 'incorrect', grade: 0 }, half = { state: 'partial', grade: 50 };
/** The record after these checks. The last one of `closes` ends the question. */
const after = (results, { penalty = 0, closes = false } = {}) => results.reduce((record, result, at) => score.check(record, result, penalty, result === right || (closes && at === results.length - 1)), score.create('v'));
const item = (id, record, weight = 1, type = 'numeric') => ({ id, type, weight, record });

test('fica a melhor resposta, com o desconto dos erros de antes dela', () => {
  assert.equal(after([right]).best, 100);
  assert.equal(after([wrong, wrong, right]).best, 100);
  assert.equal(after([wrong, wrong, right], { penalty: 25 }).best, 50);
  assert.equal(after([wrong, right], { penalty: 100 }).best, 0);
  assert.equal(after([half, wrong]).best, 50);
  // The half one was the first; the right one came after a mistake that costs more than it gives.
  assert.equal(after([half, right], { penalty: 60 }).best, 50);
  assert.equal(after([half, right], { penalty: 10 }).best, 90);
  assert.equal(after(Array(9).fill(wrong).concat(right), { penalty: 20 }).best, 0);
  // Three parts of 33.33333 are right, and an option can be worth less than nothing.
  assert.equal(score.check(score.create('v'), { state: 'correct', grade: 99.99999 }, 0, true).best, 100);
  assert.equal(score.check(score.create('v'), { state: 'incorrect', grade: -50 }, 0, false).best, 0);
});

test('depois de encerrada, a questão é treino: a nota não muda mais', () => {
  const over = after([wrong, half], { closes: true });
  assert.deepEqual([over.best, over.errors, over.closed], [50, 2, true]);
  assert.equal(score.check(over, right, 0, true), over);
  const seen = score.close(after([wrong]));
  assert.deepEqual([seen.best, seen.closed, score.check(seen, right, 0, true)], [0, true, seen]);
  assert.equal(score.close(over), over);
  assert.deepEqual(score.close(score.create('v')), { hash: 'v', best: 0, errors: 0, tried: true, closed: true });
});

test('total ponderado, com prática, dissertativa e questões sem resposta', () => {
  const result = score.total([item('a', after([right]), 3), item('b', after([half])), item('c', score.create('v')), item('treino', after([wrong]), 0), item('texto', null, null, 'essay')]);
  assert.deepEqual([result.format, result.version, result.score, result.complete, result.answered, result.counted], ['eevl-lecture-result', 1, 70, false, 2, 3]);
  assert.deepEqual(result.questions.map(({ id, state, grade }) => [id, state, grade]), [['a', 'closed', 100], ['b', 'open', 50], ['c', 'unanswered', null], ['treino', 'open', 0], ['texto', 'unchecked', null]]);
  assert.deepEqual(result.questions[4], { id: 'texto', type: 'essay', weight: null, state: 'unchecked', grade: null, errors: 0 });
  // The ones for practice do not hold the end of the lesson.
  assert.equal(score.total([item('a', after([right])), item('treino', score.create('v'), 0)]).complete, true);
  // Nothing to grade is not a zero.
  for (const none of [[], [item('treino', after([right]), 0)], [item('texto', null, null, 'essay')]]) assert.deepEqual([score.total(none).score, score.total(none).complete], [null, false]);
  assert.equal(score.total(['a', 'b', 'c'].map((id, at) => item(id, at ? score.create('v') : after([right])))).score, 33.33);
});

test('o que ficou guardado vale só para a mesma questão, e só quando está inteiro', () => {
  const kept = JSON.parse(JSON.stringify(after([wrong, half])));
  assert.deepEqual(score.read(kept, 'v'), kept);
  assert.deepEqual(score.read(kept, 'outra'), score.create('outra'));
  for (const bad of [null, 'x', [], { ...kept, best: 900 }, { ...kept, best: '50' }, { ...kept, errors: -1 }, { ...kept, errors: 1.5 }]) assert.deepEqual(score.read(bad, 'v'), score.create('v'));
});

const p = text => ({ tag: 'p', attrs: {}, children: [text] });
const question = (attrs, type = 'truefalse') => ({ tag: 'div', attrs: { 'data-role': 'question', 'data-question': type, ...(type === 'truefalse' ? { 'data-answer': 'true' } : {}), ...attrs },
  children: [{ tag: 'div', attrs: { 'data-part': 'statement' }, children: [p('Enunciado.')] }, ...(type === 'essay' ? [{ tag: 'div', attrs: { 'data-part': 'solution' }, children: [p('Resposta.')] }] : [])] });
const valid = content => validateLecture({ version: LECTURE_VERSION, lang: 'pt-BR', title: 'T', slides: [{ id: 's', title: 'S', objects: [{ id: 'q', content }] }] });

test('peso e desconto no arquivo', () => {
  for (const attrs of [{}, { 'data-weight': '0' }, { 'data-weight': '100', 'data-penalty': '33' }, { 'data-penalty': '0' }]) valid(question(attrs));
  for (const [name, value] of [['data-weight', '-1'], ['data-weight', '1.5'], ['data-weight', '101'], ['data-weight', ''], ['data-penalty', '101'], ['data-penalty', '10%']]) {
    assert.throws(() => valid(question({ [name]: value })), error => error.path.endsWith(`.${name}`), `${name}=${value}`);
  }
  // Nobody checks an essay yet: a weight would be a grade that never comes.
  assert.throws(() => valid(question({ 'data-weight': '2' }, 'essay')));
  const read = (attrs, type) => (({ weight, penalty }) => [weight, penalty])(lectureAnswers.read(question(attrs, type)));
  assert.deepEqual([read({}), read({ 'data-weight': '0', 'data-penalty': '25' }), read({}, 'essay')], [[1, 0], [0, 25], [null, 0]]);
});

test('peso e desconto no formulário', () => {
  const form = { ...emptyLectureForm('truefalse'), statement: 'Enunciado.', answer: 'true' };
  const attrs = changes => { const { content, field, code } = lectureQuestionOf({ ...form, ...changes }); return content ? [content.attrs['data-weight'], content.attrs['data-penalty']] : [field, code]; };
  assert.deepEqual([attrs({}), attrs({ points: '', penalty: ' ' }), attrs({ points: '0', penalty: '25' })], [[undefined, undefined], [undefined, undefined], ['0', '25']]);
  assert.deepEqual([attrs({ points: '1,5' }), attrs({ points: '-1' }), attrs({ penalty: '101' }), attrs({ penalty: 'x' })], [['points', 'points'], ['points', 'points'], ['penalty', 'penalty'], ['penalty', 'penalty']]);
  const { points, penalty } = lectureFormOf(question({ 'data-weight': '3', 'data-penalty': '10' }));
  assert.deepEqual([points, penalty], ['3', '10']);
});
