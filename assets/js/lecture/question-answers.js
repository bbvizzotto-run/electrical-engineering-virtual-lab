// Checks the answers of a student to the questions of a lesson. No DOM here. See docs/EEVL-LECTURE-QUESTIONS.md.

/**
 * Everything is inside one function because its source is embedded in the saved lesson: it must not use anything outside its own body.
 * A question comes as { tag, attrs, children }, already valid.
 */
export function createLectureAnswers() {
  const part = (node, name) => node.children.find(child => child.attrs?.['data-part'] === name);
  const within = (value, low, high) => Math.min(high, Math.max(low, value));

  /** Reads a number as a student writes it: { value }, or { problem } with 'empty', 'separators', 'format' or 'range'. */
  function readNumber(text) {
    const source = String(text ?? '').trim().replace(/[−–]/g, '-');
    if (!source) return { problem: 'empty' };
    if (/^[+-]?\d*[.,]\d*[.,][\d.,]*/.test(source)) return { problem: 'separators' };
    const [, digits, power] = /^([+-]?(?:\d+[.,]?\d*|[.,]\d+))(?:(?:e|\s*[x×·*]\s*10\s*\^\s*)([+-]?\d+))?$/i.exec(source) ?? [];
    if (digits === undefined) return { problem: 'format' };
    const value = Number(`${digits.replace(',', '.')}e${power ?? 0}`);
    // A power that is out of reach would become zero or infinity, and be compared as if the student had written it.
    if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(digits))) return { problem: 'range' };
    return { value: value || 0 };
  }

  /** The small addition is for the rounding of the computer: without it, 1.01 would be out of 1 ± 0.01. */
  function acceptsNumber(value, { value: wanted, absolute = 0, relative = 0 }) {
    // Near the largest number both sides would become infinite, and equal. A power of two only changes the exponent.
    const scale = Math.max(Math.abs(value), Math.abs(wanted), absolute) > 1e300 ? 2 ** -16 : 1;
    const [given, right] = [value * scale, wanted * scale];
    const tolerance = Math.max(absolute * scale, relative * Math.abs(right));
    return Math.abs(given - right) <= tolerance + 4 * Number.EPSILON * Math.max(Math.abs(given), Math.abs(right), tolerance);
  }

  const plain = (text, matchCase) => {
    const clean = String(text ?? '').normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim().replace(/\s+/g, ' ');
    return matchCase ? clean : clean.toLowerCase();
  };
  /** `*` is any text, and `\*` an asterisk. The pieces are looked for in order, without a regular expression that could take forever. */
  function acceptsText(text, wanted, matchCase = false) {
    const pieces = [''];
    for (const [sign] of plain(wanted, matchCase).matchAll(/\\\*|[^]/g)) {
      if (sign === '*') pieces.push('');
      else pieces[pieces.length - 1] += sign === '\\*' ? '*' : sign;
    }
    const source = plain(text, matchCase);
    if (pieces.length === 1) return source === pieces[0];
    const last = pieces.pop();
    const first = pieces.shift();
    if (source.length < first.length + last.length || !source.startsWith(first) || !source.endsWith(last)) return false;
    const end = source.length - last.length;
    let at = first.length;
    for (const piece of pieces) {
      const found = source.indexOf(piece, at);
      if (found === -1 || found + piece.length > end) return false;
      at = found + piece.length;
    }
    return true;
  }

  const feedbackOf = item => part(item, 'feedback')?.children ?? null;
  const contentOf = item => item.children.filter(child => child.attrs?.['data-part'] !== 'feedback');
  const gradeOf = (item, missing) => Number(item.attrs['data-grade'] ?? missing);

  /** The answers of a question or of a gap, as plain data. */
  function readAnswers(owner, type) {
    const { attrs } = owner;
    if (type === 'choice') {
      return { multiple: attrs['data-multiple'] === 'true', shuffle: attrs['data-shuffle'] === 'true',
        options: part(owner, 'options').children.map(item => ({ content: contentOf(item), grade: gradeOf(item, 0), feedback: feedbackOf(item) })) };
    }
    if (type === 'numeric') {
      return { units: attrs['data-units'] === undefined ? [] : attrs['data-units'].split(' ').map(unit => { const [name, factor = 1] = unit.split('='); return { name, factor: Number(factor) }; }),
        answers: part(owner, 'answers').children.map(item => ({ value: Number(item.attrs['data-value']), absolute: Number(item.attrs['data-tolerance'] ?? 0),
          relative: Number(item.attrs['data-relative-tolerance'] ?? 0), grade: gradeOf(item, 100), feedback: feedbackOf(item) })) };
    }
    if (type === 'short') {
      return { matchCase: attrs['data-case'] === 'true',
        answers: part(owner, 'answers').children.map(item => ({ value: item.attrs['data-value'], grade: gradeOf(item, 100), feedback: feedbackOf(item) })) };
    }
    if (type === 'matching') {
      const { children } = part(owner, 'pairs');
      const items = children.filter(({ tag }) => tag === 'dd').map(item => item.children);
      const prompts = children.filter(({ tag }) => tag === 'dt').map((item, index) => ({ content: item.children, item: index }));
      return { shuffle: attrs['data-shuffle'] === 'true', items, pairs: prompts.filter(({ content }) => content.length) };
    }
    return {};
  }

  /** A question as plain data. The texts stay as nodes: { tag, attrs, children }. */
  function read(question) {
    const { attrs, children } = question;
    const type = attrs['data-question'];
    const named = name => children.filter(child => child.attrs['data-part'] === name);
    return {
      type, statement: part(question, 'statement').children, attempts: Number(attrs['data-attempts'] ?? Infinity), reveal: attrs['data-reveal'] ?? 'done',
      hints: named('hint').map(hint => hint.children), feedback: Object.fromEntries(named('feedback').map(node => [node.attrs['data-when'], node.children])),
      solution: part(question, 'solution')?.children ?? null, ...readAnswers(question, type),
      ...(type === 'truefalse' ? { answer: attrs['data-answer'] === 'true' } : {}),
      ...(type === 'essay' ? { lines: Number(attrs['data-lines'] ?? 5) } : {}),
      ...(type === 'cloze' ? { gaps: named('gap').map(gap => ({ name: gap.attrs['data-name'], type: gap.attrs['data-gap-type'], weight: Number(gap.attrs['data-weight'] ?? 1), ...readAnswers(gap, gap.attrs['data-gap-type']) })) } : {}),
    };
  }

  /** Three parts of 33.33333 are not 100. */
  const result = (grade, details = {}) => ({ state: grade >= 99.99 ? 'correct' : grade > .01 ? 'partial' : 'incorrect', grade: within(grade, 0, 100), ...details });
  const refused = problem => ({ state: problem === 'empty' ? 'empty' : 'unreadable', grade: 0, problem });

  /**
   * Checks an answer: { state, grade, … }. `state` is 'correct', 'partial', 'incorrect', 'open' for what only the student can compare, or
   * 'empty' and 'unreadable', which do not take an attempt. `chosen` has the places of the options or answers whose comments are shown.
   * The answer is: choice, a place or, with several, a list of them; truefalse, a boolean; numeric, { text, unit } with the place of the unit;
   * short and essay, a text; matching, the place in `items` for each pair, or null; cloze, an object with the answer of each gap by its name.
   */
  function check(question, answer) {
    const { type } = question;
    if (type === 'essay') return String(answer ?? '').trim() ? { state: 'open', grade: 0 } : refused('empty');
    if (type === 'truefalse') return typeof answer === 'boolean' ? result(answer === question.answer ? 100 : 0) : refused('empty');
    if (type === 'choice') {
      const { options, multiple } = question;
      const chosen = [...new Set([answer].flat())].filter(index => Number.isInteger(index) && options[index]);
      if (!chosen.length) return refused('empty');
      if (!multiple) return result(options[chosen[0]].grade, { chosen: chosen.slice(0, 1) });
      // Only the exact set is right. The sum alone would be 100 for who marks everything, when the wrong ones are worth zero.
      const exact = options.every(({ grade }, index) => (grade > 0) === chosen.includes(index));
      return result(exact ? 100 : within(chosen.reduce((sum, index) => sum + options[index].grade, 0), 0, 99), { chosen });
    }
    if (type === 'numeric' || type === 'short') {
      let accepts;
      let details = {};
      if (type === 'numeric') {
        const { value, problem } = readNumber(answer?.text);
        if (problem) return refused(problem);
        const number = value / (question.units[answer.unit ?? 0]?.factor ?? 1);
        // As in readNumber: a number that the unit takes out of reach is not zero nor infinite.
        if (!Number.isFinite(number) || (number === 0 && value !== 0)) return refused('range');
        details = { value };
        accepts = item => acceptsNumber(number, item);
      } else {
        if (!plain(answer, true)) return refused('empty');
        accepts = ({ value }) => acceptsText(answer, value, question.matchCase);
      }
      const place = question.answers.findIndex(accepts);
      return result(place === -1 ? 0 : question.answers[place].grade, { ...details, chosen: place === -1 ? [] : [place] });
    }
    if (type === 'matching') {
      const { pairs, items } = question;
      const places = pairs.map((_, index) => answer?.[index]);
      if (places.every(place => !items[place])) return refused('empty');
      // Two equal items are the same choice.
      const same = (one, other) => JSON.stringify(items[one]) === JSON.stringify(items[other]);
      const right = pairs.map(({ item }, index) => !!items[places[index]] && same(places[index], item));
      return result(100 * right.filter(Boolean).length / pairs.length, { right });
    }
    // A gap can have the name of something that every object has, as constructor.
    const given = name => answer && typeof answer === 'object' && Object.hasOwn(answer, name) ? answer[name] : undefined;
    const gaps = Object.fromEntries(question.gaps.map(gap => [gap.name, check(gap, given(gap.name))]));
    const states = Object.values(gaps);
    if (states.every(({ state }) => state === 'empty')) return refused('empty');
    if (states.some(({ state }) => state === 'unreadable')) return { state: 'unreadable', grade: 0, gaps };
    // The grades are added before the division, so that all of them right is exactly 100.
    const total = question.gaps.reduce((sum, { weight }) => sum + weight, 0);
    return result(question.gaps.reduce((sum, { name, weight }) => sum + weight * gaps[name].grade, 0) / total, { gaps });
  }

  return { read, check, readNumber, acceptsNumber, acceptsText };
}

export const lectureAnswers = createLectureAnswers();
/** Source of the functions above for the presentation engine. */
export const lectureAnswersSource = () => `(${createLectureAnswers})()`;
