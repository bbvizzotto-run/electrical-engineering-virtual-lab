// Visualization widgets of the shared Canvas in the EEVL Spice (assets/js/editor/domains/spice-widgets.js): card, round trip of the text, readings, drawing data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, getDescriptor, netlistLines, validateParams} from '../assets/js/editor/domains/analog.js';
import {SPICE_WIDGET_KINDS, SPICE_WIDGET_TYPES, isSpiceWidget, spiceWidgetOf, spiceWidgetParams, widgetKindParams, widgetKindText} from '../assets/js/editor/domains/spice-widgets.js';
import {WIDGET_TYPES} from '../assets/js/editor/widgets/contract.js';
import {metersOf, meterValues} from '../assets/js/circuits/meter-signals.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const registry = createRegistry([analogDomain]), P = (componentId, portId) => ({componentId, portId});
const open = (text) => { const r = analogDomain.parse(text); assert.deepEqual(r.diagnostics.filter((d) => d.severity === 'error'), []); return {r, doc: fromJSON({format: FORMAT, ...r.state}, registry)}; };
/** 12 V over two equal resistors: 6 V at the middle, with one widget of each type on it. */
function divider(widgets = SPICE_WIDGET_TYPES) {
  const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}}); cs.addComponent({type: 'resistor', position: {x: 100, y: 0}, params: {value: 1000}}); cs.addComponent({type: 'resistor', position: {x: 200, y: 0}, params: {value: 1000}});
  cs.addComponent({type: 'ground', position: {x: 300, y: 100}});
  cs.addWire({from: P('V1', 'p'), to: P('R1', 'a')}); cs.addWire({from: P('R1', 'b'), to: P('R2', 'a')}); cs.addWire({from: P('R2', 'b'), to: P('GND1', 'gnd')});
  widgets.forEach((type, i) => { cs.addComponent({type, position: {x: 200, y: 200 + 100 * i}}); cs.addWire({from: P('R1', 'b'), to: P(doc.state.components.at(-1).id, 'u')}); });
  return {doc, cs};
}

test('each widget is one electrical pin on the grid, written as a 1 TOhm resistor to ground', () => {
  for (const type of SPICE_WIDGET_TYPES) {
    const d = getDescriptor(type), {w, h} = WIDGET_TYPES[spiceWidgetOf(type)];
    assert.deepEqual([d.symbol.width, d.symbol.height, d.ports.length, d.category], [w, h, 1, 'widgets']);
    assert.ok(d.ports.every((p) => p.kind === 'electrical' && p.offset.x % 10 === 0 && p.offset.y % 10 === 0));
    assert.deepEqual(netlistLines(type, d.netlist.prefix + '1', ['a'], {}), [`${d.netlist.prefix}1 a 0 1t`]);
    assert.deepEqual(Object.keys(spiceWidgetParams({type, params: {}})), Object.keys(WIDGET_TYPES[spiceWidgetOf(type)].params));
    assert.ok(validateParams(type, {}).ok);
  }
  assert.equal(isSpiceWidget('led'), false, 'the drawing-only LED keeps its name');
});
test('the text keeps the widgets and their configuration, and is written back the same', () => {
  const {doc, cs} = divider();
  cs.setParam('RGAU1', 'caption', 'saída = v; 50 % $'); cs.setParam('RGAU1', 'unit', 'V'); cs.setParam('RGAU1', 'max', 12.5); cs.setParam('RLED1', 'color', 'red'); cs.setParam('RLED1', 'threshold', 5);
  const text = buildNetlist(doc, {layout: true}).text, back = open(text);
  assert.match(text, /^\* @kind RDSP1 w_display$/m); assert.ok(!/@params R(GAU|LED|DSP|BAR)1/.test(text));
  assert.deepEqual(back.r.diagnostics.filter((d) => d.code !== 'title-looks-like-card'), []);
  for (const id of ['RDSP1', 'RLED1', 'RGAU1', 'RBAR1']) { const a = doc.getComponent(id), b = back.doc.getComponent(id); assert.equal(b.type, a.type); assert.deepEqual(b.params, a.params); assert.deepEqual(b.position, a.position); }
  assert.equal(buildNetlist(back.doc, {layout: true}).text, text);
});
test('the options of @kind: only what is not the default; a wrong one leaves an ordinary resistor and a warning', () => {
  assert.equal(widgetKindText('w_bar', {min: 0, max: 1, decimals: 2, caption: ''}), '');
  assert.deepEqual(widgetKindParams('w_bar', {min: '-2', caption: 'a%20b'}), {params: {min: -2, caption: 'a b'}});
  for (const kv of [{max: '-1'}, {max: ''}, {max: 'x'}, {foo: '1'}, {caption: '%'}, {decimals: '1.5'}]) assert.ok(widgetKindParams('w_bar', kv).error, JSON.stringify(kv));
  const T = (card, kind) => analogDomain.parse(`t\nV1 a 0 DC 1\nR1 a 0 1k\n${card}\n* @kind RBAR1 ${kind}\n.end\n`), typeOf = (r) => r.state.components.find((c) => c.id === 'RBAR1').type;
  assert.equal(typeOf(T('RBAR1 a 0 1t', 'w_bar max=5')), 'w_bar');
  for (const [card, kind] of [['RBAR1 a 0 1t', 'w_bar max=-5'], ['RBAR1 a 0 1k', 'w_bar'], ['RBAR1 0 a 1t', 'w_bar'], ['RBAR1 a 0 1t', 'w_gauge']]) {
    const r = T(card, kind); assert.equal(typeOf(r), 'resistor', kind); assert.ok(r.diagnostics.some((d) => d.severity === 'warning'), kind);
  }
});
test('the rules between the limits are judged before the change is applied', () => {
  assert.equal(getDescriptor('w_gauge').check({min: 2, max: 1, decimals: 2}).key, 'widget.err.range'); assert.equal(getDescriptor('w_gauge').check({min: 0, max: 1, decimals: 2}), null);
});
test('the readings are the voltages of the node, and the circuit does not change', () => {
  const {doc} = divider(), text = buildNetlist(doc).text, op = solveNonlinearDC(text), ms = metersOf(doc.state.components, text, SPICE_WIDGET_KINDS), v = meterValues(op, ms);
  assert.equal(ms.length, 4); for (const m of ms) assert.ok(Math.abs(v.get(m.id) - 6) < 1e-6, `${m.id}: ${v.get(m.id)}`);
  assert.deepEqual(metersOf(doc.state.components, text), [], 'they add no series to the figures');
  const bare = divider([]), plain = solveNonlinearDC(buildNetlist(bare.doc).text), mid = metersOf([{id: 'R2', type: 'x'}], buildNetlist(bare.doc).text, {x: 'volt'});
  assert.ok(Math.abs(meterValues(plain, mid).get('R2') - 6) < 1e-6);
});
test('every type, tip and parameter has a name in the three languages', () => {
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const type of SPICE_WIDGET_TYPES) for (const k of [`type.${type}`, `tip.${type}`, ...Object.keys(getDescriptor(type).parameterSchema).map((p) => `param.${type}.${p}`)]) assert.ok(L[lang][k], `${lang} ${k}`);
});
