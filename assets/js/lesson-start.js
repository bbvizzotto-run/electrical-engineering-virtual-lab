// A simulation in a slide of EEVL Lecture, in its lean view: ?lesson=1&lang=pt-BR&theme=light (setup=1 inside the editor).
// The lesson keeps where the simulation starts: the model and the figures already simulated, so that the slide opens with the graph
// on the screen. The application and the lesson talk by messages, because the start is too large for the address:
//   application -> lesson  {type: 'eevl-lesson-ready'}          it can take a start
//   lesson -> application  {type: 'eevl-lesson-start', state}   where to start (and where Back to the start goes)
//   application -> lesson  {type: 'eevl-lesson-save', state}    the teacher saves what is on the screen as the start of the slide
// What is changed in the slide during the class stays in the application: only the teacher's save reaches the lesson.
// Used by EEVL FastSim and EEVL Scripts. See docs/LESSON-START.md.

import {decimate} from './script/runtime/figures.js';

export const LESSON_START = Object.freeze({version: 1, maxPoints: 4000, digits: 6});
export const LESSON_MESSAGES = Object.freeze({ready: 'eevl-lesson-ready', start: 'eevl-lesson-start', save: 'eevl-lesson-save'});

/** Request of the address: null for the ordinary page. */
export function readLessonStart(search = '') {
  const query = new URLSearchParams(search);
  if (query.get('lesson') !== '1') return null;
  const theme = query.get('theme');
  return {lang: query.get('lang') ?? '', theme: ['light', 'dark'].includes(theme) ? theme : '', setup: query.get('setup') === '1'};
}

const isNumbers = (value) => ArrayBuffer.isView(value) || (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'number' || v === null));
// Fewer digits than a double: the curves of a slide need no more, and the lesson is smaller.
const round = (v, digits) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toPrecision(digits)) : v === null || Number.isNaN(v) ? null : v);

/**
 * A copy of the figures (the state of assets/js/ui/figures/figures.js) that goes in a lesson as JSON: each curve with at most `maxPoints`
 * points (decimate keeps the envelope) and `digits` significant digits; typed arrays become arrays. The figures themselves are not changed.
 */
export function lessonFigures(state, {maxPoints = LESSON_START.maxPoints, digits = LESSON_START.digits} = {}) {
  if (!state || !Array.isArray(state.figures)) return null;
  const copy = (value) => {
    if (isNumbers(value)) return Array.from(value, (v) => round(v, digits));
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
    return value;
  };
  const trace = (t) => {
    if (!t || !isNumbers(t.x) || !isNumbers(t.y) || t.x.length !== t.y.length) return copy(t);
    // decimate keeps the first and the last point besides the two of each bucket.
    const reduced = t.y.length > maxPoints ? decimate(t.x, t.y, maxPoints - 2) : t;
    return copy({...t, x: reduced.x, y: reduced.y});
  };
  const figure = (f) => ({...copy({...f, spec: undefined}), spec: f.spec && {...copy({...f.spec, axes: undefined}), axes: (f.spec.axes ?? []).map((ax) => ({...copy({...ax, traces: undefined}), traces: (ax.traces ?? []).map(trace)}))}});
  return {active: state.active, figures: state.figures.map(figure)};
}

/** A start that came from a lesson: an object with its version, or null. The application checks the rest when it opens it. */
export function validLessonStart(state) {
  return !!state && typeof state === 'object' && !Array.isArray(state) && state.version === LESSON_START.version ? state : null;
}

/**
 * Talks to the lesson around the frame. `apply(state)` opens a start; `capture()` gives what is on the screen as a start. Messages are
 * taken only from the window that holds this frame. -> {start (last start received), ready(), restore(), save()}
 */
export function connectLesson({host = globalThis, apply, capture}) {
  const lesson = host.parent && host.parent !== host ? host.parent : null;
  let start = null;
  host.addEventListener('message', (event) => {
    if (!lesson || event.source !== lesson || event.data?.type !== LESSON_MESSAGES.start) return;
    const state = validLessonStart(event.data.state);
    if (!state) return;
    start = state;
    apply(state);
  });
  // The lesson may be a file of the computer or a page of Moodle: its origin is not known here, and what goes to it is the teacher's model.
  const send = (message) => lesson?.postMessage(message, '*');
  return {
    get start() { return start; },
    ready() { send({type: LESSON_MESSAGES.ready}); },
    /** Back to the start of the slide: the one that the lesson gave. False when it gave none. */
    restore() { if (!start) return false; apply(start); return true; },
    save() {
      const state = capture();
      if (!state) return null;
      const message = {type: LESSON_MESSAGES.save, state: {...state, version: LESSON_START.version}};
      // From now on, Back to the start goes to what was saved.
      start = message.state;
      send(message);
      return message.state;
    },
  };
}
