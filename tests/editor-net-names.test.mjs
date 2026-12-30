// Names of the nets kept apart from the drawing (`netNames`, docs: assets/js/editor/document.js netNamesOf): the net that has the anchor pin has the name, with or without a label.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromJSON, computeNets } from '../assets/js/editor/document.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';

const reg = createFastSimRegistry({});
const part = (id, type, ports, params = {}) => ({ id, type, params, ports });
const model = () => ({ netlist: { components: [part('V1', 'vdc', { p: 'vin', n: '0' }, { V: '10' }), part('R1', 'resistor', { p: 'vin', n: 'vo' }, { R: '1' }), part('R2', 'resistor', { p: 'vo', n: '0' }, { R: '1' }), part('GND1', 'ground', { p: '0' })] },
  layout: { V1: { x: 0, y: 0, rotation: 90 }, R1: { x: 100, y: 0 }, R2: { x: 200, y: 0, rotation: 90 }, GND1: { x: 100, y: 100 } } });

test('a name is anchored at a pin: the net of the pin has it, whatever the label components say', () => {
  const r = buildDiagram({ model: model() });
  const nets = computeNets(fromJSON(r.diagram, reg).state, reg);
  assert.deepEqual([...new Set(nets.flatMap((n) => [...n.labels.map((l) => l.name), ...n.names]))].sort(), ['vin', 'vo'], 'both names are in the drawing, by a label or apart from it');
  assert.ok(r.diagram.netNames.length >= 1, 'at least one is kept apart from the drawing');
  const of = (pin) => nets.find((n) => n.ports.some((p) => `${p.componentId}.${p.portId}` === pin));
  for (const x of r.diagram.netNames) assert.deepEqual(of(x.pin).names, [x.name]);
});

test('the names go through JSON and a deleted anchor names nothing (and breaks nothing)', () => {
  const r = buildDiagram({ model: model() });
  const doc = fromJSON(JSON.parse(JSON.stringify(r.diagram)), reg);
  assert.deepEqual(doc.toJSON().netNames, r.diagram.netNames);
  const gone = { ...r.diagram, components: r.diagram.components.filter((c) => c.id !== 'V1'), wires: r.diagram.wires.filter((w) => ![w.from, w.to].some((e) => e.componentId === 'V1')) };
  const nets = computeNets(fromJSON(gone, reg).state, reg);
  assert.ok(!nets.some((n) => n.names.includes('vin') && !n.ports.some((p) => p.componentId === 'V1')));
});

test('a malformed name is refused', () => {
  const r = buildDiagram({ model: model() });
  for (const bad of [[{ name: '', pin: 'R1.p' }], [{ name: 'a b', pin: 'R1.p' }], [{ name: 'a', pin: 'R1' }], 'x']) assert.throws(() => fromJSON({ ...r.diagram, netNames: bad }, reg), /netNames/);
});

import { createCommandStack } from '../assets/js/editor/commands.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';

const stackOf = (m = model()) => { const r = buildDiagram({ model: m }); return createCommandStack(fromJSON(r.diagram, reg)); };
const nameOf = (stack, pin) => { const nets = computeNets(stack.state, reg); return nets.find((n) => n.ports.some((p) => `${p.componentId}.${p.portId}` === pin))?.names ?? []; };
const anchors = (stack) => (stack.state.netNames ?? []).map((x) => `${x.name}@${x.pin}`).sort();

test('renaming a component moves the anchors with its pins, with undo and redo', () => {
  const stack = stackOf(); assert.deepEqual(nameOf(stack, 'V1.p'), ['vin']);
  const first = anchors(stack);
  stack.renameComponent('V1', 'Vsource');
  assert.deepEqual(nameOf(stack, 'Vsource.p'), ['vin']);
  assert.ok(!anchors(stack).some((a) => a.includes('V1.')), 'no anchor keeps the old id');
  stack.undo(); assert.deepEqual(anchors(stack), first); assert.deepEqual(nameOf(stack, 'V1.p'), ['vin']);
  stack.redo(); assert.deepEqual(nameOf(stack, 'Vsource.p'), ['vin']);
  // saved and reopened: the same
  const again = createCommandStack(fromJSON(stack.doc.toJSON(), reg)); assert.deepEqual(nameOf(again, 'Vsource.p'), ['vin']);
});

test('removing the component of an anchor gives the name to a pin of the same net that stays, or drops it with the net; an id used again does not bring it back', () => {
  const stack = stackOf();
  stack.removeComponent('V1');   // vin: V1.p and R1.p; R1.p has no wire any more
  assert.deepEqual(anchors(stack).filter((a) => a.startsWith('vin@')), [], 'the net is gone, so is the name');
  const stack2 = stackOf(); const n0 = anchors(stack2);
  stack2.removeComponent('R2');   // vo: R1.n and R2.p; the net has no wire left
  assert.ok(!anchors(stack2).some((a) => a.startsWith('vo@R2.')), 'no dead anchor');
  stack2.undo(); assert.deepEqual(anchors(stack2), n0, 'undo gives the names back');
  // a net with three pins keeps its name on a surviving pin
  const m = model(); m.netlist.components.push({ id: 'R3', type: 'resistor', params: { R: '1' }, ports: { p: 'vin', n: '0' } }); m.layout.R3 = { x: 300, y: 0, rotation: 90 };
  const stack3 = stackOf(m); const anchor = stack3.state.netNames.find((x) => x.name === 'vin').pin.split('.')[0];
  stack3.removeComponent(anchor);
  assert.ok(stack3.state.netNames?.some((x) => x.name === 'vin' && x.pin.split('.')[0] !== anchor), 'vin moved to a pin that stays');
  assert.ok(nameOf(stack3, stack3.state.netNames.find((x) => x.name === 'vin').pin).includes('vin'));
  // an id that comes back is a new part
  const reuse = stackOf(); reuse.removeComponent('V1');
  reuse.addComponent?.({type: 'vdc', id: 'V1', position: {x: 0, y: 0}});
  assert.ok(!(reuse.state.netNames ?? []).some((x) => x.pin.startsWith('V1.')));
});

test('a stored document with an anchor that points nowhere loads without it, and the validation sees every value that is there', () => {
  const r = buildDiagram({ model: model() });
  const loaded = fromJSON({ ...r.diagram, netNames: [...r.diagram.netNames, { name: 'ghost', pin: 'X9.p' }] }, reg);
  assert.ok(!loaded.state.netNames.some((x) => x.name === 'ghost'));
  for (const bad of [false, 0, null, {}, '']) assert.throws(() => fromJSON({ ...r.diagram, netNames: bad }, reg), /netNames/, JSON.stringify(bad));
  assert.equal('netNames' in fromJSON({ ...r.diagram, netNames: [] }, reg).state, false, 'an empty list is the same as none');
});

import { printModelText, parseModelText, mergeTextIntoModel } from '../assets/js/fastsim/text-model.js';

/** The names of the nets of a model read back from its text, by pins: [[pins, name]]. */
const textNets = (m) => { const nl = parseModelText(printModelText(m)).model.netlist, by = new Map(); for (const c of nl.components) for (const [p, n] of Object.entries(c.ports)) by.set(n, [...(by.get(n) ?? []), `${c.id}.${p}`]); return [...by].map(([n, pins]) => [pins.sort().join(' '), n]).sort(); };
const readNames = (text) => { const p = parseModelText(text); assert.ok(p.ok, JSON.stringify(p.errors)); return p.model; };

for (const wires of [false, true]) test(`a name changed in the text follows the nets by their pins, with no new drawing (${wires ? 'with the wires in the text' : 'no wires in the text'})`, () => {
  const r = buildDiagram({ model: model() });
  const before = { name: 't', diagram: r.diagram, submodels: {} };
  const text = printModelText(before, wires ? { wires: true } : undefined);
  assert.match(text, /\bvin\b/);
  const merge = (t) => { const m = mergeTextIntoModel(before, readNames(t)); return m; };
  const named = (m) => [...new Set(computeNets(fromJSON(m.model.diagram, reg).state, reg).flatMap((n) => [...n.labels.map((l) => l.name), ...n.names]))].sort();
  // rename
  const renamed = merge(text.replace(/\bvin\b/g, 'entrada'));
  assert.deepEqual(named(renamed), ['entrada', 'vo'], `renamed (${renamed.mode})`);
  assert.equal(renamed.layout?.netsRouted ?? 0, 0, 'nothing was routed again');
  assert.match(printModelText(renamed.model), /\bentrada\b/);
  assert.doesNotMatch(printModelText(renamed.model), /\bvin\b/, 'the old name is not brought back');
  // taking the name away: an automatic name
  const anonymous = merge(text.replace(/\bvin\b/g, 'n7'));
  assert.ok(!named(anonymous).includes('vin') && !named(anonymous).includes('n7'), JSON.stringify(named(anonymous)));
  // two distinct nets, two names; the pins say which
  const swapped = merge(text.replace(/\bvin\b/g, 'TMP').replace(/\bvo\b/g, 'vin').replace(/\bTMP\b/g, 'vo'));
  const byPins = textNets(swapped.model).filter(([, n]) => n === 'vin' || n === 'vo');
  assert.deepEqual(byPins.map(([pins, n]) => [n, pins.includes('V1.p')]).sort(), [['vin', false], ['vo', true]]);
});

import { createEvlmDocument } from '../assets/js/evlm/edit.js';

test('the same in an EVLM document: a name edited in the text (no wires section) reaches the drawing and comes back in the text', () => {
  const src = 'evlm 1\nmodel t\n  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=vin, n=gnd, V=10)\n    R1 = resistor(p=vin, n=vo, R=1)\n    R2 = resistor(p=vo, n=gnd, R=1)\n  end\nend\n';
  const doc = createEvlmDocument(src);
  assert.ok(doc.view.ok, JSON.stringify(doc.view.problems));
  const names = (v) => { const r = createFastSimRegistry(v.model.submodels ?? {}); return [...new Set(computeNets(fromJSON(v.model.diagram, r).state, r).flatMap((n) => [...n.labels.map((l) => l.name), ...n.names]))].sort(); };
  assert.deepEqual(names(doc.view), ['vin', 'vo']);
  const v2 = doc.setText(src.replace(/\bvin\b/g, 'entrada'));
  assert.deepEqual(names(v2), ['entrada', 'vo']);
  assert.match(printEvlmModel(v2.model).text, /p=entrada/);
  assert.doesNotMatch(printEvlmModel(v2.model).text, /\bvin\b/);
  const v3 = doc.setText(src.replace(/\bvin\b/g, 'n5'));
  assert.ok(!names(v3).includes('vin'));
  assert.doesNotMatch(printEvlmModel(v3.model).text, /\bvin\b/);
});
