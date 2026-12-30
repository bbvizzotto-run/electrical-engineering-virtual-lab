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
