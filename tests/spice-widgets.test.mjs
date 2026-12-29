// Widgets of the shared Canvas in the EEVL Spice (assets/js/editor/domains/spice-widgets.js): cards, round trip of the text, readings, commands, drawing data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, formatSpiceNumber, getDescriptor, netlistLines, validateParams} from '../assets/js/editor/domains/analog.js';
import {SPICE_COMMAND_TYPES, SPICE_SINK_TYPES, SPICE_WIDGET_KINDS, SPICE_WIDGET_TYPES, commandCardParams, isSpiceWidget, spiceCommandParam, spiceCommandValue, spiceWidgetOf, spiceWidgetParams, widgetKindParams, widgetKindText} from '../assets/js/editor/domains/spice-widgets.js';
import {WIDGET_TYPES} from '../assets/js/editor/widgets/contract.js';
import {metersOf, meterValues} from '../assets/js/circuits/meter-signals.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const registry = createRegistry([analogDomain]), P = (componentId, portId) => ({componentId, portId});
const open = (text) => { const r = analogDomain.parse(text); assert.deepEqual(r.diagnostics.filter((d) => d.severity === 'error'), []); return {r, doc: fromJSON({format: FORMAT, ...r.state}, registry)}; };
/** 12 V over two equal resistors: 6 V at the middle, with one widget of each type on it. */
function divider(widgets = SPICE_SINK_TYPES) {
  const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}}); cs.addComponent({type: 'resistor', position: {x: 100, y: 0}, params: {value: 1000}}); cs.addComponent({type: 'resistor', position: {x: 200, y: 0}, params: {value: 1000}});
  cs.addComponent({type: 'ground', position: {x: 300, y: 100}});
  cs.addWire({from: P('V1', 'p'), to: P('R1', 'a')}); cs.addWire({from: P('R1', 'b'), to: P('R2', 'a')}); cs.addWire({from: P('R2', 'b'), to: P('GND1', 'gnd')});
  widgets.forEach((type, i) => { cs.addComponent({type, position: {x: 200, y: 200 + 100 * i}}); cs.addWire({from: P('R1', 'b'), to: P(doc.state.components.at(-1).id, 'u')}); });
  return {doc, cs};
}

test('each visualization is one electrical pin on the grid, written as a 1 TOhm resistor to ground', () => {
  for (const type of SPICE_SINK_TYPES) {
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

/* ---------------- commands ---------------- */
const VOLTS = {w_slider: [{min: -5, max: 5, step: 0.5, value: 2.5}, 2.5], w_knob: [{min: 1e-6, max: 1e-3, step: 0, value: 5e-4}, 5e-4], w_numeric: [{min: 0, max: 48, step: 1, value: 24, integer: true}, 24],
  w_switch: [{value: true, high: 15}, 15], w_selector: [{options: 'off=0, low=3.3, high=5', value: 2}, 3.3]};
test('a command is a grounded DC source on one pin of the grid, at the left of its wire', () => {
  assert.deepEqual(Object.keys(VOLTS), [...SPICE_COMMAND_TYPES]);
  for (const [type, [params, volts]] of Object.entries(VOLTS)) {
    const d = getDescriptor(type), id = d.netlist.prefix + '1', card = netlistLines(type, id, ['a'], params), {w, h} = WIDGET_TYPES[spiceWidgetOf(type)];
    assert.match(card[0], new RegExp(`^${id} a 0 DC \\S+$`)); assert.ok(Math.abs(solveNonlinearDC(`t\n${card[0]}\nR1 a 0 1k\n.end`).nodeVoltages.a - volts) < 1e-9 * Math.max(1, volts), type);
    assert.deepEqual([d.ports.length, d.ports[0].offset, d.category], [1, {x: w, y: h / 2}, 'widgets']);
    assert.ok(validateParams(type, {}).ok, 'the defaults are valid'); assert.deepEqual(netlistLines(type, id, ['a'], params, {analysis: 'op'}), card);
  }
});
test('the text keeps a command: the card says the value, @kind the rest; editing the DC moves the widget', () => {
  for (const [type, [params]] of Object.entries(VOLTS)) {
    const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc), id = getDescriptor(type).netlist.prefix + '1';
    cs.addComponent({type, position: {x: 0, y: 0}, params: {...params, caption: 'Vin = %'}}); cs.addComponent({type: 'resistor', position: {x: 300, y: 0}}); cs.addComponent({type: 'ground', position: {x: 400, y: 100}});
    cs.addWire({from: P(id, 'out'), to: P('R1', 'a')}); cs.addWire({from: P('R1', 'b'), to: P('GND1', 'gnd')});
    const text = buildNetlist(doc, {layout: true}).text, back = open(text);
    assert.ok(!/@kind .* value=/.test(text)); assert.ok(!text.includes(`@params ${id}`));
    assert.deepEqual(back.doc.getComponent(id).params, doc.getComponent(id).params, type); assert.equal(buildNetlist(back.doc, {layout: true}).text, text);
  }
  const at = (card, kind) => { const r = analogDomain.parse(`t\n${card}\nR1 a 0 1k\n* @kind ${card.split(' ')[0]} ${kind}\n.end\n`), c = r.state.components.find((x) => x.id === card.split(' ')[0]); return {type: c.type, value: c.params.value, warned: r.diagnostics.some((d) => d.severity === 'warning')}; };
  assert.deepEqual(at('VSLD1 a 0 DC 0.37', 'w_slider step=0.1'), {type: 'w_slider', value: 0.37, warned: false}, 'a value off the step is kept, not moved');
  assert.deepEqual(at('VSLD1 a 0 DC 3', 'w_slider min=2 max=5'), {type: 'w_slider', value: 3, warned: false}, 'limits that leave the default value out');
  assert.deepEqual(at('VSWT1 a 0 DC 0', 'w_switch high=5'), {type: 'w_switch', value: false, warned: false}); assert.deepEqual(at('VSEL1 a 0 DC 5', 'w_selector options=a%3D1%2Cb%3D5'), {type: 'w_selector', value: 2, warned: false});
  for (const [card, kind] of [['VSLD1 a 0 DC 7', 'w_slider max=5'], ['VSWT1 a 0 DC 3', 'w_switch high=5'], ['VSWT1 a 0 DC 0', 'w_switch high=0'], ['VSEL1 a 0 DC 4', 'w_selector'], ['VNUM1 a 0 DC 1.5', 'w_numeric max=5 step=1 integer=true'], ['VNUM1 a 0 DC 1', 'w_numeric integer=1'],
    ['VSLD1 a 0 SIN(0 1 60)', 'w_slider'], ['VSLD1 a 0 DC 0 AC 1', 'w_slider'], ['VSLD1 0 a DC 0', 'w_slider'], ['VSLD1 a 0 DC 0', 'w_slider value=1'], ['VSLD1 a 0 DC 0', 'w_knob']]) {
    const r = at(card, kind); assert.equal(r.type === 'vsource' && r.warned, true, `${card} | ${kind}`);
  }
});
test('the face works with the value and the document keeps the parameter', () => {
  const face = (type, params) => spiceCommandValue({type, params});
  assert.equal(face('w_switch', {value: true, high: 15}), 1); assert.equal(face('w_selector', VOLTS.w_selector[0]), 3.3); assert.equal(face('w_slider', {value: 0.37, step: 0.1}), 0.37);
  assert.equal(spiceCommandParam({type: 'w_switch', params: {}}, 1), true); assert.equal(spiceCommandParam({type: 'w_selector', params: VOLTS.w_selector[0]}, 5), 3); assert.equal(spiceCommandParam({type: 'w_knob', params: {}}, 0.2), 0.2);
  assert.deepEqual(commandCardParams('w_switch', {high: 15}, 15), {params: {high: 15, value: true}}); assert.ok(commandCardParams('w_selector', {}, 9).error);
  assert.equal(getDescriptor('w_slider').check({min: 0, max: 1, step: 0.1, value: 2}).param, 'value'); assert.equal(getDescriptor('w_switch').check({high: 0}).key, 'widget.err.high');
});

test('the card is the truth: a selector or a switch never moves to a voltage near the one written', () => {
  const sel = (options, dc) => `t\nVSEL1 a 0 DC ${dc}\nR1 a 0 1k\n* @kind VSEL1 w_selector options=${encodeURIComponent(options)}\n.end\n`;
  const read = (text) => { const {doc, r} = open(text); return {doc, c: doc.getComponent(text.match(/^(V\S+)/m)[1]), warned: r.diagnostics.some((d) => d.severity === 'warning')}; };
  // two close options, each one back from its own card
  for (const [dc, value] of [['1', 1], ['1.0000000005', 2], ['1.00000000001', 3]]) {
    const {doc, c, warned} = read(sel('A=1,B=1.0000000005,C=1.00000000001', dc));
    assert.deepEqual([c.type, c.params.value, warned], ['w_selector', value, false], dc);
    const text = buildNetlist(doc, {layout: true}).text, again = open(text).doc.getComponent('VSEL1');
    assert.equal(Number(text.match(/^VSEL1 \S+ \S+ DC (\S+)/m)[1]), Number(dc)); assert.equal(again.params.value, value);
  }
  // a voltage between options, or only near one: an ordinary source with the voltage as written, and a warning
  for (const [text, dc] of [[sel('A=1,B=1.0000000005', '1.0000000002'), 1.0000000002], [sel('A=1,B=5', '1.000000001'), 1.000000001], ['t\nVSWT1 a 0 DC 5.000000001\nR1 a 0 1k\n* @kind VSWT1 w_switch high=5\n.end\n', 5.000000001]]) {
    const {doc, c, warned} = read(text); assert.deepEqual([c.type, warned], ['vsource', true], text);
    assert.equal(Number(buildNetlist(doc).text.match(/^V\S+ \S+ \S+ DC (\S+)/m)[1]), dc);
  }
  // options that one card cannot tell apart are refused, in the text and in the Inspector; a number that needs every digit is not
  assert.equal(getDescriptor('w_selector').check({options: 'A=1,B=1.000000000000001', value: 1}).key, 'widget.err.sameVolts');
  assert.deepEqual([read(sel('A=1,B=1.000000000000001', '1')).c.type, read(sel('A=1,B=1.000000000000001', '1')).warned], ['vsource', true]);
  for (const v of [1 / 3, 0.1 + 0.2, -2.2e-7 / 3, 1e6 / 7]) { const r = read(sel(`A=0,B=${v}`, formatSpiceNumber(v))); assert.deepEqual([r.c.type, r.c.params.value], ['w_selector', 2], String(v)); }
});
