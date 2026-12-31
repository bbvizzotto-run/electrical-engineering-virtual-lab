// Runs the script of a question for many students, before the lesson goes to them. No DOM here: the scripts run in the Workers of script-run.js.
import { createLectureAlgorithm } from './question-algorithm.js';
import { lectureAnswers } from './question-answers.js';

/** Sets of values that are different, as the students will have them: the first ones of the seeds, or all when there are fewer. */
export function lectureVariants(data, count) {
  const found = new Map();
  for (let seed = 0; seed < count * 10 && found.size < count; seed += 1) {
    const values = lectureAnswers.variant(data, seed);
    if (!found.has(values.join())) found.set(values.join(), values);
  }
  return [...found.values()];
}

/**
 * What is wrong with the script of a question, or null: { code, detail, line }.
 *   'script-syntax'    the translator refuses it;
 *   'script-inputs'    the function does not have one input for each parameter: `detail` is how many it has;
 *   'script-outputs'   it gives less than the question asks for;
 *   'script-run' and 'script-time'   it stops, or does not end, with the values of `detail`;
 *   'script-value'     what it gives cannot be an answer, as NaN or a list, with those values;
 *   'script-type'      in an exercise with an algorithm, an output is not of numbers, with those values;
 *   'script-repeated'  more than half of the sets give two equal options;
 *   'script-engine'    it cannot run here;
 *   'script-sealed'    it has a password, and is refused or stops: what is wrong would show a part of it.
 * A `signal` that stops it is an error with kind 'stopped'.
 */
export async function testLectureScript(content, scripts, { lang = 'pt-BR', count = 200, signal } = {}) {
  const data = lectureAnswers.read(content);
  const sealed = typeof data.script === 'object';
  const algorithmic = data.type === 'algorithm';
  const outputs = (algorithmic ? data.outputs : data.gaps)?.length ?? 2;
  const number = value => (lang === 'en' ? String(value) : String(value).replace('.', ','));
  const shown = values => data.parameters.map(({ name }, index) => `${name} = ${number(values[index])}`).join(lang === 'en' ? ', ' : '; ');
  let cases = [];
  try {
    const compiled = await scripts.compile(data.script, { lang, signal });
    if (compiled.inputs !== data.parameters.length) return { code: 'script-inputs', detail: String(compiled.inputs), line: null };
    if (compiled.outputs < outputs) return { code: 'script-outputs', detail: String(compiled.outputs), line: null };
    // In an exercise, the cases that the student will have too: the limits are among them.
    cases = algorithmic ? createLectureAlgorithm(lectureAnswers).cases({ ...data, count }, 0) : lectureVariants(data, count);
    const results = await scripts.run({ ...compiled, outputs }, cases, { lang, signal, ...(algorithmic ? { shaped: true } : {}) });
    const states = results.map(values => (!algorithmic ? lectureAnswers.solve(data, values) : values.every(Boolean) ? 'ready' : 'invalid'));
    const invalid = states.indexOf('invalid');
    if (invalid >= 0) return { code: algorithmic ? 'script-type' : 'script-value', detail: shown(cases[invalid]), line: null };
    if (states.filter(state => state === 'repeated').length > cases.length / 2) return { code: 'script-repeated', detail: '', line: null };
    return null;
  } catch (error) {
    if (sealed && ['syntax', 'run'].includes(error.kind)) return { code: 'script-sealed', detail: '', line: null };
    if (error.kind === 'syntax') return { code: 'script-syntax', detail: error.errors[0].message, line: error.errors[0].line };
    if (error.kind === 'time') return { code: 'script-time', detail: cases[error.at] ? shown(cases[error.at]) : '', line: null };
    if (error.kind === 'run') return { code: 'script-run', detail: [error.message, cases[error.at] && shown(cases[error.at])].filter(Boolean).join(' '), line: error.line };
    if (error.kind === 'unavailable') return { code: 'script-engine', detail: '', line: null };
    throw error;
  }
}
