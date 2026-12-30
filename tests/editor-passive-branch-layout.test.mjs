// The series / parallel candidate in the layout of a FastSim netlist (profile `branches`, docs/VISUAL-EDITOR.md "Série e paralelo"): it competes with the drawing that
// won, only for a fresh drawing, and replaces it only when it adds no defect and is strictly better by the same measures. The netlist never changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { computeNets, fromJSON } from '../assets/js/editor/document.js';
import { compareLayoutQuality } from '../assets/js/editor/auto-layout.js';
import { findPassiveBranches } from '../assets/js/editor/routing-topology.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { evlmView, parseEvlmModel } from '../assets/js/evlm/fastsim-view.js';
import { printEvlmModel } from './helpers/fastsim-examples.mjs';

const reg = createFastSimRegistry({});
const c = (id, type, ports, params = {}) => ({ id, type, params, ports });
const TYPES = ['resistor', 'inductor', 'capacitor'];
/** Source across two to four RLC branches of one to three parts each (same circuit for the same k), closed on ground directly or through R9. */
function circuit(k) {
  let s = (7 + 0) >>> 0; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  let comps;
  for (let i = 0; i <= k; i++) {
    comps = [c('V1', 'vdc', { p: 'a', n: 'gnd' })]; let id = 1;
    const nb = 2 + Math.floor(rnd() * 3), mid = rnd() < 0.5 ? 'z' : 'gnd';
    for (let b = 0; b < nb; b++) {
      const len = 1 + Math.floor(rnd() * 3); let prev = 'a';
      for (let j = 0; j < len; j++) { const next = j === len - 1 ? mid : `n${b}_${j}`; comps.push(c(`P${id++}`, TYPES[Math.floor(rnd() * 3)], { p: prev, n: next })); prev = next; }
    }
    if (mid === 'z') comps.push(c('R9', 'resistor', { p: 'z', n: 'gnd' }));
    comps.push(c('G1', 'ground', { p: 'gnd' }));
  }
  return { components: comps };
}
const draw = (netlist, extra = {}) => buildDiagram({ model: { netlist }, ...extra });
const nets = (diagram) => computeNets(fromJSON(diagram, reg).state, reg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).filter((x) => /^(V|P|R)\d/.test(x)).sort().join(' ')).filter((x) => x.includes(' ')).sort();
const K = Array.from({ length: 60 }, (_, i) => i);

test('the candidate never makes the drawing worse: same nets, no new defect, quality never behind the drawing without it', () => {
  let wins = 0;
  for (const k of K) {
    const netlist = circuit(k), withIt = draw(netlist), without = draw(netlist, { branches: false });
    assert.equal(without.stats.branchTrial, undefined, 'without the candidate there is no trial');
    assert.deepEqual(nets(withIt.diagram), nets(without.diagram), `circuit ${k}: the same nets`);
    assert.ok(compareLayoutQuality(withIt.stats.quality, without.stats.quality) <= 0, `circuit ${k}: quality is never behind`);
    withIt.stats.defects.forEach((v, i) => assert.ok(v <= without.stats.defects[i], `circuit ${k}: defect ${i} does not grow`));
    assert.deepEqual(withIt.diagnostics.filter((d) => d.severity === 'error'), without.diagnostics.filter((d) => d.severity === 'error'), `circuit ${k}: no new error`);
    if (withIt.stats.branchTrial?.selected) { wins++; assert.ok(compareLayoutQuality(withIt.stats.quality, without.stats.quality) < 0, `circuit ${k}: chosen only when strictly better`); }
    else assert.deepEqual(withIt.diagram, without.diagram, `circuit ${k}: not chosen, the drawing is the one without it`);
  }
  assert.ok(wins >= 1, 'the candidate does win on some circuits');
});

test('a chosen drawing puts every recognized branch on one row by its pins, parallel branches on rows of their own, and is the same on every run', () => {
  const k = K.find((i) => draw(circuit(i)).stats.branchTrial?.selected);
  assert.notEqual(k, undefined);
  const netlist = circuit(k), a = draw(netlist), b = draw(structuredClone(netlist));
  assert.deepEqual(a.diagram, b.diagram); assert.deepEqual(a.stats.quality, b.stats.quality);
  assert.ok(a.stats.branchParts >= 3);
  const doc = fromJSON(a.diagram, reg), state = doc.state, nodeOf = new Map(), up = new Map();
  const find = (x) => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x))); x = up.get(x); } return x; };
  const union = (x, y) => { for (const v of [x, y]) if (!up.has(v)) up.set(v, v); up.set(find(x), find(y)); };
  const named = new Map();   // the pieces of a net joined only by labels are one net: their labels carry the same name
  for (const n of computeNets(state, reg)) for (const p of n.ports) {
    union(n.id, n.id); nodeOf.set(`${p.componentId}.${p.portId}`, n.id);
    const comp = state.components.find((x) => x.id === p.componentId), d = reg.getType(comp.type);
    if (d.netLabel) { const key = `label:${comp.params[d.netLabel.param]}`; if (named.has(key)) union(named.get(key), n.id); else named.set(key, n.id); }
  }
  for (const [key, id] of nodeOf) nodeOf.set(key, find(id));
  const parts = state.components.filter((x) => !reg.getType(x.type).netLabel && !/ground/.test(x.type)).map((x) => ({id: x.id, type: x.type, ports: Object.fromEntries(doc.ports(x.id).map((p) => [p.id, nodeOf.get(`${x.id}.${p.id}`)]))}));
  const ground = state.components.filter((x) => reg.getType(x.type).netLabel === undefined && /ground/.test(x.type)).flatMap((x) => doc.ports(x.id).map((p) => nodeOf.get(`${x.id}.${p.id}`)));
  const groups = findPassiveBranches(parts, ground), y = (step, port) => doc.ports(step.id).find((p) => p.id === port).position.y;
  assert.ok(groups.length >= 1);
  let checked = 0;
  for (const g of groups) {
    const rows = g.branches.map((br) => new Set(br.flatMap((st) => [y(st, st.fromPort), y(st, st.toPort)])));
    if (rows.every((r) => r.size === 1)) { checked++; assert.equal(new Set(rows.map((r) => [...r][0])).size, g.branches.length, 'parallel branches are on rows of their own'); }
  }
  assert.ok(checked >= 1, 'at least one recognized group was drawn on rows');
});

test('explicit positions and a previous drawing never meet the candidate', () => {
  const k = K.find((i) => draw(circuit(i)).stats.branchTrial?.selected), netlist = circuit(k), first = draw(netlist);
  const layout = Object.fromEntries(first.diagram.components.filter((x) => !/^(G|GND)/.test(x.id) && netlist.components.some((n) => n.id === x.id)).map((x) => [x.id, { ...x.position, rot: x.rotation }]));
  const placed = buildDiagram({ model: { netlist, layout } });
  assert.equal(placed.stats.branchTrial, undefined, 'positions given: no trial');
  const again = buildDiagram({ model: { netlist }, previous: first.diagram });
  assert.equal(again.stats.branchTrial, undefined, 'a previous drawing: no trial');
  assert.deepEqual(again.diagram.components.map((x) => [x.id, x.position, x.rotation]), first.diagram.components.map((x) => [x.id, x.position, x.rotation]), 'the drawing is kept');
});

test('text to Canvas to text: the drawing written in the text opens as the same drawing, with the same nets', () => {
  const k = K.find((i) => draw(circuit(i)).stats.branchTrial?.selected), netlist = circuit(k);
  const text = `evlm 1\nmodel ramos\n  netlist\n${netlist.components.map((x) => `    ${x.id} = ${x.type}(${Object.entries(x.ports).map(([p, n]) => `${p}=${n}`).join(', ')}${x.type === 'vdc' ? ', V=10' : x.type === 'resistor' ? ', R=100' : x.type === 'inductor' ? ', L=1e-3' : x.type === 'capacitor' ? ', C=1e-6' : ''})`).join('\n')}\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\nend\n`;
  const v1 = evlmView(text); assert.ok(v1.model?.diagram, JSON.stringify(v1.problems ?? v1.layout));
  const saved = printEvlmModel(v1.model).text, v2 = evlmView(saved);
  assert.ok(v2.model?.diagram);
  const pos = (v) => v.model.diagram.components.map((x) => [x.id, x.position.x, x.position.y, x.rotation]).sort();
  assert.deepEqual(pos(v2), pos(v1), 'the positions are written and read back');
  assert.deepEqual(nets(v2.model.diagram), nets(v1.model.diagram));
  const parsed = parseEvlmModel(saved);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.errors)); assert.ok(parsed.model?.netlist, 'the saved text has a netlist');
  const partition = (list) => { const byNet = new Map(); for (const x of list) if (x.type !== 'ground') for (const [p, n] of Object.entries(x.ports)) byNet.set(n, [...(byNet.get(n) ?? []), `${x.id}.${p}`]); return [...byNet.values()].map((v) => v.sort().join(' ')).sort(); };
  assert.deepEqual(parsed.model.netlist.components.filter((x) => x.type !== 'ground').map((x) => [x.id, x.type]).sort(), netlist.components.filter((x) => x.type !== 'ground').map((x) => [x.id, x.type]).sort(), 'the parts and types of the saved text are those of the original');
  assert.deepEqual(partition(parsed.model.netlist.components).filter((n) => n.includes(' ')), partition(netlist.components).filter((n) => n.includes(' ')), 'the connections are the same (the names of the nets are free)');
  const parts = (v) => v.model.diagram.components.filter((x) => /^P\d/.test(x.id)).map((x) => [x.id, x.type, JSON.stringify(x.params)]).sort();
  assert.deepEqual(parts(v2), parts(v1), 'and so are the parameters');
});

test('directed circuits (LC and LCL ladders, a tap, named nets, a mixed circuit): the candidate keeps the nets, adds no defect and keeps explicit positions', () => {
  const cases = {
    'LC': [c('V1', 'vdc', {p: 'a', n: 'gnd'}), c('L1', 'inductor', {p: 'a', n: 'o'}), c('C1', 'capacitor', {p: 'o', n: 'gnd'}), c('R1', 'resistor', {p: 'o', n: 'gnd'})],
    'LCL': [c('V1', 'vdc', {p: 'a', n: 'gnd'}), c('L1', 'inductor', {p: 'a', n: 'm'}), c('C1', 'capacitor', {p: 'm', n: 'gnd'}), c('L2', 'inductor', {p: 'm', n: 'o'}), c('R1', 'resistor', {p: 'o', n: 'gnd'})],
    'tap': [c('V1', 'vdc', {p: 'a', n: 'gnd'}), c('R1', 'resistor', {p: 'a', n: 'm'}), c('L1', 'inductor', {p: 'm', n: 'z'}), c('R2', 'resistor', {p: 'a', n: 'z'}), c('C1', 'capacitor', {p: 'm', n: 'gnd'}), c('R3', 'resistor', {p: 'z', n: 'gnd'})],
    'named nets': [c('V1', 'vdc', {p: 'vin', n: 'gnd'}), c('R1', 'resistor', {p: 'vin', n: 'vmid'}), c('L1', 'inductor', {p: 'vmid', n: 'vout'}), c('R2', 'resistor', {p: 'vin', n: 'vout'}), c('R3', 'resistor', {p: 'vout', n: 'gnd'})],
    'mixed': [c('V1', 'vdc', {p: 'a', n: 'gnd'}), c('R1', 'resistor', {p: 'a', n: 'm'}), c('L1', 'inductor', {p: 'm', n: 'z'}), c('R2', 'resistor', {p: 'a', n: 'z'}), c('R3', 'resistor', {p: 'z', n: 'gnd'}), c('VM', 'voltmeter', {p: 'z', n: 'gnd', v: 'vz'}), c('G', 'gain', {u: 'vz', y: 'y1'}), c('J1', 'inertia', {p: 's'}), c('J2', 'inertia', {p: 's'})],
  };
  for (const [name, comps] of Object.entries(cases)) {
    const netlist = {components: [...comps, c('G1', 'ground', {p: 'gnd'})]}, withIt = draw(netlist), without = draw(netlist, {branches: false});
    assert.deepEqual(nets(withIt.diagram), nets(without.diagram), `${name}: the same nets`);
    assert.ok(compareLayoutQuality(withIt.stats.quality, without.stats.quality) <= 0, `${name}: quality never behind`);
    withIt.stats.defects.forEach((v, i) => assert.ok(v <= without.stats.defects[i], `${name}: defect ${i} does not grow`));
    assert.equal(withIt.stats.namesLost ?? 0, without.stats.namesLost ?? 0, `${name}: no name lost that was not lost`);
    assert.deepEqual(draw(netlist).diagram, withIt.diagram, `${name}: deterministic`);
    // explicit positions: the drawing is the one of those positions, with or without the candidate
    const layout = Object.fromEntries(withIt.diagram.components.filter((x) => netlist.components.some((n) => n.id === x.id)).map((x) => [x.id, {...x.position, rot: x.rotation}]));
    const fixed = buildDiagram({model: {netlist, layout}}), fixedOff = buildDiagram({model: {netlist, layout}, branches: false});
    assert.equal(fixed.stats.branchTrial, undefined, `${name}: positions given, no trial`);
    assert.deepEqual(fixed.diagram, fixedOff.diagram, `${name}: positions given, same drawing`);
    for (const x of netlist.components.filter((n) => layout[n.id] && n.type !== 'ground')) assert.deepEqual(fixed.diagram.components.find((q) => q.id === x.id).position, {x: layout[x.id].x, y: layout[x.id].y}, `${name}: ${x.id} stays where it was put`);
  }
});
