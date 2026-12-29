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

/**
 * Positions of the pairs (x, y) that draw a path with at most `maxPoints` points: a pair stays when it is far enough from the last one kept (a fixed part of the
 * length of the path, in units of its size). The pairs are never split, so each point drawn is one the two signals had at the same instant. The first and the last of each
 * stretch stay. The length walked, and not the time, chooses the points: a slow stretch, or a path that stops, costs few.
 * A pair that is not finite is a gap: ONE of them stays between two stretches, and after the last one, so whoever draws knows not to join them. When the gaps alone
 * would not fit, points alone between two gaps (they draw no line) go first, then the shortest stretches.
 */
export function reducePath(x, y, maxPoints) {
  const n = Math.min(x.length, y.length), ok = (i) => Number.isFinite(x[i]) && Number.isFinite(y[i]), out = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, count = 0, parts = [];   // parts: the stretches without a gap, {a, b, length}
  for (let i = 0; i < n; i++) if (ok(i)) {
    if (i && parts.length && parts[parts.length - 1].b === i - 1) parts[parts.length - 1].b = i; else parts.push({a: i, b: i, length: 0});
    count++; x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]); y0 = Math.min(y0, y[i]); y1 = Math.max(y1, y[i]);
  }
  if (!count) return out;
  const end = parts[parts.length - 1], tail = end.b < n - 1 ? 1 : 0;
  if (count + parts.length - 1 + tail <= maxPoints) { parts.forEach((p, k) => { if (k) out.push(p.a - 1); for (let i = p.a; i <= p.b; i++) out.push(i); }); if (tail) out.push(n - 1); return out; }
  const kx = x1 > x0 ? 1 / (x1 - x0) : 0, ky = y1 > y0 ? 1 / (y1 - y0) : 0, far = (i, j) => Math.hypot((x[i] - x[j]) * kx, (y[i] - y[j]) * ky);
  for (const p of parts) for (let i = p.a + 1; i <= p.b; i++) p.length += far(i, i - 1);
  const most = Math.max(1, Math.floor(maxPoints / 6));   // stretches that leave half of the points for their insides
  if (parts.length > most) {
    const rest = parts.slice(0, -1).filter((p) => p.b > p.a).sort((p, q) => q.length - p.length).slice(0, most - 1);
    parts = [...rest, end].sort((p, q) => p.a - q.a);
  }
  const length = parts.reduce((s, p) => s + p.length, 0), step = length > 0 ? length / Math.max(1, maxPoints - 3 * parts.length + 1 - tail) : Infinity;   // the points kept are at least `step` of path apart, so they fit
  parts.forEach((p, k) => {
    if (k) out.push(p.a - 1);
    out.push(p.a);
    for (let i = p.a + 1, j = p.a; i < p.b; i++) if (far(i, j) >= step) { out.push(i); j = i; }
    if (p.b > p.a) out.push(p.b);
  });
  if (tail) out.push(n - 1);
  return out;
}
/** The part of the segment a-b inside the box [x0, x1] x [y0, y1], or null (Liang-Barsky). */
function clipSegment([ax, ay], [bx, by], x0, y0, x1, y1) {
  const dx = bx - ax, dy = by - ay; let a = 0, b = 1;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return null; } else { const r = q / p; if (p < 0) a = Math.max(a, r); else b = Math.min(b, r); }
  }
  return a > b ? null : [[ax + a * dx, ay + a * dy], [ax + b * dx, ay + b * dy]];
}
/**
 * Lines of an XY screen in a plot box, from matched pairs: fixed limits, or the ones of the data with a margin (`equal`: the same units per pixel in both axes, the
 * narrower one is widened). What leaves the box is cut at its side, so a path has one line per stretch inside. A pair that is not finite is a gap: the points beside it are not joined, and
 * there is no present point (`last`) while the newest pair is one. Returns {lines, last: [x, y] | null, xmin, xmax, ymin, ymax}.
 */
export function xyScreen(x, y, {autoscale, equal, ...p}, box) {
  const n = Math.min(x.length, y.length), seq = Array.from({length: n}, (_, i) => (Number.isFinite(x[i]) && Number.isFinite(y[i]) ? [x[i], y[i]] : null)), pairs = seq.filter(Boolean);
  const range = (k, lo, hi) => {
    if (!autoscale) return [lo, hi];
    lo = Infinity; hi = -Infinity; for (const q of pairs) { if (q[k] < lo) lo = q[k]; if (q[k] > hi) hi = q[k]; }
    if (!pairs.length) return [-1, 1];
    const m = hi - lo <= 1e-12 * Math.max(Math.abs(lo), Math.abs(hi)) ? 0.5 : (hi - lo) * 0.08; return [lo - m, hi + m];
  };
  let [xmin, xmax] = range(0, p.xmin, p.xmax), [ymin, ymax] = range(1, p.ymin, p.ymax);
  if (equal) {
    const unit = Math.max((xmax - xmin) / box.w, (ymax - ymin) / box.h), wide = (lo, hi, px) => { const c = (lo + hi) / 2, h = unit * px / 2; return [c - h, c + h]; };
    [xmin, xmax] = wide(xmin, xmax, box.w); [ymin, ymax] = wide(ymin, ymax, box.h);
  }
  const at = ([a, b]) => [box.x + ((a - xmin) / (xmax - xmin)) * box.w, box.y + box.h - ((b - ymin) / (ymax - ymin)) * box.h], pts = seq.map((q) => q && at(q)), lines = [];
  const X = box.x + box.w, Y = box.y + box.h, same = (a, b) => a && a[0] === b[0] && a[1] === b[1];
  let joined = false;   // no gap since the last line
  for (let i = 1; i < pts.length; i++) {
    if (!pts[i - 1] || !pts[i]) { joined = false; continue; }
    const s = clipSegment(pts[i - 1], pts[i], box.x, box.y, X, Y); if (!s) continue;
    if (joined && same(lines.at(-1).at(-1), s[0])) lines.at(-1).push(s[1]); else lines.push(s);
    joined = true;
  }
  const end = pts.at(-1), last = end && end[0] >= box.x - 1e-9 && end[0] <= X + 1e-9 && end[1] >= box.y - 1e-9 && end[1] <= Y + 1e-9 ? end : null;
  return {lines, last, xmin, xmax, ymin, ymax};
}
