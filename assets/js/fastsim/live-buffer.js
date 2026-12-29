// Buffer of the live simulation mode (no DOM; docs/FAST-SIM.md section 13): accumulates the chunks {t, signals} streamed by the Worker and
// gives a snapshot reduced to at most `maxPoints` points per series with min/max decimation (each bucket keeps its minimum and maximum, in time
// order, so peaks and PWM edges survive). Past `hardLimit` stored points the buffer compacts itself the same way.
import {signalSeries} from './workspace-summary.js';
import {minMaxDecimate} from '../editor/widgets/trace.js?v=1.1.183';

// Min/max decimation of (t, y): shared with the scope widget of the Canvas (editor/widgets/trace.js).
export {minMaxDecimate};

export function createLiveBuffer({maxPoints = 2000, hardLimit = 400000, windowSec = 0} = {}) {   // windowSec > 0: scope window, points older than the last time minus windowSec are dropped
  let t = [];
  const series = new Map();   // label -> number[] (same length as t)
  // discrete-time signals (chunk `times`): label -> {t: number[], y: number[]}, their own sampling instants, kept apart from the common grid
  const samples = new Map();
  let tLast = -Infinity;
  const last = new Map();   // label -> last RAW finite sample (never decimated: a display or an LED shows the real last value)
  const remember = (label, y) => { for (let i = y.length - 1; i >= 0; i--) if (Number.isFinite(y[i])) { last.set(label, y[i]); return; } };
  const trimSamples = () => {
    for (const d of samples.values()) {
      if (windowSec > 0) { const cut = tLast - windowSec; let i = 0; while (i < d.t.length && d.t[i] < cut) i++; if (i) { d.t.splice(0, i); d.y.splice(0, i); } }
      if (d.t.length > hardLimit) { const drop = d.t.length - Math.floor(hardLimit / 2); d.t.splice(0, drop); d.y.splice(0, drop); }   // keep the most recent half
    }
  };
  const compact = () => {
    const keep = Math.floor(hardLimit / 2);
    // one common time base: decimate by the first series' extremes and apply the same indices to all (cheap, keeps shapes)
    const n = t.length, step = Math.ceil(n / keep);
    const idx = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    t = idx.map((i) => t[i]);
    for (const [k, y] of series) series.set(k, idx.map((i) => y[i]));
  };
  return {
    append(chunkT, signals, times = {}) {
      const m = chunkT.length;
      for (const [name, tt] of Object.entries(times ?? {})) {
        for (const {label, y} of signalSeries(name, signals[name])) {
          let d = samples.get(label);
          if (!d) { d = {t: [], y: []}; samples.set(label, d); }
          for (let i = 0; i < tt.length; i++) { d.t.push(tt[i]); d.y.push(y[i]); }
          remember(label, y);
        }
        if (tt.length && tt[tt.length - 1] > tLast) tLast = tt[tt.length - 1];
      }
      if (m && chunkT[m - 1] > tLast) tLast = chunkT[m - 1];
      trimSamples();
      if (!m) return;
      for (const [name, val] of Object.entries(signals)) {
        if (times?.[name]) continue;
        for (const {label, y} of signalSeries(name, val)) {
          let a = series.get(label);
          if (!a) { a = new Array(t.length).fill(NaN); series.set(label, a); }
          for (let i = 0; i < m; i++) a.push(y[i]);
          remember(label, y);
        }
      }
      for (let i = 0; i < m; i++) t.push(chunkT[i]);
      for (const a of series.values()) while (a.length < t.length) a.push(NaN);
      if (windowSec > 0 && t.length) {
        const cut = t[t.length - 1] - windowSec;
        let i = 0;
        while (i < t.length && t[i] < cut) i++;
        if (i > 0) { t.splice(0, i); for (const a of series.values()) a.splice(0, i); }
      }
      if (t.length > hardLimit) compact();
    },
    /** Last raw finite value of a series (survives window trimming, compaction and decimation), or NaN. */
    lastValue: (label) => (last.has(label) ? last.get(label) : NaN),
    get length() { return t.length; },
    labels: () => [...series.keys(), ...samples.keys()],
    /**
     * {time, series:{label: y[]}, times:{label: t[]}}: one common time base made of the min/max indices of every continuous series (<= maxPoints
     * points per series); a discrete-time series keeps its own instants in `times` (min/max decimated to <= maxPoints samples, never interpolated).
     */
    snapshot() {
      const times = {}, dser = {};
      for (const [k, d] of samples) { const r = minMaxDecimate(d.t, d.y, maxPoints); times[k] = Array.from(r.t); dser[k] = Array.from(r.y); }
      const n = t.length;
      if (n <= maxPoints) return {time: t.slice(), series: {...Object.fromEntries([...series].map(([k, y]) => [k, y.slice()])), ...dser}, times};
      const idx = new Set(), buckets = Math.floor(maxPoints / 2), size = n / buckets;
      for (const y of series.values()) {
        for (let b = 0; b < buckets; b++) {
          const a = Math.floor(b * size), e = Math.min(n, Math.floor((b + 1) * size));
          if (e <= a) continue;
          let imin = a, imax = a;
          for (let i = a + 1; i < e; i++) { if (y[i] < y[imin]) imin = i; if (y[i] > y[imax]) imax = i; }
          idx.add(imin); idx.add(imax);
        }
      }
      const order = [...idx].sort((p, q) => p - q);
      return {time: order.map((i) => t[i]), series: {...Object.fromEntries([...series].map(([k, y]) => [k, order.map((i) => y[i])])), ...dser}, times};
    },
    clear() { t = []; series.clear(); samples.clear(); last.clear(); tLast = -Infinity; },
  };
}

/**
 * What a live buffer holds, in the form of a result: {t, signals} with typed arrays, and the columns `name(1)`, `name(2)`... of a vector together again. Every series ends
 * with its last raw value, which the decimation of the snapshot may leave out.
 */
export function liveSignals(buffer) {
  const snap = buffer.snapshot(), signals = {};
  for (const [label, y] of Object.entries(snap.series)) {
    if (!y.length) continue;
    const last = buffer.lastValue(label), column = Float64Array.from(Number.isFinite(last) && last !== y.at(-1) ? [...y, last] : y), m = /^(.+)\((\d+)\)$/.exec(label);
    if (m) (signals[m[1]] ??= [])[Number(m[2]) - 1] = column; else signals[label] = column;
  }
  return {t: Float64Array.from(snap.time), signals};
}
