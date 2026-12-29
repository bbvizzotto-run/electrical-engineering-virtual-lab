// Oscilloscopes of a FastSim run: ties the pure acquisition of the shared widgets (editor/widgets/acquisition.js) to the signals of the engine. No DOM.
// Each one reads its signals at EVERY effective step (engine.js, `taps`) and never writes: a run with instruments gives the same numbers as one without.
// `specs`: [{id, signals: [name, ...], xy?: true (two scalar signals drawn one against the other), ext?: name, settings: {window, depth, savePeriod, position, mode, edge, level, holdoff, source, maxSamples, maxBytes}}]
// or a function (widgets of the model, with their parameters evaluated) => specs, such as `scopeInstruments` of editor/domains/fastsim-widgets.js.
// The names are the recorded ones (a probe, a widget: its component id); a vector signal gives one channel per element, `name(1)`, `name(2)`...
import { createAcquisition } from '../editor/widgets/acquisition.js?v=1.1.183';
import { minMaxDecimate, reducePath } from '../editor/widgets/trace.js?v=1.1.183';

/** Buffers of raw rows {t, y: [...]}, to transfer them to the page without a copy. */
export const rowsBuffers = (rows) => (rows ? [rows.t.buffer, ...rows.y.map((a) => a.buffer)] : []);

/** The same for what an instrument keeps, {stored, capture}. */
export const keptBuffers = (kept) => (kept ? [...rowsBuffers(kept.stored), ...rowsBuffers(kept.capture)] : []);

export function createInstruments(specs, { maxPoints = 1200 } = {}) {
  const list = new Map();
  /** What a screen draws: per channel its own decimated {t, y} (each bucket keeps its minimum and maximum). The raw rows are not touched. */
  const traces = (rows) => rows.y.map((y) => { const d = minMaxDecimate(rows.t, y, maxPoints); return { t: Float64Array.from(d.t), y: Float64Array.from(d.y) }; });
  /** The same for an XY screen: both channels at the same instants, chosen along the path (reducePath). */
  const pairs = (rows) => { const at = reducePath(rows.y[0], rows.y[1], maxPoints), pick = (a) => Float64Array.from(at, (i) => a[i]), t = pick(rows.t); return rows.y.map((y) => ({ t, y: pick(y) })); };
  const rawCapture = (c) => { const { n, t0, t1, trigger, partial, t, y } = c; return { n, t0, t1, trigger, partial, t: t.slice(), y: y.map((a) => a.slice()) }; };   // a copy: the buffers are transferred
  const keep = (i) => ({ channels: i.channels, stored: i.q.stored(), capture: i.q.capture ? rawCapture(i.q.capture) : null, memory: i.q.memory });
  return {
    /** Finds the signals in the records of the compiled model and gives the taps of the engine. Throws when a signal is not there or is complex. */
    bind(records, widgets = []) {
      const find = (id, name) => {
        const r = records.find((x) => x.names.includes(name));
        if (!r) throw new Error(`fastsim: osciloscópio ${id}: o sinal '${name}' não é gravado neste modelo`);
        if (r.dtype === 'complex') throw new Error(`fastsim: osciloscópio ${id}: o sinal '${name}' é complexo`);
        return r;
      };
      return (typeof specs === 'function' ? specs(widgets) : specs).map((s) => {
        const reads = [], channels = [];
        for (const name of s.signals) { const r = find(s.id, name); for (let j = 0; j < r.width; j++) { reads.push([r.sig, j]); channels.push(r.width === 1 ? name : `${name}(${j + 1})`); } }
        if (s.xy && !(s.signals.length === 2 && reads.length === 2)) throw new Error(`fastsim: osciloscópio XY ${s.id}: x e y devem ser sinais escalares`);
        const ext = s.ext === undefined ? null : find(s.id, s.ext).sig;
        let q;
        try { q = createAcquisition({ ...s.settings, channels: channels.length }); } catch (e) { throw new Error(`fastsim: osciloscópio ${s.id}: ${e.message}`); }
        list.set(s.id, { q, channels, sent: 0, draw: s.xy ? pairs : traces });
        const row = new Float64Array(reads.length);
        return (t, sigs) => { for (let i = 0; i < reads.length; i++) row[i] = sigs[reads[i][0]][reads[i][1]]; q.step(t, row, ext === null ? NaN : sigs[ext][0]); };
      });
    },
    /**
     * State of every instrument for the page: {id, channels, state, memory, capture?, rolling?}. `capture` comes only when it is a new one; until the first one closes,
     * and always without a trigger (`free`), `rolling` has the last window of the buffer, so a slow window does not leave the screen empty.
     * `last` gives the capture again even when it was sent: at Stop the page may not have read the report that carried it.
     */
    report({ last = false } = {}) {
      return [...list].map(([id, i]) => {
        const c = i.q.capture, out = { id, channels: i.channels, state: i.q.state, memory: i.q.memory };
        if (i.q.settings.mode !== 'free' && c && (last || c.n !== i.sent)) { i.sent = c.n; out.capture = { n: c.n, t0: c.t0, t1: c.t1, trigger: c.trigger, partial: c.partial, traces: i.draw(c) }; }
        else if (!c || i.q.settings.mode === 'free') { const w = i.q.latest(); out.rolling = { t0: i.q.memory.to - i.q.settings.window, t1: i.q.memory.to, traces: i.draw(w) }; }
        return out;
      });
    },
    /** A command of the page: 'arm', 'configure' (settings), 'stored' (all the raw rows kept), 'capture' (the raw rows of the last capture) or 'all' (`data`, as in all()). {ok} | {rows, channels} | {data} | {error}. */
    control(id, action, settings) {
      const i = list.get(id);
      if (!i) return { error: 'unknown-instrument' };
      if (action === 'arm') { i.q.arm(); return { ok: true }; }
      if (action === 'configure') { const e = i.q.configure(settings ?? {}); return e ? { error: 'settings', ...e } : { ok: true }; }
      if (action === 'stored') return { channels: i.channels, rows: i.q.stored() };
      if (action === 'capture') return { channels: i.channels, rows: i.q.capture ? rawCapture(i.q.capture) : null };
      if (action === 'all') return { data: keep(i) };
      return { error: 'unknown-action' };
    },
    /** At the end of the run, the raw rows of every instrument: {id: {channels, stored, capture, memory}}. */
    all() { return Object.fromEntries([...list].map(([id, i]) => [id, keep(i)])); },
  };
}
