// EEVL Scripts in the slides of EEVL Lecture (assets/js/lesson-start.js, docs/LESSON-START.md): the parts that it offers and the
// workspace that a lesson keeps. Without DOM, for app.js and the tests.
//
// The start of a slide is the script itself, with the figures and the workspace that its run left on the screen:
//   {version: 1, app: 'scripts', model: <text of the script>, figures: <lessonFigures>, workspace: <rows>, notation?}
// A row is {name, value} for a small value (a number, a logical, a text, a matrix of at most WORKSPACE_FULL elements) and
// {name, summary} for the others (what the Workspace shows of a large value: size, class, smallest and largest element...).
// The lesson keeps JSON with finite numbers only: Inf, -Inf and NaN go as {"$num": "Inf"}.

/** The parts of a slide, the first one first (it opens when the address names none). */
export const SCRIPTS_LESSON_PARTS = Object.freeze(['code', 'figure', 'workspace']);
/** A matrix with more elements than this is kept by its summary, as the Workspace shows it (a range, not the elements). */
export const WORKSPACE_FULL = 6;
/** A longer text is kept by its first characters. */
const TEXT_FULL = 4000;
const NAME = /^[^\s,]{1,120}$/;

/** The part that a frame shows ('' for the whole application: the ordinary page or the editor of the lesson). */
export function lessonPartOf(start) {
  if (!start || start.setup) return '';
  return SCRIPTS_LESSON_PARTS.includes(start.part) ? start.part : SCRIPTS_LESSON_PARTS[0];
}

const NON_FINITE = Object.freeze({ Inf: Infinity, '-Inf': -Infinity, NaN: NaN });
/** A number for the lesson: finite as it is, the others as {$num}. */
const num = (v) => (Number.isFinite(v) ? v : { $num: Number.isNaN(v) ? 'NaN' : v > 0 ? 'Inf' : '-Inf' });
const isNumTag = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && Object.hasOwn(NON_FINITE, v.$num);

/** JSON for the lesson: typed arrays become arrays, numbers that are not finite become {$num}, what is not data (a Map, a function) null. */
export function toLessonJson(value, depth = 0) {
  if (depth > 32) return null;
  if (typeof value === 'number') return num(value);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (ArrayBuffer.isView(value)) return Array.from(value, num);
  if (Array.isArray(value)) return value.map((item) => toLessonJson(item, depth + 1));
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, toLessonJson(item, depth + 1)]));
  }
  return null;
}
/** Back from toLessonJson. */
export function fromLessonJson(value, depth = 0) {
  if (depth > 32) return null;
  if (isNumTag(value)) return NON_FINITE[value.$num];
  if (Array.isArray(value)) return value.map((item) => fromLessonJson(item, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fromLessonJson(item, depth + 1)]));
  return value;
}

const isMatrix = (v) => !!v && typeof v === 'object' && v.type === 'matrix';
const sizeOf = (v) => (Array.isArray(v?.dims) && v.dims.length ? [...v.dims] : [v?.rows ?? 1, v?.cols ?? 1]);
function range(re, im) {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < re.length; i++) {
    const x = im ? Math.hypot(re[i], im[i]) : re[i];
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return { min: min === Infinity ? null : min, max: max === -Infinity ? null : max };
}
const columnType = (c) => (c?.type === 'cell' ? 'cell' : c?.type === 'struct' ? 'struct' : (c?.logical || typeof c === 'boolean') ? 'logical' : c?.im ? 'complex' : 'double');

/** What the Workspace shows of a value that the lesson does not keep whole (the form of the summaries that the runtime sends). */
function summaryOf(v) {
  if (isMatrix(v)) {
    const re = v.re ?? [], im = v.im ?? null;
    return { size: sizeOf(v), class: v.logical ? 'logical' : 'double', complex: !!im, ...range(re, im), first: Array.from(re.slice(0, 10)) };
  }
  if (typeof v === 'string') return { size: v.length ? [1, v.length] : [0, 0], class: 'char', first: [v.slice(0, 50)] };
  if (v?.type === 'struct') return { size: sizeOf(v), class: 'struct', fields: (v.fields ?? []).slice(0, 50) };
  if (v?.type === 'table') return { size: sizeOf(v), class: 'table', names: (v.names ?? []).slice(0, 200), types: (v.columns ?? []).slice(0, 200).map(columnType) };
  if (v?.type === 'cell') return { size: sizeOf(v), class: 'cell' };
  if (v?.type === 'function') return { size: [1, 1], class: 'function', ...(typeof v.text === 'string' ? { text: v.text.slice(0, 200) } : {}) };
  return { size: [1, 1], class: typeof v?.type === 'string' ? v.type.slice(0, 40) : 'unknown' };
}

/**
 * The rows of the workspace for a lesson, from the entries of the Workspace ([name, {value, summary, decl}], as app.js keeps them):
 * the small values whole, the others by their summary. Plain JSON, smaller than the values themselves.
 */
export function lessonWorkspaceRows(entries) {
  const rows = [];
  for (const [name, entry] of entries) {
    if (typeof name !== 'string' || !NAME.test(name) || !entry) continue;
    const row = { name };
    const v = entry.value;
    if (v === null || v === undefined) row.summary = toLessonJson(entry.summary ?? { size: [1, 1], class: 'unknown' });
    else if (typeof v === 'number' || typeof v === 'boolean') row.value = toLessonJson(v);
    else if (typeof v === 'string') { if (v.length <= TEXT_FULL) row.value = v; else row.summary = toLessonJson(summaryOf(v)); }
    else if (isMatrix(v) && !(Array.isArray(v.dims) && v.dims.length > 2) && v.rows * v.cols <= WORKSPACE_FULL) {
      row.value = toLessonJson({ type: 'matrix', rows: v.rows, cols: v.cols, re: Array.from(v.re ?? []), im: v.im ? Array.from(v.im) : null, logical: !!v.logical });
    } else row.summary = toLessonJson(summaryOf(v));
    if (entry.decl === 'int') row.decl = 'int';
    rows.push(row);
  }
  return rows;
}

/** Back from lessonWorkspaceRows: [name, {value, summary, decl}] for the Workspace of app.js. What is not a row is left out. */
export function workspaceFromLesson(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [], seen = new Set();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || typeof row.name !== 'string' || !NAME.test(row.name) || seen.has(row.name)) continue;
    let value = Object.hasOwn(row, 'value') ? fromLessonJson(row.value) : null;
    const summary = value === null && row.summary && typeof row.summary === 'object' ? fromLessonJson(row.summary) : null;
    if (isMatrix(value)) {
      const n = value.rows * value.cols;
      if (!(Number.isInteger(value.rows) && Number.isInteger(value.cols) && value.rows >= 0 && value.cols >= 0 && Array.isArray(value.re) && value.re.length === n
        && (value.im === null || (Array.isArray(value.im) && value.im.length === n)))) continue;
      const real = (list) => Float64Array.from(list, (x) => (typeof x === 'number' ? x : NaN));
      value = { type: 'matrix', rows: value.rows, cols: value.cols, dims: null, re: real(value.re), im: value.im ? real(value.im) : null, logical: !!value.logical, owner: null };
    } else if (value !== null && !['number', 'boolean', 'string'].includes(typeof value)) continue;
    if (value === null && !summary) continue;
    seen.add(row.name);
    out.push([row.name, { value, summary, ...(row.decl === 'int' ? { decl: 'int' } : {}) }]);
  }
  return out;
}

/**
 * The figure of a figure part: the n-th of the figures panel, in the order of its tabs (by the number of the figure), or null. The
 * number keeps its meaning after another run.
 */
export function lessonFigureAt(state, n) {
  const list = Array.isArray(state?.figures) ? [...state.figures].filter((f) => f && Number.isFinite(f.id)).sort((a, b) => a.id - b.id) : [];
  return Number.isInteger(n) && n >= 1 ? list[n - 1] ?? null : null;
}

/** The notation of the names of the Workspace (LaTeX of greek letters and indices) that a lesson may keep, or the default one. */
export function lessonNotation(value) {
  const ok = value && typeof value === 'object' && typeof value.mode === 'string' && value.mode.length <= 20 && Array.isArray(value.names)
    && value.names.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every((s) => typeof s === 'string'));
  return ok ? { mode: value.mode, names: value.names.map(([a, b]) => [a, b]) } : { mode: 'auto', names: [] };
}
