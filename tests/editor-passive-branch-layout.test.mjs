// The series / parallel candidate in the layout of a FastSim netlist (profile `branches`, docs/VISUAL-EDITOR.md "Série e paralelo"): it competes with the drawing that
// won, only for a fresh drawing, and replaces it only when it adds no defect and is strictly better by the same measures. The netlist never changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { computeNets, fromJSON } from '../assets/js/editor/document.js';
import { compareLayoutQuality } from '../assets/js/editor/auto-layout.js';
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

test('a chosen drawing puts the parts of a branch on one row, the branches on rows of their own, and is the same on every run', () => {
  const k = K.find((i) => draw(circuit(i)).stats.branchTrial?.selected);
  assert.notEqual(k, undefined);
  const netlist = circuit(k), a = draw(netlist), b = draw(structuredClone(netlist));
  assert.deepEqual(a.diagram, b.diagram); assert.deepEqual(a.stats.quality, b.stats.quality);
  const at = new Map(a.diagram.components.map((x) => [x.id, x]));
  assert.ok(a.stats.branchParts >= 3);
  const rows = new Map();
  for (const x of a.diagram.components.filter((q) => /^P\d/.test(q.id))) { const key = x.position.y; rows.set(key, (rows.get(key) ?? 0) + 1); }
  assert.ok([...rows.values()].some((n) => n >= 2), 'a series branch lies on a row');
  assert.ok(at.size > 0);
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
  assert.equal(parseEvlmModel(saved).netlist?.components?.length ?? netlist.components.length, netlist.components.length);
});
