// Geometry drawing of an editor document (bodies, wires by class, labels) as SVG, for before/after comparisons in docs (stage B3 of docs/BARRAMENTOS-PLANO.md).
// It is NOT the editor's rendering: it shows what the layout produced. Wires: power blue, thermal red, signal grey, mechanical green; the wires of `mark` in orange.
import {wirePaths} from '../assets/js/editor/wire-quality.js';
import {computeNets, componentPorts} from '../assets/js/editor/document.js';
import {portClass} from '../assets/js/editor/auto-layout.js';
import {bodyOf} from '../tests/helpers/editor-finish-fixtures.mjs';

const COLOR = {power: '#1d4f91', thermal: '#c0392b', signal: '#888', mechanical: '#2e8b57'};
/** SVG string of a state (`{components, wires, junctions}` as fromJSON gives) in the window [x0,y0,w,h] (default: the whole drawing). */
export function drawStateSvg(state, registry, {title = '', window: win = null, mark = []} = {}) {
  const bodies = state.components.map((c) => { try { return {c, b: bodyOf(c)}; } catch { return null; } }).filter((x) => x && x.b);
  const xs = bodies.flatMap(({b}) => [b.x, b.x + b.w]), ys = bodies.flatMap(({b}) => [b.y, b.y + b.h]);
  const [x0, y0, w, h] = win ?? [Math.min(...xs) - 20, Math.min(...ys) - 20, Math.max(...xs) - Math.min(...xs) + 40, Math.max(...ys) - Math.min(...ys) + 40];
  // class of a wire = the highest class among the ports of its net (mechanical > power > thermal > signal), as the router classifies it
  const ORDER = ['mechanical', 'power', 'thermal', 'signal'], byId = new Map(state.components.map((c) => [c.id, c])), cls = new Map();
  for (const n of computeNets(state, registry)) {
    const ks = n.ports.map((p) => componentPorts(registry, byId.get(p.componentId)).find((q) => q.id === p.portId)).filter((p) => p && p.kind !== 'any').map(portClass);
    const k = ORDER.find((o) => ks.includes(o)) ?? 'signal';
    for (const id of n.wires) cls.set(id, k);
  }
  const classOf = (id) => cls.get(id) ?? 'signal';
  const parts = bodies.map(({c, b}) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#eef3fb" stroke="#7a8aa8"/><text x="${b.x + 2}" y="${b.y + 11}" font-size="10" fill="#334">${c.id}</text>`);
  const mk = new Set(mark);
  const wires = wirePaths(state, registry).map((p) => `<polyline points="${p.pts.map((q) => `${q.x},${q.y}`).join(' ')}" fill="none" stroke="${mk.has(p.id) ? '#e07a10' : COLOR[classOf(p.id)]}" stroke-width="2"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.min(w, 1400)}" height="${Math.round((h + 24) * Math.min(1, 1400 / w))}" viewBox="${x0} ${y0 - 24} ${w} ${h + 24}" font-family="sans-serif"><rect x="${x0}" y="${y0 - 24}" width="${w}" height="${h + 24}" fill="white"/><text x="${x0 + 6}" y="${y0 - 8}" font-size="14" font-weight="bold">${title}</text>${parts.join('')}${wires.join('')}</svg>`;
}
