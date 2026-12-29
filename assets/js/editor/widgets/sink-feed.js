// Run state of a visualization widget (display, LED, gauge, bar, scope) from the series a run recorded under its name. Pure, no DOM, no engine:
// `series` is {t: number[], y: number[]} (the recording of the signal, or its live snapshot). The value is the LAST finite sample.

/** Last finite value of a series, or NaN when there is none. */
export function lastFinite(y) {
  for (let i = (y?.length ?? 0) - 1; i >= 0; i--) if (Number.isFinite(y[i])) return y[i];
  return NaN;
}
/** State of a sink widget given the series of its signal: {value} for the ones that show one number, {value, series} for the scope. A missing series gives NaN (drawn as "—"). */
export function sinkState(type, series) {
  const value = lastFinite(series?.y);
  return type === 'scope' ? {value, series: series && series.t ? {t: series.t, y: series.y} : null} : {value};
}

/** Series {t, y} of a signal in a live snapshot (live-buffer.js `snapshot()`): a discrete-time signal has its own instants, the others share `time`. null when absent. */
export function seriesFromSnapshot(snap, name) {
  const y = snap?.series?.[name];
  return y ? {t: snap.times?.[name] ?? snap.time, y} : null;
}
/** Series {t, y} of a signal in a finished run (`result.signals`, `result.t`, `result.times`). null when it was not recorded. */
export function seriesFromResult(result, name) {
  const y = result?.signals?.[name];
  return y ? {t: result.times?.[name] ?? result.t, y} : null;
}
