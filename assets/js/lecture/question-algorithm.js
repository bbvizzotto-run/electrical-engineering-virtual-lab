// The check of an exercise where the student writes a function: it runs beside the one of the teacher, for the same cases. No DOM here.
// See "Exercício com algoritmo" in docs/EEVL-LECTURE-QUESTIONS.md.

/**
 * Everything is inside one function because its source is embedded in the saved lesson: it must not use anything outside its own body.
 * `rules` is createLectureAnswers(). A question comes as { parameters, script, outputs, count }: `parameters` are the ranges of rules.range with their
 * names, and `outputs` has { name, absolute, relative } for each output that is compared.
 */
export function createLectureAlgorithm(rules) {
  /**
   * The inputs of each case, `count` or fewer. First the limits: every parameter at its minimum, all of them at the maximum, and each one that can be
   * zero at zero, with the others at the minimum. Then drawn ones, always the same for a seed. When there are not so many sets of values, all of them.
   */
  function cases({ parameters, count }, seed) {
    const found = new Map();
    const add = places => { if (found.size < count) found.set(places.join(), places); };
    const least = parameters.map(() => 0);
    add(least);
    add(parameters.map(range => range.count - 1));
    parameters.forEach(({ zero }, index) => { if (zero !== null) add(least.map((place, other) => (other === index ? zero : place))); });
    if (parameters.reduce((product, range) => product * range.count, 1) <= count) {
      // Each one is the next, as in a counter.
      for (let places = least; places;) {
        add(places);
        const at = places.findLastIndex((place, index) => place < parameters[index].count - 1);
        places = at === -1 ? null : places.map((place, index) => (index < at ? place : index === at ? place + 1 : 0));
      }
    } else {
      const next = rules.random(seed);
      for (let turn = 0; turn < count * 20 && found.size < count; turn += 1) add(parameters.map(range => Math.floor(next() * range.count)));
    }
    return [...found.values()].map(places => places.map((place, index) => parameters[index].at(place)));
  }

  /** `floor` is for the rounding of the computer: an element that should be zero comes out as 1e-17 beside others of 1. Only a zero has it: the others have a size of their own. */
  function acceptsElement([re, im], [wantedRe, wantedIm], tolerance, floor) {
    const parts = [[re, wantedRe], [im, wantedIm]];
    // NaN is only NaN, and infinite is only the infinite of the same sign.
    if (parts.flat().some(value => !Number.isFinite(value))) {
      return parts.every(([given, wanted]) => (Number.isFinite(given) && Number.isFinite(wanted) ? acceptsElement([given, 0], [wanted, 0], tolerance, floor) : Object.is(given, wanted)));
    }
    const limits = { absolute: wantedRe || wantedIm ? tolerance.absolute : Math.max(tolerance.absolute, floor), relative: tolerance.relative };
    if (!im && !wantedIm) return rules.acceptsNumber(re, { value: wantedRe, ...limits });
    // Near the largest number the sum of two squares would be infinite. A power of two only changes the exponent.
    const scale = Math.max(...parts.flat().map(Math.abs), limits.absolute) > 1e300 ? 2 ** -16 : 1;
    const wanted = Math.hypot(wantedRe * scale, wantedIm * scale);
    const distance = Math.hypot(re * scale - wantedRe * scale, im * scale - wantedIm * scale);
    return distance <= Math.max(limits.absolute * scale, limits.relative * wanted) + 4 * Number.EPSILON * wanted;
  }

  /**
   * The first output that is not the one of the teacher, or null: { output, reason }, with the place of the output. `reason` is 'type' for what is not a
   * number, 'size' for another number of rows or columns, and 'value', that has in `element` the place of the first one, by columns.
   * An output is { rows, cols, re, im }, as shaped ones of bindFunction, or null when it is not of numbers.
   */
  function compare(outputs, given, wanted) {
    for (let output = 0; output < outputs.length; output += 1) {
      const [own, right] = [given[output], wanted[output]];
      if (!own) return { output, reason: 'type' };
      if (own.rows !== right.rows || own.cols !== right.cols) return { output, reason: 'size' };
      let largest = 0;
      for (const values of [right.re, right.im ?? []]) for (const value of values) if (Number.isFinite(value)) largest = Math.max(largest, Math.abs(value));
      const at = ({ re, im }, element) => [re[element], im?.[element] ?? 0];
      for (let element = 0; element < right.re.length; element += 1) {
        if (!acceptsElement(at(own, element), at(right, element), outputs[output], 64 * Number.EPSILON * largest)) return { output, reason: 'value', element };
      }
    }
    return null;
  }

  /**
   * Checks the function that the student wrote, `source`. `scripts` is createLectureScripts(…).
   *   { state: 'correct', cases }                                   the number of cases;
   *   { state: 'incorrect', at, inputs, reason, … }                 the first case that fails: as in `compare`, with { given, wanted }, or 'time' and 'run',
   *                                                                 with { code, message, line }, when the function did not end or stopped;
   *   { state: 'unreadable', problem, message, line }               'syntax', or 'inputs' and 'outputs' with { found, wanted }: it takes no attempt.
   * What is not of the student is an Error, with kind 'reference' for the script of the teacher, 'unavailable' or 'stopped'.
   */
  async function check(question, source, scripts, { seed = 0, lang, signal } = {}) {
    const { parameters, outputs } = question;
    const names = outputs.length;
    let own;
    try { own = await scripts.compile(source, { lang, signal }); } catch (error) {
      if (error.kind === 'syntax') return { state: 'unreadable', problem: 'syntax', message: error.errors[0].message, line: error.errors[0].line };
      if (error.kind === 'time') return { state: 'unreadable', problem: 'syntax', message: '', line: null };
      throw error;
    }
    if (own.inputs !== parameters.length) return { state: 'unreadable', problem: 'inputs', found: own.inputs, wanted: parameters.length };
    if (own.outputs < names) return { state: 'unreadable', problem: 'outputs', found: own.outputs, wanted: names };
    const inputs = cases(question, seed);
    let wanted;
    try {
      const reference = await scripts.compile(question.script, { lang, signal });
      if (reference.inputs !== parameters.length || reference.outputs < names) throw new Error('The function does not have the inputs and outputs of the question.');
      wanted = await scripts.run({ ...reference, outputs: names }, inputs, { lang, signal, shaped: true });
      if (wanted.some(values => values.some(value => !value))) throw new Error('The script gave something that is not a number.');
    } catch (error) {
      // What is wrong with the script of the teacher is not told to the student.
      throw ['unavailable', 'stopped'].includes(error.kind) ? error : Object.assign(new Error('reference'), { kind: 'reference' });
    }
    let given;
    let stopped = null;
    try { given = await scripts.run({ ...own, outputs: names }, inputs, { lang, signal, shaped: true }); } catch (error) {
      if (!['run', 'time'].includes(error.kind)) throw error;
      stopped = error;
      given = error.results ?? [];
    }
    for (let at = 0; at < given.length; at += 1) {
      const found = compare(outputs, given[at], wanted[at]);
      if (found) return { state: 'incorrect', at, inputs: inputs[at], ...found, given: given[at][found.output], wanted: wanted[at][found.output] };
    }
    if (stopped) return { state: 'incorrect', at: given.length, inputs: inputs[given.length], reason: stopped.kind, code: stopped.code ?? null, message: stopped.kind === 'run' ? stopped.message : '', line: stopped.line ?? null };
    return { state: 'correct', cases: inputs.length };
  }

  return { cases, compare, check };
}
