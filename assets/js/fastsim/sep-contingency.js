// Contingency study over the algebraic power flow of SEP regions (docs/SEP-IEEE33.md): turns the per-scenario results of
// `solveRegionFlow` (sep-flow.js) into one comparable row per scenario, a ranking and a CSV. Pure: no DOM, no files, and no second
// power-flow engine; the page (experiments/fast-sim/contingency-panel.js), the Node report (scripts/ieee33-contingencies.mjs) and the
// EEVL Scripts example all read the same numbers.
//
// A value that does not exist is `null`, never zero: a scenario whose flow failed has no voltage, and a case with no energized bus has no V min/max.
// Interrupted power is power, in kW and kvar, not energy: there is no duration here.
import { isOff, offId } from './scenarios.js';

const finite = (x) => (Number.isFinite(x) ? x : null);

/** The ids a scenario takes out of the simulation that the reference scenario keeps: `scenario.values` as `unfold` gives them (scenarios.js). */
export function openedBy(scenario, reference = null) {
  const off = (s) => new Set(Object.entries(s?.values ?? {}).filter(([k, v]) => isOff(k) && v).map(([k]) => offId(k)));
  const was = off(reference);
  return [...off(scenario)].filter((id) => !was.has(id)).sort();
}

/**
 * One row for one region result. `baseline`: {P, Q} in W and var, the load served in the reference case (null when there is none); what is not served
 * is `baseline - served`. Voltage in per unit of each bus's own nominal, among the energized buses only.
 */
export function summarizeFlow(result, baseline = null) {
  if (!result?.ok) return { ok: false, converged: false, buses: result?.buses?.length ?? null, energized: null, deenergized: null, servedP: null, servedQ: null, unservedP: null, unservedQ: null, vmin: null, vmax: null, lossP: null, iterations: finite(result?.iterations) };
  const buses = result.buses ?? [], live = buses.filter((b) => b.live && Number.isFinite(b.V) && b.Vnom > 0), pu = live.map((b) => b.V / b.Vnom);
  const served = result.totals?.load ?? null, kW = (w) => (finite(w) === null ? null : w / 1000);
  const servedP = kW(served?.P), servedQ = kW(served?.Q);
  return {
    ok: true, converged: true, buses: buses.length, energized: live.length, deenergized: buses.length - live.length,
    servedP, servedQ,
    unservedP: servedP === null || !baseline ? null : kW(baseline.P) - servedP, unservedQ: servedQ === null || !baseline ? null : kW(baseline.Q) - servedQ,
    vmin: pu.length ? Math.min(...pu) : null, vmax: pu.length ? Math.max(...pu) : null,
    lossP: kW(result.totals?.loss?.P), iterations: finite(result.iterations),
  };
}

/**
 * The table of a study. `entries`: [{name, label, open: [component ids], result (a region result, or null when the scenario failed or was not run), ms?}];
 * `reference`: the name of the entry that is the base case (the first one when omitted). The baseline load is the one served in that case, so a base
 * case that itself fails leaves every "unserved" value unavailable.
 */
export function contingencyTable(entries, reference = entries[0]?.name) {
  const base = entries.find((e) => e.name === reference), b = base?.result?.ok ? base.result.totals?.load : null;
  const baseline = b && Number.isFinite(b.P) && Number.isFinite(b.Q) ? { P: b.P, Q: b.Q } : null;
  return entries.map((e) => ({ name: e.name, label: e.label ?? e.name, open: e.open ?? [], base: e.name === reference, ms: finite(e.ms), ...summarizeFlow(e.result, baseline) }));
}

/** The outages (not the base case) by interrupted active power, largest first; the ones without a value go last, in the order they came. */
export function rankByUnserved(rows) {
  const out = rows.filter((r) => !r.base);
  return [...out.filter((r) => r.unservedP !== null)].sort((a, b) => b.unservedP - a.unservedP || (a.name < b.name ? -1 : 1)).concat(out.filter((r) => r.unservedP === null));
}

const LABEL = /^(.*?)(\d+)$/;
/** The voltage profile of a result: [{label, pu}] (pu null when the bus is de-energized), by the number at the end of the bus's first pin when all have one. */
export function voltageProfile(result) {
  const list = (result?.buses ?? []).map((b) => ({ label: String(b.pins?.[0] ?? b.id).split('.')[0], pu: b.live && Number.isFinite(b.V) && b.Vnom > 0 ? b.V / b.Vnom : null }));
  if (!list.length || !list.every((x) => LABEL.test(x.label))) return list;
  const num = (x) => Number(x.label.match(LABEL)[2]);
  return list.map((x, i) => [x, i]).sort(([a, i], [b, j]) => num(a) - num(b) || i - j).map(([x]) => x);
}

export const CSV_COLUMNS = Object.freeze([
  ['scenario', (r) => r.name], ['label', (r) => r.label], ['open', (r) => r.open.join(' ')], ['converged', (r) => r.converged],
  ['buses', (r) => r.buses], ['buses_energized', (r) => r.energized], ['buses_deenergized', (r) => r.deenergized],
  ['P_served_kW', (r) => r.servedP], ['Q_served_kvar', (r) => r.servedQ], ['P_interrupted_kW', (r) => r.unservedP], ['Q_interrupted_kvar', (r) => r.unservedQ],
  ['Vmin_pu', (r) => r.vmin], ['Vmax_pu', (r) => r.vmax], ['loss_kW', (r) => r.lossP], ['iterations', (r) => r.iterations], ['time_ms', (r) => r.ms],
]);
const cell = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
/** CSV with a header; an unavailable value is an empty cell, never 0. Voltage and power with full precision (no rounding in the file). */
export function contingencyCsv(rows) {
  return [CSV_COLUMNS.map(([name]) => name).join(','), ...rows.map((r) => CSV_COLUMNS.map(([, get]) => cell(get(r))).join(','))].join('\n') + '\n';
}
