// The calculated questions of a lesson, ready for moodle-xml.js: the formula of each script, tested with the values that go in the file. No DOM here.
import { lectureMoodleFormula } from './moodle-formula.js';
import { isLectureScripted, isLectureSealed } from './question.js';
import { lectureAnswers } from './question-answers.js';
import { lectureVariants } from './question-test.js';

/** What the window of values of Moodle takes (qtype_calculated::MAX_DATASET_ITEMS). */
const MOST = 100;
/** How far the formula can be from the script: nothing that a grade or an option could show, `step`, and never less than the noise of the last digits. */
const close = (a, b, step) => Math.abs(a - b) <= Math.abs(b) * 1e-14 + Math.min(Math.abs(b) * 1e-9, step / 1000);
const flat = outputs => outputs.flatMap(value => (typeof value === 'object' && value !== null && value.re === undefined ? [...value] : [value]));
/**
 * If two options could have the same digits there. Near the half between two numbers, the last digit depends on who does the calculation and how it is rounded:
 * PHP writes 2.405 as 2.41, and JavaScript as 2.40. So each option counts with all the texts that it could have.
 */
function alike(values, digits) {
  const margin = 1e-12 + 2 * Math.min(1e-9, 10 ** -digits / 1000);
  const texts = values.map(value => new Set([value * (1 - margin), value, value * (1 + margin)].map(near => near.toExponential(digits - 1))));
  return new Set(texts.flatMap(own => [...own])).size < texts.reduce((total, { size }) => total + size, 0);
}

/** All the sets of values when Moodle can have them all, or null. */
function everySet(parameters) {
  if (parameters.reduce((total, { count }) => total * count, 1) > MOST) return null;
  return parameters.reduce((sets, { count, at }) => sets.flatMap(set => Array.from({ length: count }, (_, place) => [...set, at(place)])), [[]]);
}

async function read(content, scripts, options) {
  if (isLectureSealed(content)) return { problem: 'calculated-sealed' };
  const data = lectureAnswers.read(content), choice = data.type === 'calculated-choice';
  if (!choice && data.gaps.length > 1) return { problem: 'calculated-fields' };
  const { outputs, line } = lectureMoodleFormula(data.script, data.parameters.map(({ name }) => name));
  // Of an answer, what is there after the first one is not used.
  const wanted = outputs?.slice(0, choice ? 2 : 1);
  if (!wanted || wanted.length < (choice ? 2 : 1) || Array.isArray(wanted[0])) return { problem: line ? 'calculated-line' : 'calculated-formula', values: line ? { line } : {} };
  const formulas = wanted.flat(), all = everySet(data.parameters);
  let sets = all ?? lectureVariants(data, 2 * MOST), results;
  try {
    const compiled = await scripts.compile(data.script, options);
    results = await scripts.run({ ...compiled, outputs: wanted.length }, sets, options);
  } catch (error) {
    if (error.kind === 'stopped' || !error.kind) throw error;
    return { problem: 'calculated-run' };
  }
  const states = results.map(values => lectureAnswers.solve(data, values));
  if (states.includes('invalid')) return { problem: 'calculated-run' };
  // The translation is not trusted: the script says what is right, for each set of the file.
  const step = value => (choice ? Math.abs(value) * 10 ** -data.digits : Math.max(data.gaps[0].absolute, data.gaps[0].relative * Math.abs(value)));
  if (results.some((values, index) => { const right = flat(values); return right.length !== formulas.length || !formulas.every(({ of }, place) => close(of(sets[index]), right[place], step(right[place]))); })) return { problem: 'calculated-differs' };
  // Two equal options would be a question that has no answer. In the lesson, another set is taken.
  const drawn = sets.map((values, index) => ({ values, results: flat(results[index]) })).filter((_, index) => states[index] === 'ready');
  const ready = choice ? drawn.filter(({ results: own }) => !alike(own, data.digits)) : drawn;
  return ready.length ? { formulas: formulas.map(({ text }) => text), sets: ready.slice(0, MOST), every: !!all && ready.length === drawn.length } : { problem: 'calculated-same' };
}

/**
 * For each calculated question, by its id: { formulas, sets, every }, or { problem, values }, a reason of moodle-xml.js. `every`: the sets are all the ones that the lesson has.
 * `scripts` is createLectureScripts(…), that runs the script as the student does.
 */
export async function readLectureCalculated({ slides }, scripts, options = {}) {
  const found = new Map();
  for (const { id, content } of slides.flatMap(({ objects }) => objects)) {
    if (isLectureScripted(content) && content.attrs['data-question'] !== 'algorithm') found.set(id, await read(content, scripts, options));
  }
  return found;
}
