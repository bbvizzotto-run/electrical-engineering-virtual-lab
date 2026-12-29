// Acquisition of an oscilloscope: a circular buffer of raw samples, a trigger and the capture it closes (docs/WIDGETS-CANVAS-PLANO.md, 4.1). Pure: no DOM, no engine.
// Whoever runs the model calls `step(t, values)` at EVERY step, in time order; nothing here changes that step. Three periods are kept apart:
//   window      what one capture shows (time/div x divisions);
//   depth       how much the circular buffer keeps (>= window), also limited in samples and in memory;
//   savePeriod  one sample is kept per period: the first step of each period counted from the start (0: every step), at the instant of that step. The trigger looks at every step, before this decimation.
// One row of the buffer has the instant and the value of ALL channels at that instant, so an XY plot and several traces always read matched samples.

const finite = Number.isFinite;
export const TRIGGER_MODES = Object.freeze(['free', 'auto', 'normal', 'single']);
export const TRIGGER_EDGES = Object.freeze(['rising', 'falling']);
export const DEFAULT_MAX_SAMPLES = 1e6;
export const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
/** Bytes of one row: the instant and one number per channel. */
export const rowBytes = (channels) => 8 * (channels + 1);

/** Rows a buffer may have, {rows, limitedBy: 'samples' | 'memory'}: the smaller of the two limits, at least 2. */
export function bufferLimit({channels, maxSamples = DEFAULT_MAX_SAMPLES, maxBytes = DEFAULT_MAX_BYTES}) {
  const byMemory = Math.floor(maxBytes / rowBytes(channels)), bySamples = Math.floor(maxSamples);
  return byMemory < bySamples ? {rows: Math.max(2, byMemory), limitedBy: 'memory'} : {rows: Math.max(2, bySamples), limitedBy: 'samples'};
}

/**
 * Circular buffer of rows (t, values). Full, it drops the oldest row; reading is always in time order. It starts small and grows up to `rows`, so a short run does not
 * take the memory of a long one.
 */
export function createRing({channels, rows}) {
  let cap = Math.min(rows, 1024), t = new Float64Array(cap), y = Array.from({length: channels}, () => new Float64Array(cap));
  let head = 0, n = 0, dropped = 0;   // head: position of the oldest row; dropped: rows lost to the limit of rows (not to `oldest`)
  const at = (i) => { const j = head + i; return j >= cap ? j - cap : j; };
  const ordered = (a, i0, i1) => {   // rows i0 .. i1-1 in time order, copied
    if (i1 <= i0) return new Float64Array(0);
    const out = new Float64Array(i1 - i0);
    const j0 = at(i0), first = Math.min(i1 - i0, cap - j0);
    out.set(a.subarray(j0, j0 + first)); if (first < i1 - i0) out.set(a.subarray(0, i1 - i0 - first), first);
    return out;
  };
  const grow = () => {
    const next = Math.min(rows, cap * 2), into = (a) => { const b = new Float64Array(next); b.set(ordered(a, 0, n)); return b; };
    t = into(t); y = y.map(into); cap = next; head = 0;
  };
  /** First row with an instant >= x (n when there is none). */
  const lowerBound = (x) => { let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (t[at(m)] < x) a = m + 1; else b = m; } return a; };
  return {
    /** Adds a row and drops the ones before `oldest`, except the last of them: the value at `oldest` itself is still known. */
    push(time, values, oldest = -Infinity) {
      while (n > 1 && t[at(1)] <= oldest) { head = at(1); n--; }   // by age first: a row nobody needs any more is not one lost to the limit
      if (n === cap && cap < rows) grow();
      if (n === cap) { head = at(1); n--; dropped++; }
      const j = at(n);
      t[j] = time; for (let c = 0; c < channels; c++) y[c][j] = values[c];
      n++;
    },
    clear() { head = 0; n = 0; dropped = 0; },
    /** Rows of the interval [from, to], in time order: {t, y: [one array per channel]}. `beside`: also the row on each side, so a trace reaches the edges of the window. */
    read(from = -Infinity, to = Infinity, {beside = false} = {}) {
      let a = lowerBound(from), b = lowerBound(to);
      while (b < n && t[at(b)] <= to) b++;   // several rows may share an instant
      if (beside) { a = Math.max(0, a - 1); b = Math.min(n, b + 1); }
      return {t: ordered(t, a, b), y: y.map((v) => ordered(v, a, b))};
    },
    get length() { return n; },
    get first() { return n ? t[head] : NaN; },
    get last() { return n ? t[at(n - 1)] : NaN; },
    get dropped() { return dropped; },
    get bytes() { return cap * rowBytes(channels); },
  };
}

/**
 * Edge detector: `feed(t, v)` gives the instant of the crossing between the previous step and this one, or null. The instant is interpolated between the two steps;
 * two steps at the same instant (a jump) give that instant. A crossing before `holdoff` seconds since the last accepted one is ignored.
 */
export function createTrigger({level = 0, edge = 'rising', holdoff = 0} = {}) {
  const s = edge === 'falling' ? -1 : 1;
  let t0 = NaN, v0 = NaN, last = -Infinity;
  return {
    feed(t, v) {
      const a = s * (v0 - level), b = s * (v - level), tPrev = t0;
      if (!finite(v)) { v0 = NaN; return null; }   // a gap: the next step has no previous one to compare with
      t0 = t; v0 = v;
      if (!(a < 0 && b >= 0)) return null;
      const at = tPrev + (t - tPrev) * (a / (a - b));
      return at - last < holdoff ? null : at;
    },
    /** The crossing at `at` was used: the holdoff counts from it. */
    accept(at) { last = at; },
    reset() { t0 = NaN; v0 = NaN; last = -Infinity; },
  };
}

const problem = (param, rule) => ({param, rule});
/** What is wrong with the settings of an acquisition, or null: {param, rule}. */
export function acquisitionProblem(o = {}) {
  const {channels = 1, window, depth = window, savePeriod = 0, position = 0.5, mode = 'auto', edge = 'rising', level = 0, holdoff = 0, source = 0, maxSamples = DEFAULT_MAX_SAMPLES, maxBytes = DEFAULT_MAX_BYTES} = o;
  if (!(Number.isInteger(channels) && channels >= 1)) return problem('channels', 'range');
  if (!(finite(window) && window > 0)) return problem('window', 'range');
  if (!(finite(depth) && depth >= window)) return problem('depth', 'window');
  if (!(finite(savePeriod) && savePeriod >= 0 && savePeriod < window)) return problem('savePeriod', 'window');
  if (!(position >= 0 && position <= 1)) return problem('position', 'range');
  if (!TRIGGER_MODES.includes(mode)) return problem('mode', 'option');
  if (!TRIGGER_EDGES.includes(edge)) return problem('edge', 'option');
  if (!finite(level)) return problem('level', 'range');
  if (!(finite(holdoff) && holdoff >= 0)) return problem('holdoff', 'range');
  if (!(source === 'ext' || (Number.isInteger(source) && source >= 0 && source < channels))) return problem('source', 'option');
  if (!(maxSamples >= 2)) return problem('maxSamples', 'range');
  if (!(maxBytes >= 2 * rowBytes(channels))) return problem('maxBytes', 'range');
  return null;
}

/**
 * Acquisition of one oscilloscope. `position`: part of the window before the trigger (0.5: the trigger in the middle). `source`: index of a channel, or 'ext' for a
 * signal that is not kept (the third argument of `step`). Modes:
 *   free    one window after the other, without a trigger;
 *   auto    as `normal`, and a window without a trigger when none comes for as long as a window;
 *   normal  only with a trigger;
 *   single  the first trigger, and then the instrument stops until `arm()`. The buffer goes on: only the capture is still.
 * A capture is a copy, and its rows go from at or before t0 (unless `partial`) to at or after t1: {n, t0, t1, trigger: instant | null, partial, t, y}. `partial`: the buffer no longer had, or never had, the start of the window (a trigger soon
 * after the start of the run, or a limit of samples or memory below one window).
 */
export function createAcquisition(options) {
  let o = {channels: 1, savePeriod: 0, position: 0.5, mode: 'auto', edge: 'rising', level: 0, holdoff: 0, source: 0, maxSamples: DEFAULT_MAX_SAMPLES, maxBytes: DEFAULT_MAX_BYTES, ...options};
  o.depth ??= o.window;
  const bad = acquisitionProblem(o);
  if (bad) throw new RangeError(`acquisition: ${bad.param} (${bad.rule})`);
  const {channels} = o, limit = bufferLimit(o), ring = createRing({channels, rows: limit.rows});
  let window, savePeriod, mode, source, before, trig;
  const use = (next) => { o = next; ({window, savePeriod, mode, source} = o); before = o.position * window; trig = createTrigger(o); };
  use(o);
  let last = -Infinity, nextSave = -Infinity, start = NaN, waiting = NaN, pending = null, capture = null, count = 0, armed = true;
  /** The row of the step that closes the window goes at its end when the saving period left it out: the trace reaches the right side with a real sample. Only in the capture. */
  const withLast = (rows, t1, values) => {
    if (rows.t.length && rows.t[rows.t.length - 1] >= t1) return rows;
    const add = (a, v) => { const b = new Float64Array(a.length + 1); b.set(a); b[a.length] = v; return b; };
    return {t: add(rows.t, last), y: rows.y.map((a, c) => add(a, values[c]))};
  };
  const close = (values) => {
    const {t0, t1, at} = pending, rows = withLast(ring.read(t0, t1, {beside: true}), t1, values);
    capture = {n: ++count, t0, t1, trigger: at, partial: !(rows.t[0] <= t0), t: rows.t, y: rows.y};
    pending = null; waiting = last - t1 > window ? last : t1;   // a step longer than the window: the windows that nobody saw are skipped
    if (mode === 'single') armed = false;
  };
  return {
    /** One step of the run. Returns the capture that this step closed, or null. */
    step(t, values, ext = NaN) {
      if (!(t >= last)) throw new RangeError(`acquisition: the instant ${t} comes before ${last}`);
      if (!finite(start)) { start = t; waiting = t; }
      const oldest = last - o.depth;   // from the PREVIOUS step: a window may end, or a trigger may be, anywhere between it and this one
      last = t;
      if (t >= nextSave - savePeriod * 1e-6) {
        ring.push(t, values, oldest);
        if (savePeriod > 0) nextSave = start + (Math.floor((t - start) / savePeriod + 1e-6) + 1) * savePeriod;
      }
      const at = mode === 'free' ? null : trig.feed(t, source === 'ext' ? ext : values[source]);   // fed always: it needs the previous step
      let closed = null;
      if (pending && t >= pending.t1) { close(values); closed = capture; }
      if (!pending && armed) {
        if (at !== null && at >= waiting) { trig.accept(at); pending = {t0: at - before, t1: at - before + window, at}; }
        else if (mode === 'free') pending = {t0: waiting, t1: waiting + window, at: null};
        else if (mode === 'auto' && t - waiting >= window) pending = {t0: t - before, t1: t - before + window, at: null};
        if (pending && !closed && t >= pending.t1) { close(values); closed = capture; }   // position 1: the window ends at the trigger
      }
      return closed;
    },
    /**
     * New settings during the run (window, depth, saving, trigger): the samples already kept stay, a window being filled is given up and a stopped `single` is armed
     * again. Returns what is wrong, {param, rule}, with nothing changed, or null. The channels and the limits of the buffer are fixed.
     */
    configure(next) {
      for (const k of ['channels', 'maxSamples', 'maxBytes']) if (next[k] !== undefined && next[k] !== o[k]) return problem(k, 'fixed');
      const all = {...o, ...next}, wrong = acquisitionProblem(all);
      if (wrong) return wrong;
      use(all); nextSave = -Infinity; armed = true; pending = null; if (finite(last)) waiting = last;
      return null;
    },
    /** The settings in use. */
    get settings() { return {...o}; },
    /** Waits for a new trigger (after a `single`); the last capture stays until the next one closes. */
    arm() { armed = true; pending = null; if (finite(last)) waiting = last; },
    /** The last `duration` seconds of the buffer (default: one window), raw and in time order. */
    latest(duration = window) { return ring.read(ring.last - duration, Infinity); },
    /** Everything the buffer keeps, raw and in time order: what is exported. */
    stored() { return ring.read(); },
    get capture() { return capture; },
    get state() { return !armed ? 'stopped' : pending ? 'triggered' : 'waiting'; },
    /** What the buffer holds now: `limitedBy` says which limit, if any, has already thrown samples away before `depth`. */
    get memory() { return {rows: ring.length, maxRows: limit.rows, bytes: ring.bytes, maxBytes: limit.rows * rowBytes(channels), from: ring.first, to: ring.last, limitedBy: ring.dropped ? limit.limitedBy : null}; },
  };
}
