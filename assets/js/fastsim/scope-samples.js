// Raw samples of the oscilloscopes of a run, for a figure or a CSV: {channels, stored, capture, memory} of instruments.js. Pure: no DOM, no engine.
import {signalCsv} from './signal-file.js?v=1.1.183';

/** First index of the ascending `t` that is not before `v`. */
const lower = (t, v) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < v) a = m + 1; else b = m; } return a; };

/**
 * The curves of the interval a screen shows, one {name, x, y} per channel, with every stored sample. `view`: {n?, t0, t1, traces} (what the page received); without it,
 * the last capture or all that is stored. A held screen may show an interval the circular buffer already lost: then the capture with the same number, else the
 * reduced picture itself (`reduced: true`), never another interval. null: there is nothing to show.
 */
export function screenCurves({channels, stored, capture = null} = {}, view = null) {
  const of = (rows, a = 0, b = rows.t.length) => ({reduced: false, curves: channels.map((name, i) => ({name, x: rows.t.subarray(a, b), y: rows.y[i].subarray(a, b)}))});
  if (!channels) return null;
  if (!view) return capture?.t.length ? of(capture) : stored?.t.length ? of(stored) : null;
  if (capture?.t.length && view.n !== undefined && view.n === capture.n) return of(capture);
  const first = Math.min(...view.traces.map((c) => (c.t.length ? c.t[0] : Infinity)));   // the first instant drawn: the start of the run may fall inside the window
  if (!Number.isFinite(first)) return null;
  if (stored?.t.length && stored.t[0] <= first) {
    const a = lower(stored.t, first), last = Math.max(...view.traces.map((c) => c.t[c.t.length - 1])); let b = lower(stored.t, last);
    if (b < stored.t.length && stored.t[b] <= last) b++;
    if (b > a) return of(stored, a, b);
  }
  return {reduced: true, curves: channels.map((name, i) => ({name, x: view.traces[i].t, y: view.traces[i].y}))};
}

/** CSV of all the stored samples: the instant and one column per channel; null without samples. */
export const samplesCsv = ({channels, stored} = {}) => (stored?.t.length ? signalCsv(stored.t, channels.map((label, i) => ({label, y: stored.y[i]}))) : null);
