// Raw samples of the oscilloscopes of a run, for a figure or a CSV: {channels, stored, capture, memory} of instruments.js. Pure: no DOM, no engine.
import {signalCsv} from './signal-file.js?v=1.1.183';
import {reducePath} from '../editor/widgets/trace.js?v=1.1.183';

/** First index of the ascending `t` that is not before `v`. */
const lower = (t, v) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < v) a = m + 1; else b = m; } return a; };

/**
 * The curves of the interval a screen shows, {curves: [{name, x, y}] (one per channel, with every stored sample), t0, t1, reduced}. `view`: {n?, t0, t1, traces} (what the
 * page received); without it, the last capture or all that is stored. The curves keep the neighbours beside the interval, which draw the line up to its sides: the figure
 * is the one that opens at [t0, t1]. A held screen may show an interval the circular buffer already lost: then the capture with the same number, else the reduced picture
 * itself (`reduced: true`), never another interval nor a part of it. null: there is nothing to show.
 */
export function screenCurves({channels, stored, capture = null} = {}, view = null) {
  const of = ({t, y}, {t0, t1}) => ({reduced: false, t0, t1, curves: channels.map((name, i) => ({name, x: t, y: y[i]}))});
  if (!channels) return null;
  if (!view) return capture?.t.length ? of(capture, capture) : stored?.t.length ? of(stored, {t0: stored.t[0], t1: stored.t[stored.t.length - 1]}) : null;
  if (capture?.t.length && view.n !== undefined && view.n === capture.n) return of(capture, view);
  const drawn = view.traces[0]?.t ?? [], first = drawn[0], last = drawn[drawn.length - 1];   // raw instants, the same in every channel (the reduction keeps both ends)
  if (!drawn.length) return null;
  if (stored?.t.length && stored.t[0] <= first && stored.t[stored.t.length - 1] >= last) {
    const a = lower(stored.t, first); let b = lower(stored.t, last);
    while (b < stored.t.length && stored.t[b] <= last) b++;   // every row of the last instant: an event gives more than one
    const t = stored.t.subarray(a, b), y = stored.y.map((v) => v.subarray(a, b));
    if (t.length && t[0] === first) {
      if (t[t.length - 1] === last) return of({t, y}, view);
      // the step that closed the window may be only in the capture, not in the buffer (a saving period): its row is the last one drawn
      const join = (v, end) => { const out = new Float64Array(v.length + 1); out.set(v); out[v.length] = end; return out; };
      return of({t: join(t, last), y: y.map((v, i) => join(v, view.traces[i].y[view.traces[i].y.length - 1]))}, view);
    }
  }
  return {reduced: true, t0: view.t0, t1: view.t1, curves: channels.map((name, i) => ({name, x: view.traces[i].t, y: view.traces[i].y}))};
}

/** CSV of all the stored samples: the instant and one column per channel; null without samples. */
export const samplesCsv = ({channels, stored} = {}) => (stored?.t.length ? signalCsv(stored.t, channels.map((label, i) => ({label, y: stored.y[i]}))) : null);

/** The two channels of an XY screen as one curve {name, x, y}: matched pairs, chosen along the path past `maxPoints` (`decimated`: how many there were). A gap keeps one pair that is not finite, which breaks the line. */
export function pathCurve([a, b], name, maxPoints = 20000) {
  const at = reducePath(a.y, b.y, maxPoints), valid = (i) => Number.isFinite(a.y[i]) && Number.isFinite(b.y[i]);
  let count = 0; for (let i = 0; i < a.y.length; i++) if (valid(i)) count++;
  return {name, x: Float64Array.from(at, (i) => a.y[i]), y: Float64Array.from(at, (i) => b.y[i]), decimated: at.filter(valid).length < count ? count : 0};
}
