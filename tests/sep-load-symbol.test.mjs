// Carga trifásica (`cpl_ac3`) na Região SEP: seta do unifilar em todas as variantes, marca ZIP, pino θ escondido na rede fasorial e item próprio na paleta.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import * as R from '../assets/js/editor/regions.js';

const reg = createFastSimRegistry(), defaults = Object.fromEntries(Object.entries(reg.getType('cpl_ac3').params).map(([k, s]) => [k, s.default]));
const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); }, set textContent(v) { this.text = v; }}; }};
const STEADY = {id: 'S', mode: 'steady', analysis: 'power-flow'}, RMS = {id: 'S', mode: 'rms', analysis: 'rms-dynamics'}, EMT = {id: 'S', mode: 'emt', analysis: 'transient'};
const draw = (params, region = null, connected = null) => fastsimSymbolRenderer({id: 'CP1', type: 'cpl_ac3', params: {...defaults, ...params}, rotation: 0, mirror: false}, {document: dom, region, connected});
const has = (out, tag) => out.node.children.some((q) => q.tag === tag), zip = (out) => out.node.children.some((q) => q.tag === 'text' && q.text === 'ZIP'), pins = (out) => out.node.children.flatMap((q) => (q.a['data-pin'] ? [q.a['data-pin']] : []));

test('unifilar: nenhuma variante da carga é um retângulo, e a marca ZIP aparece só no modelo ZIP', () => {
  for (const angle of ['int', 'ext']) for (const conn of ['delta', 'Y']) for (const pdir of ['load', 'gen']) for (const region of [null, STEADY, RMS, EMT]) for (const loadModel of ['constant-power', 'zip']) {
    const out = draw({view: 'uni', angle, conn, pdir, loadModel}, region), label = JSON.stringify([angle, conn, pdir, region?.mode, loadModel]);
    assert.equal(has(out, 'rect'), false, label); assert.equal(zip(out), loadModel === 'zip', label);
  }
  assert.equal(has(draw({}), 'rect'), true);   // fora da região, o bloco por fase não muda
  assert.equal(zip(draw({loadModel: 'zip'}, STEADY)), true); assert.equal(zip(draw({}, STEADY)), false);
});

test('θ some do desenho na rede fasorial quando não tem fio, e continua no EMT, fora da região e com fio', () => {
  for (const view of ['uni', 'conv']) {
    for (const region of [STEADY, RMS]) { const out = draw({view}, region); assert.deepEqual(out.hidePorts, ['theta']); assert.ok(!pins(out).includes('theta')); const wired = draw({view}, region, (id) => id === 'theta'); assert.deepEqual(wired.hidePorts, []); assert.ok(pins(wired).includes('theta')); }
    for (const region of [null, EMT]) { const out = draw({view}, region); assert.deepEqual(out.hidePorts, []); assert.ok(pins(out).includes('theta')); }
  }
  assert.deepEqual(draw({view: 'uni', angle: 'int'}, STEADY).hidePorts, []);
  assert.deepEqual(pins(draw({view: 'uni', extP: true}, STEADY)), ['S', 'P']);   // as outras entradas ficam
});

test('paleta da SEP: item de carga trifásica, só dentro da região, sem mudar o item da família', () => {
  const find = (region) => R.sepLibrary(region).flatMap((g) => g.items).find((i) => i.id === 'sep_load'), off = find(null), on = find({id: 'S', mode: 'steady', analysis: 'power-flow', representation: 'positive'});
  assert.deepEqual([off.ref, off.enabled, off.reason, on.enabled], ['cpl_ac3', false, 'needs-region', true]); assert.equal(R.catalogItemForType('cpl_ac3').id, 'cpl');
});
