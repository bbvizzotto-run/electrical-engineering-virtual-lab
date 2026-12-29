// Widgets of the shared Canvas (assets/js/editor/widgets/): contract, parameters, ports, signal types and connection rule, with no engine and no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WIDGET_TYPES, WIDGET_IDS, widgetType, resolveWidgetParams, widgetSignalType, signalCompatible, checkWidgetConnection, checkWidgetParams, widgetPorts, widgetSize, initialValue, snapValue, selectorOptions, widgetChannels, channelOf, changedChannels} from '../assets/js/editor/widgets/contract.js';

test('the first set of the ROADMAP is complete: 4 commands and 3 visualizations, and the W5 adds two scales, a knob, a selector, an XY control and an XY scope', () => {
  const first = WIDGET_IDS.filter((i) => WIDGET_TYPES[i].first), sources = first.filter((i) => WIDGET_TYPES[i].role === 'source'), sinks = first.filter((i) => WIDGET_TYPES[i].role === 'sink');
  assert.deepEqual(WIDGET_IDS.filter((i) => !first.includes(i)).sort(), ['bar', 'gauge', 'knob', 'selector', 'xy', 'xyscope']);
  assert.deepEqual(sources.sort(), ['button', 'numeric', 'slider', 'switch']);
  assert.deepEqual(sinks.sort(), ['display', 'led', 'scope']);
  assert.equal(widgetType('nope'), null);
  assert.throws(() => resolveWidgetParams('nope'), RangeError);
});
test('every pin is on the 10 px grid, in every size a widget can have', () => {
  for (const id of WIDGET_IDS) for (const params of [{}, {orientation: 'vertical'}]) {
    const {w, h} = widgetSize(id, params);
    assert.equal(w % 10, 0, `${id} width`); assert.equal(h % 20, 0, `${id} height is a multiple of 20 so the middle pin is on the grid`);
    for (const p of widgetPorts(id, params)) { assert.equal(p.offset.x % 10, 0); assert.equal(p.offset.y % 10, 0); assert.ok(p.offset.x === 0 || p.offset.x === w); }
  }
  assert.deepEqual(widgetSize('slider', {orientation: 'vertical'}), {w: 40, h: 160});
});
test('a source has one `out`, a sink one `in`, with stable ids and the signal type', () => {
  assert.deepEqual(widgetPorts('slider').map((p) => [p.id, p.kind, p.signal]), [['out', 'signal-out', 'real']]);
  assert.deepEqual(widgetPorts('led').map((p) => [p.id, p.kind, p.signal]), [['in', 'signal-in', 'bool']]);
  assert.equal(widgetSignalType('switch'), 'bool'); assert.equal(widgetSignalType('button'), 'bool');
  assert.equal(widgetSignalType('numeric', {integer: true}), 'int'); assert.equal(widgetSignalType('numeric'), 'real');
});
test('signal types: a bool feeds an int or a real, an int feeds a real, never the other way', () => {
  assert.equal(signalCompatible('real', 'real'), true); assert.equal(signalCompatible('bool', 'real'), true); assert.equal(signalCompatible('bool', 'int'), true); assert.equal(signalCompatible('int', 'real'), true);
  assert.equal(signalCompatible('real', 'bool'), false); assert.equal(signalCompatible('real', 'int'), false); assert.equal(signalCompatible('int', 'bool'), false);
  assert.equal(signalCompatible('x', 'real'), false);
});
test('connection rule: sources feed reading ports of a fitting type; sinks read supplying ports; incompatible ends are rejected with a reason', () => {
  assert.deepEqual(checkWidgetConnection('slider', {}, {direction: 'in', signal: 'real'}), {ok: true});
  assert.deepEqual(checkWidgetConnection('slider', {}, {direction: 'in', signal: 'bool'}), {ok: false, reason: 'signal-type'});
  assert.deepEqual(checkWidgetConnection('switch', {}, {direction: 'in', signal: 'real'}), {ok: true});
  assert.deepEqual(checkWidgetConnection('slider', {}, {direction: 'out', signal: 'real'}), {ok: false, reason: 'direction'});
  assert.deepEqual(checkWidgetConnection('display', {}, {direction: 'in', signal: 'real'}), {ok: false, reason: 'direction'});
  assert.deepEqual(checkWidgetConnection('display', {}, {direction: 'out', signal: 'bool'}), {ok: true});
  assert.deepEqual(checkWidgetConnection('led', {}, {direction: 'out', signal: 'real'}), {ok: true});
  assert.equal(checkWidgetConnection('led', {}, null).reason, 'invalid-port');
  assert.equal(checkWidgetConnection('led', {}, {direction: 'sideways', signal: 'real'}).ok, false);
});
test('parameters: defaults fill in, unknown names are dropped, invalid limits are refused', () => {
  const p = resolveWidgetParams('slider', {min: -2, bogus: 1});
  assert.equal(p.min, -2); assert.equal(p.max, 1); assert.equal('bogus' in p, false);
  assert.equal(checkWidgetParams('slider', {}), null);
  for (const [bad, param] of [[{min: 2, max: 1}, 'max'], [{min: 0, max: 1, step: 5}, 'step'], [{initial: 2}, 'initial'], [{min: NaN}, 'min'], [{max: Infinity}, 'max'], [{step: -1}, 'step'], [{orientation: 'diagonal'}, 'orientation'], [{label: 'x'.repeat(41)}, 'label']]) {
    assert.equal(checkWidgetParams('slider', bad)?.param, param, JSON.stringify(bad));
  }
  assert.equal(checkWidgetParams('numeric', {integer: true, min: 0, max: 10, step: 0.5})?.param, 'integer');
  assert.equal(checkWidgetParams('numeric', {integer: true, min: 0, max: 10, step: 1, initial: 3}), null);
  assert.equal(checkWidgetParams('display', {decimals: 10})?.param, 'decimals'); assert.equal(checkWidgetParams('display', {decimals: 1.5})?.param, 'decimals');
  assert.equal(checkWidgetParams('scope', {window: 0})?.param, 'window');
  assert.equal(checkWidgetParams('scope', {autoscale: false, ymin: 1, ymax: 1})?.param, 'ymax');
  assert.equal(checkWidgetParams('scope', {autoscale: true, ymin: 1, ymax: 1}), null);
  assert.equal(checkWidgetParams('xyscope'), null); assert.equal(checkWidgetParams('xyscope', {xmin: 2}), null); assert.equal(checkWidgetParams('xyscope', {autoscale: false, xmin: 2})?.param, 'xmax'); assert.equal(checkWidgetParams('xyscope', {autoscale: false, ymax: -1})?.param, 'ymax'); assert.equal(checkWidgetParams('xyscope', {window: 1, depth: 0.5})?.param, 'depth');
  assert.deepEqual(widgetPorts('xyscope').map((p) => [p.id, p.kind, p.offset.y]), [['x', 'signal-in', 40], ['y', 'signal-in', 120]]);
  assert.equal(checkWidgetParams('switch', {initial: 1})?.param, 'initial');
  for (const id of ['gauge', 'bar']) { assert.equal(checkWidgetParams(id), null); assert.equal(checkWidgetParams(id, {min: 5, max: 5})?.param, 'max'); assert.equal(checkWidgetParams(id, {min: -5, max: 5}), null); }
});
test('a selector reads name=number, a bare number or a bare name; invalid and repeated items are left out and refused by the check', () => {
  const opt = (options) => selectorOptions({options}).map((o) => [o.label, o.value]);
  assert.deepEqual(opt('Low=0, Mid = 0.5,High=1e1'), [['Low', 0], ['Mid', 0.5], ['High', 10]]); assert.deepEqual(opt('5, -2'), [['5', 5], ['-2', -2]]); assert.deepEqual(opt('A, B'), [['A', 1], ['B', 2]]);
  assert.deepEqual(opt('a=1, b=1, c=x, d=, e=2,'), [['a', 1], ['e', 2]]); assert.deepEqual(opt(' , '), [['—', 0]]); assert.deepEqual(opt('=3'), [['3', 3]]);
  assert.equal(checkWidgetParams('selector'), null); assert.equal(checkWidgetParams('selector', {options: 'a=1, b=1'})?.param, 'options'); assert.equal(checkWidgetParams('selector', {options: ''})?.param, 'options'); assert.equal(checkWidgetParams('selector', {initial: 4})?.param, 'initial');
  for (const options of ['Modo=abc', 'a=1, b=1', 'x=', '', ' , ']) assert.equal(checkWidgetParams('selector', {options, initial: 1})?.param, 'options', `"${options}"`);
  assert.equal(initialValue('selector', {options: 'a=7, b=9', initial: 2}), 9); assert.equal(initialValue('selector', {options: 'a=7, b=9', initial: 50}), 9);
  assert.equal(initialValue('knob', {min: 0, max: 5, step: 0.5, initial: 1.3}), 1.5);
});
test('the XY control has two outputs and two channels, and its value is a point', () => {
  assert.deepEqual(widgetPorts('xy').map((p) => [p.id, p.kind, p.offset.x, p.offset.y]), [['x', 'signal-out', 120, 40], ['y', 'signal-out', 120, 80]]);
  assert.deepEqual(widgetChannels('xy', 'P1'), ['P1.x', 'P1.y']); assert.deepEqual(widgetChannels('slider', 'S1'), ['S1']); assert.deepEqual(channelOf('P1.y'), {id: 'P1', axis: 'y'}); assert.deepEqual(channelOf('S1'), {id: 'S1', axis: null});
  assert.deepEqual(changedChannels('P1', {x: 1, y: 2}, {x: 1, y: 3}), [{id: 'P1.y', value: 3}]); assert.equal(changedChannels('P1', undefined, {x: 0, y: 0}).length, 2);
  assert.deepEqual(initialValue('xy', {xmin: 0, xmax: 10, x0: 3.2, ymin: -5, ymax: 5, y0: -9, step: 1}), {x: 3, y: -5});
  for (const [p, param] of [[{xmin: 2}, 'xmax'], [{ymax: -1}, 'ymax'], [{step: 3}, 'step'], [{x0: 5}, 'x0'], [{y0: -5}, 'y0']]) assert.equal(checkWidgetParams('xy', p)?.param, param); assert.equal(checkWidgetParams('xy'), null);
});
test('initial values come from the Inspector parameters only: quantized, clamped, and a button starts at 0', () => {
  assert.equal(initialValue('slider', {min: 0, max: 5, step: 0.1, initial: 1.04}), 1);
  assert.equal(initialValue('slider', {min: 0, max: 5, step: 0.1, initial: 9}), 5);
  assert.equal(initialValue('switch', {initial: true}), 1); assert.equal(initialValue('switch'), 0);
  assert.equal(initialValue('button'), 0);
  assert.equal(initialValue('numeric', {min: -10, max: 10, step: 1, initial: 3, integer: true}), 3);
});
test('snapValue clamps, rounds to the step from the minimum, avoids float noise and handles non-finite input', () => {
  const p = {min: 0, max: 1, step: 0.1, integer: false};
  assert.equal(snapValue(p, 0.3), 0.3); assert.equal(snapValue(p, 0.1 + 0.2), 0.3); assert.equal(snapValue(p, 7), 1); assert.equal(snapValue(p, -7), 0); assert.equal(snapValue(p, NaN), 0);
  assert.equal(snapValue({min: 1, max: 5, step: 2, integer: false}, 2.1), 3);
  assert.equal(snapValue({min: 0, max: 1, step: 0, integer: false}, 0.123456), 0.123456);
  assert.equal(snapValue({min: 0, max: 9, step: 1, integer: true}, 4.4), 4);
});
test('the translations of the widgets have the same keys and placeholders in pt-BR, en and es, and the contract error keys exist', () => {
  const loc = JSON.parse(readFileSync(new URL('../assets/js/editor/widgets/locales.json', import.meta.url), 'utf8'));
  const keys = (l) => Object.keys(loc[l]).sort();
  assert.deepEqual(keys('pt-BR'), keys('en')); assert.deepEqual(keys('es'), keys('en'));
  for (const k of Object.keys(loc.en)) for (const l of ['pt-BR', 'es']) {
    assert.ok(loc[l][k].length > 0); assert.deepEqual((loc[l][k].match(/\{\w+\}/g) || []).sort(), (loc.en[k].match(/\{\w+\}/g) || []).sort(), `${l}/${k}`);
  }
  const probes = [['slider', {min: 2, max: 1}], ['slider', {step: -1}], ['slider', {initial: 3}], ['slider', {min: NaN}], ['display', {decimals: 1.5}], ['slider', {orientation: 'x'}], ['slider', {label: 'x'.repeat(50)}], ['switch', {initial: 2}], ['numeric', {integer: true, step: 0.5}], ['slider', {step: 5}]];
  for (const [id, p] of probes) { const e = checkWidgetParams(id, p); assert.ok(e && e.key in loc.en, `${id} ${JSON.stringify(p)} -> ${e?.key}`); }
  for (const id of WIDGET_IDS) assert.ok(`widget.type.${id}` in loc.en);
});
