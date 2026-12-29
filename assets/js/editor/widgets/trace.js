// Trace of a scope widget: the points of a (t, y) series that fit in the widget, with min/max decimation (each bucket keeps its minimum and
// maximum, in time order, so peaks and PWM edges survive). Pure, without DOM. (Same algorithm as the live buffer of the FastSim; W1 makes that one use this.)

/**
 * Decimate (t, y) to at most `maxPoints` points. Returns {t, y}: the inputs when they are already small. The first two and the last two points stay as they are:
 * the trace covers the whole interval, and a side of a window that falls between two samples can still be interpolated from its neighbours.
 */
export function minMaxDecimate(t, y, maxPoints) {
  const n = t.length;
  if (n <= maxPoints || maxPoints < 4) return {t, y};
  const ends = maxPoints < 8 ? 1 : 2, m = n - 2 * ends, buckets = Math.floor((maxPoints - 2 * ends) / 2), size = m / buckets, tt = [], yy = [];
  const put = (i) => { tt.push(t[i]); yy.push(y[i]); };
  for (let i = 0; i < ends; i++) put(i);
  for (let b = 0; b < buckets; b++) {
    const a = ends + Math.floor(b * size), e = ends + Math.min(m, Math.floor((b + 1) * size));
    if (e <= a) continue;
    let imin = a, imax = a;
    for (let i = a + 1; i < e; i++) { if (y[i] < y[imin]) imin = i; if (y[i] > y[imax]) imax = i; }
    put(Math.min(imin, imax)); if (imin !== imax) put(Math.max(imin, imax));
  }
  for (let i = n - ends; i < n; i++) put(i);
  return {t: tt, y: yy};
}

/**
 * Points of the trace in a plot box: the last `window` seconds of the series (ending at its last instant), y limits fixed or from the data
 * (autoscale, with a margin; a flat series gets a unit-wide range). Returns {pts: [[x, y]...], ymin, ymax, t0, t1}; no points for an empty series.
 */
export function scopeTrace(series, {window, autoscale, ymin, ymax}, box, maxPoints = Math.max(4, Math.floor(box.w * 2))) {
  const t = series?.t ?? [], y = series?.y ?? [], n = Math.min(t.length, y.length);
  if (!n) return {pts: [], ymin: autoscale ? -1 : ymin, ymax: autoscale ? 1 : ymax, t0: 0, t1: window};
  const t1 = t[n - 1], t0 = t1 - window;
  let a = 0; while (a < n && t[a] < t0) a++;
  const ts = t.slice(a, n), ys = y.slice(a, n), d = minMaxDecimate(ts, ys, maxPoints);
  let lo = ymin, hi = ymax;
  if (autoscale) {
    lo = Infinity; hi = -Infinity;
    for (const v of ys) { if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (!Number.isFinite(lo)) { lo = -1; hi = 1; }
    else if (hi - lo < 1e-12) { lo -= 0.5; hi += 0.5; }
    else { const m = (hi - lo) * 0.08; lo -= m; hi += m; }
  }
  const pts = [];
  for (let i = 0; i < d.t.length; i++) {
    if (!Number.isFinite(d.y[i])) continue;
    const px = box.x + ((d.t[i] - t0) / window) * box.w;
    const py = box.y + box.h - ((Math.min(hi, Math.max(lo, d.y[i])) - lo) / (hi - lo)) * box.h;
    pts.push([Math.min(box.x + box.w, Math.max(box.x, px)), py]);
  }
  return {pts, ymin: lo, ymax: hi, t0, t1};
}

/** The part of a trace inside [t0, t1]: a segment that crosses a side is cut there, by interpolation. Points without a value are left out. */
function clipTime(t, y, t0, t1) {
  const out = {t: [], y: []}, add = (a, b) => { out.t.push(a); out.y.push(b); };
  for (let i = 0; i < t.length; i++) {
    const cut = (x) => y[i - 1] + (y[i] - y[i - 1]) * (x - t[i - 1]) / (t[i] - t[i - 1]);
    if (!Number.isFinite(y[i])) continue;
    if (i && Number.isFinite(y[i - 1]) && t[i] > t[i - 1]) { if (t[i - 1] < t0 && t[i] > t0) add(t0, cut(t0)); if (t[i - 1] < t1 && t[i] > t1) add(t1, cut(t1)); }
    if (t[i] >= t0 && t[i] <= t1) add(t[i], y[i]);
  }
  return out;
}
/**
 * Lines of an oscilloscope screen in a plot box: `traces` = [{t, y}] of the interval [t0, t1], one scale for all (fixed limits or from the data, with a margin).
 * Returns {lines: [[[x, y]...]...], ymin, ymax, at(t), yOf(v)}; values outside a fixed scale stay at the side of the box.
 */
export function screenLines(traces, {t0, t1}, {autoscale, ymin, ymax}, box, maxPoints = Math.max(4, Math.floor(box.w * 2))) {
  const cut = traces.map(({t, y}) => clipTime(t, y, t0, t1));
  let lo = ymin, hi = ymax;
  if (autoscale) {
    lo = Infinity; hi = -Infinity;
    for (const c of cut) for (const v of c.y) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!Number.isFinite(lo)) { lo = -1; hi = 1; }
    else if (hi - lo < 1e-12) { lo -= 0.5; hi += 0.5; }
    else { const m = (hi - lo) * 0.08; lo -= m; hi += m; }
  }
  const at = (t) => box.x + ((t - t0) / (t1 - t0)) * box.w, yOf = (v) => box.y + box.h - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * box.h;
  return {lines: cut.map((c) => { const d = minMaxDecimate(c.t, c.y, maxPoints); return Array.from(d.t, (t, i) => [at(t), yOf(d.y[i])]); }), ymin: lo, ymax: hi, at, yOf};
}
