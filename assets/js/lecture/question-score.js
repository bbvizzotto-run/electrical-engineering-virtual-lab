// The grade of a lesson. No DOM here, and no transport: who checks an answer is question-answers.js, and who sends a grade somewhere listens to
// `eevl-lecture-result`. See docs/EEVL-LECTURE-SCORE.md.

/** The event of `main` with the result of the lesson as `detail`: when the lesson opens, and at each change. */
export const LECTURE_RESULT_EVENT = 'eevl-lecture-result';

/**
 * Its source is embedded in the saved lesson: it must not use anything outside its own body.
 *
 * Each question has a record, that starting it again does not erase: { hash, best, errors, tried, closed }. A check gives the grade of the answer
 * less the discount of each mistake before it, and the best one stays. The question closes when it is right, when the attempts are over or when the
 * solution was seen. After that it can be answered again, for practice, and the record does not change. The attempts are the ones of the grade: the
 * screen gives them all again to who starts again, and the grade does not.
 */
export function createLectureScore() {
  const round = value => Math.round(value * 100) / 100;
  const create = hash => ({ hash, best: 0, errors: 0, tried: false, closed: false });
  /** What was kept, when it is of this version of the question. */
  function read(saved, hash) {
    const valid = saved && typeof saved === 'object' && saved.hash === hash && Number.isFinite(saved.best) && saved.best >= 0 && saved.best <= 100
      && Number.isInteger(saved.errors) && saved.errors >= 0;
    return valid ? { hash, best: saved.best, errors: saved.errors, tried: saved.tried === true, closed: saved.closed === true } : create(hash);
  }
  /** After a check. `result`: { state, grade } of the answer. `closes`: nothing more counts after this one, whatever it is. */
  function check(record, { state, grade }, { penalty = 0, attempts = Infinity, closes = false } = {}) {
    if (record.closed) return record;
    const right = state === 'correct';
    const worth = Math.max(0, (right ? 100 : grade) - penalty * record.errors);
    // What is right closes: until then, each check was a mistake.
    const errors = record.errors + (right ? 0 : 1);
    return { ...record, best: round(Math.max(record.best, worth)), errors, tried: true, closed: right || closes || errors >= attempts };
  }
  /** The solution was asked for. */
  const close = record => (record.closed ? record : { ...record, tried: true, closed: true });
  /**
   * The result of the lesson. `questions`: [{ id, type, weight, record }], in the order of the lesson; `weight` is null for the ones that nobody
   * checks here. `score` goes from 0 to 100, with zero for what was not answered yet, and is null when no question has a weight.
   */
  function total(questions) {
    const each = questions.map(({ id, type, weight, record }) => ({ id, type, weight, ...(weight === null ? { state: 'unchecked', grade: null, errors: 0 }
      : { state: record.closed ? 'closed' : record.tried ? 'open' : 'unanswered', grade: record.tried ? record.best : null, errors: record.errors }) }));
    const counted = each.filter(({ weight }) => weight > 0);
    const sum = counted.reduce((all, { weight }) => all + weight, 0);
    return {
      format: 'eevl-lecture-result', version: 1,
      score: sum ? round(counted.reduce((all, { weight, grade }) => all + weight * (grade ?? 0), 0) / sum) : null,
      complete: sum > 0 && counted.every(({ state }) => state === 'closed'),
      answered: counted.filter(({ state }) => state !== 'unanswered').length, counted: counted.length, questions: each,
    };
  }
  return { create, read, check, close, total };
}
