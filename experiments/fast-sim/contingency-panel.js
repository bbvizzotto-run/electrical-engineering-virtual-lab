// "Contingências N-1" panel of FastSim (docs/SEP-IEEE33.md): table, ranking and charts of the scenarios solved as an operating point (power flow of SEP regions).
// The numbers come from assets/js/fastsim/sep-contingency.js; this file only draws them. A value that does not exist is shown as "—", never as 0.
import {contingencyTable, contingencyCsv, rankByUnserved, voltageProfile, studyOf} from '../../assets/js/fastsim/sep-contingency.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, kids = []) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
const html = (tag, attrs = {}, kids = []) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) k === 'class' ? (e.className = v) : e.setAttribute(k, v); e.append(...kids); return e; };
const text = (x, y, s, attrs = {}) => svg('text', {x, y, 'font-size': 10, fill: 'currentColor', ...attrs}, [document.createTextNode(s)]);

/** The scale of an axis from 0 (or from `lo`) to a "nice" top. */
export function niceMax(v) { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; }

/** Vertical bars, one per outage, in the order of the scenarios; an unavailable value is a dashed outline at the base. */
function interruptedChart(rows, {width = 520, height = 170, tr, fmt, selected, pick}) {
  const m = {l: 44, r: 8, t: 8, b: 22}, w = width - m.l - m.r, h = height - m.t - m.b, max = niceMax(Math.max(0, ...rows.map((r) => r.unservedP ?? 0)));
  const g = svg('svg', {viewBox: `0 0 ${width} ${height}`, class: 'fs-n1-chart', role: 'img', 'aria-label': tr('n1.chartInterrupted')});
  for (const k of [0, .5, 1]) { const y = m.t + h * (1 - k); g.append(svg('line', {x1: m.l, x2: width - m.r, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': .15}), text(m.l - 4, y + 3, fmt(max * k, 0), {'text-anchor': 'end'})); }
  g.append(text(8, 10, 'kW', {'text-anchor': 'start', 'font-size': 9}));
  const bw = w / Math.max(1, rows.length);
  rows.forEach((r, i) => {
    const x = m.l + i * bw + bw * .12, bar = r.unservedP === null ? svg('rect', {x, y: m.t + h - 6, width: bw * .76, height: 6, fill: 'none', stroke: 'currentColor', 'stroke-dasharray': '2 2'})
      : svg('rect', {x, y: m.t + h * (1 - r.unservedP / max), width: bw * .76, height: Math.max(0, h * r.unservedP / max), fill: r.name === selected ? 'var(--fs-th,#d9531e)' : 'var(--fs-e,#1264a2)'});
    bar.append(svg('title', {}, [document.createTextNode(`${r.label}: ${r.unservedP === null ? tr('n1.na') : fmt(r.unservedP, 1) + ' kW'}`)]));
    bar.style.cursor = 'pointer'; bar.addEventListener('click', () => pick(r.name)); g.append(bar);
  });
  g.append(svg('line', {x1: m.l, x2: width - m.r, y1: m.t + h, y2: m.t + h, stroke: 'currentColor'}));
  return g;
}

/** Horizontal bars, outages by interrupted power, the largest first. */
function rankingChart(ranked, {width = 520, tr, fmt, selected, pick}) {
  const row = 16, m = {l: 92, r: 56, t: 4, b: 4}, height = m.t + m.b + row * Math.max(1, ranked.length), max = niceMax(Math.max(0, ...ranked.map((r) => r.unservedP ?? 0)));
  const g = svg('svg', {viewBox: `0 0 ${width} ${height}`, class: 'fs-n1-chart', role: 'img', 'aria-label': tr('n1.chartRanking')});
  ranked.forEach((r, i) => {
    const y = m.t + i * row, len = r.unservedP === null ? 0 : (width - m.l - m.r) * r.unservedP / max;
    const bar = svg('rect', {x: m.l, y: y + 2, width: len, height: row - 5, fill: r.name === selected ? 'var(--fs-th,#d9531e)' : 'var(--fs-e,#1264a2)'});
    bar.style.cursor = 'pointer'; bar.addEventListener('click', () => pick(r.name));
    g.append(text(m.l - 5, y + 11, r.label, {'text-anchor': 'end'}), bar, text(m.l + len + 4, y + 11, r.unservedP === null ? '—' : fmt(r.unservedP, 0) + ' kW'));
  });
  return g;
}

/** Voltage of the energized buses of the base case and of the selected one; a de-energized bus breaks the line (no value, not zero). */
function profileChart(base, chosen, {width = 520, height = 190, tr, fmt}) {
  const m = {l: 44, r: 8, t: 8, b: 22}, w = width - m.l - m.r, h = height - m.t - m.b;
  const g = svg('svg', {viewBox: `0 0 ${width} ${height}`, class: 'fs-n1-chart', role: 'img', 'aria-label': tr('n1.chartProfile')});
  const all = [...base, ...chosen].map((p) => p.pu).filter((v) => v !== null), lo = Math.min(0.9, ...all) - .005, hi = Math.max(1, ...all) + .005, n = Math.max(base.length, chosen.length, 2);
  const X = (i) => m.l + w * i / (n - 1), Y = (v) => m.t + h * (1 - (v - lo) / (hi - lo));
  for (let k = 0; k <= 2; k++) { const v = lo + (hi - lo) * k / 2, y = Y(v); g.append(svg('line', {x1: m.l, x2: width - m.r, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': .15}), text(m.l - 4, y + 3, fmt(v, 3), {'text-anchor': 'end'})); }
  g.append(text(8, 10, 'pu', {'font-size': 9}));
  const line = (profile, color, dash) => {
    let d = '', pen = false;
    profile.forEach((p, i) => { if (p.pu === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.pu).toFixed(1)} `; pen = true; });
    const path = svg('path', {d, fill: 'none', stroke: color, 'stroke-width': 1.8, ...(dash ? {'stroke-dasharray': '5 3'} : {})});
    const dots = profile.map((p, i) => (p.pu === null ? null : svg('circle', {cx: X(i), cy: Y(p.pu), r: 1.8, fill: color}, [svg('title', {}, [document.createTextNode(`${p.label}: ${fmt(p.pu, 4)} pu`)])]))).filter(Boolean);
    g.append(path, ...dots);
  };
  line(base, 'var(--fs-sig,#5b6d79)', true); line(chosen, 'var(--fs-th,#d9531e)', false);
  g.append(svg('line', {x1: m.l, x2: width - m.r, y1: m.t + h, y2: m.t + h, stroke: 'currentColor'}));
  const labels = chosen.length ? chosen : base, step = Math.max(1, Math.ceil(labels.length / 12));
  labels.forEach((p, i) => { if (i % step === 0) g.append(text(X(i), height - 8, p.label.replace(/^[A-Za-z]+/, ''), {'text-anchor': 'middle', 'font-size': 9})); });
  return g;
}

/**
 * createContingencyPanel({box, body, tr, lang, entries, download}): `box` is the <details>, `entries()` gives [{name, label, open, failed, results, ms}] of the scenarios run
 * as operating point (the flow of each region; see studyOf in sep-contingency.js for what counts as a contingency study), `download(name, mime, text)` saves a file. `refresh()` redraws when the box is open.
 */
export function createContingencyPanel({box, body, tr, lang, entries, download}) {
  let picked = null, region = null;
  const fmtOf = () => { const l = lang(); return (v, d) => (v === null || v === undefined ? '—' : new Intl.NumberFormat(l, {minimumFractionDigits: d, maximumFractionDigits: d}).format(v)); };
  function data() {
    const study = studyOf(entries(), region);
    if (!study) return null;
    region = study.region;
    const rows = contingencyTable(study.entries, study.reference);
    return {rows, reference: study.reference, study, byName: new Map(study.entries.map((e) => [e.name, e]))};
  }
  function refresh() {
    const d = data(); box.hidden = !d; if (!d || !box.open) return;
    const fmt = fmtOf(), {rows, reference, byName, study} = d, ranked = rankByUnserved(rows), outages = rows.filter((r) => !r.base);
    if (!picked || !rows.some((r) => r.name === picked && !r.base)) picked = (ranked[0] ?? outages[0] ?? rows[0]).name;
    const pick = (name) => { picked = name; refresh(); };
    const tbl = html('table', {class: 'fs-n1-table'}, [html('thead', {}, [html('tr', {}, ['scenario', 'open', 'energized', 'P', 'Q', 'vmin', 'vmax', 'loss', 'ms'].map((k) => html('th', {scope: 'col'}, [document.createTextNode(tr('n1.col.' + k))])))]),
      html('tbody', {}, rows.map((r) => {
        const tr1 = html('tr', {...(r.name === picked ? {'aria-selected': 'true'} : {}), tabindex: 0}, [r.label, r.open.join(', ') || '—', r.energized === null ? '—' : `${r.energized}/${r.buses}`, fmt(r.unservedP, 1), fmt(r.unservedQ, 1), fmt(r.vmin, 4), fmt(r.vmax, 4), fmt(r.lossP, 2), fmt(r.ms, 0)]
          .map((c, i) => html('td', i > 2 ? {class: 'fs-n1-num'} : {}, [document.createTextNode(String(c))])));
        tr1.addEventListener('click', () => pick(r.name)); tr1.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(r.name); } });
        return tr1;
      }))]);
    const select = html('select', {'aria-label': tr('n1.selectCase')}, outages.map((r) => { const o = html('option', {value: r.name}, [document.createTextNode(r.label)]); o.selected = r.name === picked; return o; }));
    select.addEventListener('change', () => pick(select.value));
    const csv = html('button', {type: 'button', class: 'ce-btn'}, [document.createTextNode(tr('n1.csv'))]);
    csv.addEventListener('click', () => download('contingencias-n1.csv', 'text/csv', contingencyCsv(rows)));
    const json = html('button', {type: 'button', class: 'ce-btn'}, [document.createTextNode(tr('n1.json'))]);
    json.addEventListener('click', () => download('contingencias-n1.json', 'application/json', JSON.stringify({reference, rows, ranking: ranked.map((r) => r.name), voltages_pu: Object.fromEntries(rows.map((r) => [r.name, voltageProfile(byName.get(r.name).result).map((p) => ({bus: p.label, pu: p.pu}))]))}, null, 2)));
    const opts = {tr, fmt, selected: picked, pick}, prof = (name) => voltageProfile(byName.get(name)?.result);
    const fig = (title, node) => html('figure', {class: 'fs-n1-fig'}, [html('figcaption', {}, [document.createTextNode(title)]), node]);
    body.replaceChildren(
      html('p', {class: 'fs-none'}, [document.createTextNode(tr('n1.note', {base: rows.find((r) => r.base)?.label ?? reference}))]),
      ...(study.regions.length > 1 ? [regionPick(study)] : []),
      ...(study.referenceSolved ? [] : [html('p', {class: 'fs-none'}, [document.createTextNode(tr('n1.noBase', {base: rows[0] ? study.reference : ''}))])]),
      ...(study.changedValues.length ? [html('p', {class: 'fs-none'}, [document.createTextNode(tr('n1.changed', {names: study.changedValues.join(', ')}))])] : []),
      ...(study.excluded.length ? [html('p', {class: 'fs-none'}, [document.createTextNode(tr('n1.excluded', {n: study.excluded.length, names: study.excluded.join(', ')}))])] : []),
      html('div', {class: 'fs-n1-actions'}, [csv, json]),
      html('div', {class: 'fs-n1-scroll', tabindex: 0, role: 'region', 'aria-label': tr('n1.table')}, [tbl]),
      fig(tr('n1.chartInterrupted'), interruptedChart(outages, opts)),
      fig(tr('n1.chartRanking'), html('div', {class: 'fs-n1-scroll fs-n1-rank'}, [rankingChart(ranked, opts)])),
      html('label', {class: 'fs-n1-pick'}, [document.createTextNode(tr('n1.selectCase') + ' '), select]),
      fig(`${tr('n1.chartProfile')} (${tr('n1.baseDashed')}; ${tr('n1.selectedSolid')})`, profileChart(prof(reference), prof(picked), opts)),
    );
  }
  function regionPick(study) {
    const sel = html('select', {'aria-label': tr('n1.region')}, study.regions.map((id) => { const o = html('option', {value: id}, [document.createTextNode(id)]); o.selected = id === study.region; return o; }));
    sel.addEventListener('change', () => { region = sel.value; picked = null; refresh(); });
    return html('label', {class: 'fs-n1-pick'}, [document.createTextNode(tr('n1.region') + ' '), sel]);
  }
  box.addEventListener('toggle', refresh);
  return {refresh};
}
