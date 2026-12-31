// A simulation in a slide of EEVL Lecture: ?lesson=1&lang=pt-BR&theme=light (setup=1 inside the editor). In the slide each frame
// shows one part of the simulation (part=circuit|figure|workspace|params; figure=2 is the second figure; vars=a,b picks the rows of
// the workspace), and the frames of one simulation share a group (group=...), so that a run or an edit in one part reaches the others.
// The lesson keeps where the simulation starts: the model and the figures already simulated, so that the slide opens with the graph
// on the screen. The application and the lesson talk by messages, because the start is too large for the address:
//   application -> lesson  {type: 'eevl-lesson-ready', parts}   it can take a start; the parts that it offers
//   lesson -> application  {type: 'eevl-lesson-start', state, others}   where to start (and where Back to the start goes); `others`: how many parts of it are open
//   application -> lesson  {type: 'eevl-lesson-save', state}    the teacher saves what is on the screen as the start of the slide
// What is changed in the slide during the class stays in the application: only the teacher's save reaches the lesson.
// Used by EEVL FastSim and EEVL Scripts. See docs/LESSON-START.md.

import {answerPictures, isAround} from './lesson-picture-ask.js';
import {decimate} from './script/runtime/figures.js';

export const LESSON_START = Object.freeze({version: 1, maxPoints: 4000, digits: 6});
export const LESSON_MESSAGES = Object.freeze({ready: 'eevl-lesson-ready', start: 'eevl-lesson-start', save: 'eevl-lesson-save'});

/**
 * Request of the address: null for the ordinary page. `part` is '' in the editor of the lesson (the whole application) and the word of
 * the address otherwise ('' when it has none: the application picks its first part). `figure` counts from 1; `vars` is null for every
 * row of the workspace; `group` is '' when the frame is alone.
 */
export function readLessonStart(search = '') {
  const query = new URLSearchParams(search);
  if (query.get('lesson') !== '1') return null;
  const theme = query.get('theme'), setup = query.get('setup') === '1';
  const part = query.get('part') ?? '', figure = Number(query.get('figure') ?? 1), group = query.get('group') ?? '';
  const vars = query.has('vars') ? [...new Set(query.get('vars').split(',').map((name) => name.trim()).filter(Boolean))] : null;
  return {
    lang: query.get('lang') ?? '', theme: ['light', 'dark'].includes(theme) ? theme : '', setup,
    part: setup || !/^[a-z]{1,20}$/.test(part) ? '' : part,
    figure: Number.isInteger(figure) && figure >= 1 && figure <= 99 ? figure : 1,
    vars, group: /^[\w-]{1,80}$/.test(group) ? group : '',
  };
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

/** The power flow or short circuit of the regions (a Map region -> result, region-flow.js) as JSON for a lesson; null when there is none. */
export function lessonFlow(results) {
  if (!(results instanceof Map) || !results.size) return null;
  return JSON.parse(JSON.stringify([...results], (key, value) => (ArrayBuffer.isView(value) ? Array.from(value) : value)));
}
/** Back from lessonFlow: a Map for region-flow.js, or null. */
export function flowFromLesson(entries) {
  return Array.isArray(entries) && entries.length && entries.every((e) => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string') ? new Map(entries) : null;
}

/** How a start runs, as plain data: live plot, continuous simulation (its window, s) and real time. */
export const lessonRun = ({live = false, continuous = false, window = 1, realtime = false} = {}) => ({live: live === true, continuous: continuous === true, window: Number.isFinite(window) && window > 0 ? window : 1, realtime: realtime === true});
/**
 * How the parts of a slide run: as the teacher saved it (`state.run`); without that, live when the model has command widgets (`commands`), so that they answer, and
 * at once when it has none. The choices of the reader in the application of the site do not count: the same lesson runs the same way for everyone.
 */
export const lessonRunOf = (state, commands = false) => lessonRun(state?.run && typeof state.run === 'object' ? state.run : {live: commands});

/** A start that came from a lesson: an object with its version, or null. The application checks the rest when it opens it. */
export function validLessonStart(state) {
  return !!state && typeof state === 'object' && !Array.isArray(state) && state.version === LESSON_START.version ? state : null;
}

/**
 * Talks to the lesson around the frame. `apply(state, {others})` opens a start (`others`: how many other parts of the simulation are open in the lesson, when it says so); `capture()` gives what is on the screen as a start. Messages are
 * taken only from the window that holds this frame, or from a window around that one: the editor of a lesson presents it in a frame
 * of its own page and gives the start from its own window (a message comes from the page whose code sends it). A window around the
 * frame can already send it to another address, so its start gives it nothing new. -> {start (last start received), ready(), restore(), save()}
 */
export function connectLesson({host = globalThis, apply, capture}) {
  const lesson = host.parent && host.parent !== host ? host.parent : null;
  let start = null;
  if (lesson) answerPictures(host);
  host.addEventListener('message', (event) => {
    if (!lesson || !event.source || !isAround(event.source, host) || event.data?.type !== LESSON_MESSAGES.start) return;
    const state = validLessonStart(event.data.state);
    if (!state) return;
    start = state;
    apply(state, {others: Number.isInteger(event.data.others) && event.data.others >= 0 ? event.data.others : undefined});
  });
  // The lesson may be a file of the computer or a page of Moodle: its origin is not known here, and what goes to it is the teacher's model.
  const send = (message) => lesson?.postMessage(message, '*');
  return {
    get start() { return start; },
    /** `parts`: the parts of a slide that this application offers (the first opens when the address names none), for the editor of the lesson. */
    ready({parts = []} = {}) { send({type: LESSON_MESSAGES.ready, parts: parts.filter((part) => /^[a-z]{1,20}$/.test(part))}); },
    /** What is on the screen, as a start (for the other parts of the same simulation); null when it cannot be read. */
    capture: () => capture(),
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

/**
 * The frames of one simulation in a lesson talk among themselves (same site, so by a BroadcastChannel of the group): each part is a
 * frame of its own, and a run, an edit of the model or Back to the start in one of them reaches the others. Messages:
 *   {type: 'state', state}  a run ended: the start-like state (model, figures, workspace) to show
 *   {type: 'live', model, figures}  the figures of a live run in progress, a few times per second, and the model that runs
 *   {type: 'model', model}  the model changed (a parameter, a component): the graph on the screen is now older than the model
 *   {type: 'restore'}       Back to the start of the slide
 *   {type: 'ask', id}       a part that opens later (on another slide) asks for what the others show; one answers with
 *                           {type: 'state', state, to: id}, which only that part takes
 *   {type: 'same', to: id, from}  nothing to send: `from`, a part, shows the start, or a run is in progress. It counts for no order: a state still wins
 * Each message also carries `at`, the moment it was sent.
 * `onMessage(message)` gets the messages of the other frames, never this frame's own. -> {send(message), touch(), close()}; null without a group.
 */
export function joinLessonGroup(group, onMessage, {Channel = globalThis.BroadcastChannel, now = lessonClock} = {}) {
  if (!group || typeof Channel !== 'function') return null;
  const channel = new Channel(`eevl-lesson-${group}`);
  // Every message carries the moment it was sent (one clock for the frames of a browser): one that comes later than a newer one,
  // sent or heard here, is left out, so that a late result never covers an edit or a Back to the start that came after it.
  let latest = -Infinity;
  channel.onmessage = ({data}) => {
    if (data?.type === 'same') { onMessage(data); return; }
    if (!data || !['state', 'live', 'model', 'restore', 'ask'].includes(data.type) || !(data.at >= latest)) return;
    latest = data.at;
    onMessage(data);
  };
  return {
    send(message) { if (message.type !== 'same') latest = Math.max(now(), latest); channel.postMessage({...message, at: latest}); },
    /** Something changed here that is not sent yet (an edit while the person types): what was sent before this moment is left out. */
    touch() { latest = Math.max(now(), latest); },
    close() { channel.close(); },
  };
}
/**
 * The question of a part that opens after others (a message 'ask'), and what it waits for. While it does not know what the others show, the page is marked for
 * the picture of the PDF of the lesson (lesson-picture.js): until one sends its state, or each one of the parts that the lesson counted said that it has
 * nothing to send. One that is closed or does not answer holds it for `wait` ms. `send(message)` goes to the group.
 */
export function createLessonAsk({send, wait = 15000, mark = (waiting) => { const {dataset} = document.documentElement; if (waiting) dataset.picture = 'wait'; else delete dataset.picture; }}) {
  const own = Math.random().toString(36).slice(2), said = new Set();
  let id = '', asked = false, known = true, count, waiting = [];
  const settle = () => {
    known = true;
    mark(false);
    const all = waiting;
    waiting = [];
    for (const answer of all) answer();
  };
  const end = () => { id = ''; if (!known) settle(); };
  return {
    /** At each start. The first one asks; the next ones are Back to the start, and a late answer no longer counts. Without `others`, only the time ends it, and nothing is marked. */
    start(others) {
      if (asked) { end(); return; }
      asked = true;
      const mine = id = Math.random().toString(36).slice(2);
      count = others;
      known = others === 0;
      if (others > 0) mark(true);
      send({type: 'ask', id});
      setTimeout(() => { if (id === mine) end(); }, wait);
    },
    /** A message with `to`: true when it is the state that this part asked for, which it takes once. */
    takes(message) {
      if (!id || message.to !== id) return false;
      if (message.type !== 'same') { end(); return true; }
      if (typeof message.from === 'string') said.add(message.from);
      if (!known && said.size >= count) settle();
      return false;
    },
    /** Another part asks. One that also just opened answers when it knows: `changed`, it already shows something else than the start. */
    answer(changed, run) { if (changed || known) run(); else waiting.push(run); },
    /** Nothing to send to the part that asked with this `to`. */
    same(to) { send({type: 'same', to, from: own}); },
  };
}
const lessonClock = () => (globalThis.performance?.timeOrigin ?? 0) + (globalThis.performance?.now() ?? Date.now());
