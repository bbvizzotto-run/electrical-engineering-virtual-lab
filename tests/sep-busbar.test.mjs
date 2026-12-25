// Etapa C5 (parte 5): `busbar`, a barra do diagrama unifilar. Ela não é um elemento: as derivações são um só nó por condutor. A conferência é contra o MESMO circuito sem a barra
// (ligações diretas no perfil convencional): netlist isomorfa e resposta EMT igual, com uma falta fase–terra que denuncia qualquer troca de condutor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {fromJSON, createDocument, componentPorts, computeNets, validateTypeDescriptor} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-bus-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ports = (p = {}) => componentPorts(reg, {type: 'busbar', params: {conductors: 'ABC', taps: 4, pitch: 40, ...p}});
const at = (c, p) => ({componentId: c, portId: p});
const PH = ['a', 'b', 'c'];

test('portas: T1..Tn agrupadas com o conjunto da barra; mais derivações não movem as existentes; pitch estica', () => {
  assert.deepEqual(ports().map((q) => [q.id, q.kind, q.domain, q.side, q.offset.x, q.offset.y]), [['T1', 'bundle', 'b.e#ABC', 't', 20, 0], ['T2', 'bundle', 'b.e#ABC', 'b', 20, 40], ['T3', 'bundle', 'b.e#ABC', 't', 60, 0], ['T4', 'bundle', 'b.e#ABC', 'b', 60, 40]]);
  assert.deepEqual(ports({taps: 16}).slice(0, 4), ports());
  assert.deepEqual(ports({conductors: 'A'}).map((q) => q.domain), Array(4).fill('b.e#A'));
  assert.equal(ports({pitch: 200})[2].offset.x, 220);
  const st = createCommandStack(createDocument({registry: reg, domain: 'fastsim'})), id = st.addComponent({type: 'busbar'});
  for (const [k, v] of [['taps', 1], ['taps', 17], ['taps', 2.5], ['pitch', 45], ['pitch', 10], ['conductors', 'CBA'], ['conductors', '']]) assert.throws(() => st.setParam(id, k, v), undefined, `${k}=${v}`);
});

test('descritor `tie`: exige pinos do mesmo tipo e domínio', () => {
  const e = (id, domain) => ({id, kind: 'electrical', domain});
  assert.equal(validateTypeDescriptor('t1', 'd', {prefix: 'T', tie: true, ports: [e('a', 'x'), e('b', 'x')]}).tie, true);
  assert.throws(() => validateTypeDescriptor('t1', 'd', {prefix: 'T', tie: true, ports: [e('a', 'x'), e('b', 'y')]}), /tie/);
  assert.throws(() => validateTypeDescriptor('t1', 'd', {prefix: 'T', tie: true, ports: []}), /tie/);
  assert.throws(() => validateTypeDescriptor('t1', 'd', {prefix: 'T', tie: 'x', ports: [e('a', 'x')]}), /tie/);
});

// ---- mesmo circuito com e sem barras ----
const lineP = {input: 'matrix', len: '40', Rm: '[0.18 0.08 0.07; 0.08 0.19 0.08; 0.07 0.08 0.18]', Lm: '[2e-3 0.9e-3 0.7e-3; 0.9e-3 2e-3 0.9e-3; 0.7e-3 0.9e-3 2e-3]', Cm: '[9e-9 -1.7e-9 -0.7e-9; -1.7e-9 9.3e-9 -1.7e-9; -0.7e-9 -1.7e-9 9e-9]'};
const gridP = {Vn: '138000', Scc: '1e9', xr: '10'}, faultP = {faultType: 'bg', Rf: '1', Rg: '5', t_on: '0.02', t_off: '-1'};
const loadAndMeters = PH.flatMap((k, i) => [C('RL' + k, 'resistor', {p: 'r' + k, n: '0'}, {R: String(150 + 40 * i)}), C('V' + k, 'voltmeter', {p: 'r' + k, v: 'v' + k}, {output: true}), C('P' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})]);
const abc = (pre, pins = PH) => Object.fromEntries(pins.map((p, i) => [p, pre + PH[i]]));
const conv = () => [C('E', 'equivalent_grid', {...abc('s'), n: '0'}, gridP), C('L1', 'line', {...abc('s'), ...abc('r', ['a2', 'b2', 'c2']), g: '0'}, lineP), C('L2', 'line', {...abc('s'), ...abc('r', ['a2', 'b2', 'c2']), g: '0'}, lineP), C('F', 'fault', {...abc('r'), n: '0'}, faultP), ...loadAndMeters];
// cada derivação tem a sua própria rede no desenho: só a barra as une (duas linhas em paralelo entre a barra B1 e a barra B2; a B2 é feita de duas barras ligadas)
const uni = (swap = false) => [C('E', 'equivalent_grid', {S: 'x1', Sn: '0'}, {...gridP, view: 'uni'}), C('B1', 'busbar', {T1: 'x1', T2: 'x2', T3: 'x3'}, {taps: 5}),
  C('L1', 'line', {P: 'x2', Q: 'y1', G: '0'}, {...lineP, view: 'uni'}), C('L2', 'line', {P: 'x3', Q: 'y2', G: '0'}, {...lineP, view: 'uni'}),
  C('B2', 'busbar', {T1: 'y1', T2: 'y2', T4: 'z'}, {}), C('B3', 'busbar', {T2: 'z', T3: 'w1', T4: 'w2'}, {}), C('F', 'fault', {F: 'w1', Fn: '0'}, {...faultP, view: 'uni'}),
  C('SP', 'demux', {u: 'w2', y1: 'ra', y2: swap ? 'rc' : 'rb', y3: swap ? 'rb' : 'rc'}, {n: 3, as: 'bundle', conductors: 'ABC'}), ...loadAndMeters];
// o mesmo desenho na forma `bar`: os fios nos pinos da barra (`U<n>t|b`, n = x / 10), sem T nem derivações contadas
const uniBar = () => uni().map((c) => (c.type !== 'busbar' ? c : C(c.id, 'busbar', Object.fromEntries(Object.entries(c.ports ?? {}).map(([k, v], i) => [['U4t', 'U5b', 'U8t'][i], v])), {conductors: 'ABC', connect: 'bar', length: 120})));
const canonical = (nl) => {
  const ids = new Map(), num = (v) => { if (!ids.has(v)) ids.set(v, ids.size); return ids.get(v); };
  return [...nl.components].sort((a, b) => (a.id < b.id ? -1 : 1)).map((c) => [c.id, c.type, Object.keys(c.ports).sort().map((k) => [k, num(c.ports[k])])]);
};
const netlist = (parts) => toNetlist({diagram: diagramOf(reg, parts)}, reg);

test('netlist com barras = netlist das ligações diretas: a barra some e não deixa nós', () => {
  const nl = netlist(uni());
  assert.equal(nl.components.some((c) => c.type === 'busbar'), false);
  assert.deepEqual(canonical(nl), canonical(netlist(conv())));
  assert.notDeepEqual(canonical(netlist(uni(true))), canonical(netlist(conv())));
  assert.deepEqual(canonical(netlist(uniBar())), canonical(netlist(conv())), 'barra com fios nos pinos da barra: as mesmas ligações');
});

test('resposta EMT com falta fase–terra igual à das ligações diretas; B e C trocadas mudam o resultado', async () => {
  const run = async (parts) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop: 0.06, dt: 2e-5, decimation: 1}}, {}, {loader})).signals;
  const a = await run(conv()), b = await run(uni()), w = await run(uni(true)), top = Math.max(...a.va.map(Math.abs));
  assert.ok(top > 5e4);
  for (const n of ['va', 'vb', 'vc']) { assert.equal(a[n].length, b[n].length); for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= 1e-9 * top, `${n}[${k}]`); }
  assert.ok(a.vb.some((v, k) => Math.abs(v - w.vb[k]) > 0.1 * top));
});

// ---- edição ----
const editor = () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const bus = st.addComponent({type: 'busbar', position: {x: 200, y: 200}});
  const add = (x, y, set = 'ABC') => st.addComponent({type: 'demux', position: {x, y}, params: {n: set.length, as: 'bundle', conductors: set}});
  const wire = (tap, id, vertices) => st.addWire({from: at(bus, tap), to: at(id, 'u'), vertices});
  return {doc, st, bus, add, wire};
};
const bundles = (doc) => computeNets(doc.state, reg).filter((n) => n.kind === 'bundle');

test('editor: derivações de uma barra são uma rede só; reduzir taps solta só o fio da derivação que some; desfazer restaura', () => {
  const {doc, st, bus, add, wire} = editor(), s1 = add(400, 0), s2 = add(400, 400), s3 = add(600, 100);
  wire('T1', s1, [{x: 220, y: 40}]); wire('T2', s2, [{x: 220, y: 440}]);
  wire('T3', s3, [{x: 260, y: 140}]);
  const [n, ...rest] = bundles(doc);
  assert.equal(rest.length, 0); assert.equal(n.wires.length, 3); assert.equal(n.domain, 'b.e#ABC');
  st.setParam(bus, 'taps', 2);
  assert.equal(bundles(doc)[0].wires.length, 2);
  st.undo(); assert.equal(bundles(doc)[0].wires.length, 3);
  st.setParam(bus, 'pitch', 100);   // os fios acompanham as derivações
  assert.equal(bundles(doc)[0].wires.length, 3); fromJSON(doc.toJSON(), reg);
  st.removeComponent(bus); assert.ok(bundles(doc).every((x) => x.wires.length < 2), 'sem a barra as redes se separam');
});

test('editor: conjunto de condutores diferente é recusado; barra sem fio não cria rede; ida e volta JSON', () => {
  const {doc, st, bus, add, wire} = editor(), s = add(400, 0, 'AB');
  assert.equal(computeNets(doc.state, reg).length, 0);
  assert.throws(() => wire('T1', s, [{x: 220, y: 30}]), /AB/);
  st.setParam(bus, 'conductors', 'AB'); wire('T1', s, [{x: 220, y: 30}]);
  assert.equal(bundles(doc)[0].domain, 'b.e#AB');
  assert.deepEqual(fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), reg).state.components, doc.state.components);
});

// ---- forma `bar`: o fio chega em qualquer ponto da barra ----
const barPorts = (p = {}) => ports({connect: 'bar', length: 120, ...p});
test('forma bar: pinos ocultos no eixo, dois por ponto da grade; só os que alternam são do layout e do texto; length manda', () => {
  const all = barPorts(), W = (p) => Math.max(...barPorts(p).map((q) => q.offset.x)) + 10;
  assert.equal(all.length, 2 * (120 / 10 - 1));
  assert.ok(all.every((q) => q.hidden === true && q.offset.y === 20 && q.kind === 'bundle' && q.domain === 'b.e#ABC' && q.offset.x % 10 === 0 && q.offset.x >= 10 && q.offset.x <= 110));
  assert.equal(new Set(all.map((q) => `${q.offset.x}${q.side}`)).size, all.length);
  for (const q of all) { const n = q.offset.x / 10; assert.equal(q.id, `U${n}${q.side}`); assert.equal(q.manual === true, !((n % 2 === 0) === (q.side === 't')), q.id); }
  assert.ok(!all.some((q) => /^T/.test(q.id)), 'sem pinos T');
  assert.deepEqual(all.filter((q) => !q.manual).map((q) => q.offset.x).sort((a, b) => a - b).filter((x, i, l) => l.indexOf(x) === i), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110], 'o layout tem um pino em cada ponto, sem dois no mesmo ponto');
  assert.equal(W({length: 200}), 200); assert.equal(W({length: 40}), 40);
  assert.deepEqual(barPorts({conductors: 'A'}).map((q) => q.domain), Array(all.length).fill('b.e#A'));
  const st = createCommandStack(createDocument({registry: reg, domain: 'fastsim'})), id = st.addComponent({type: 'busbar', params: {connect: 'bar'}});
  for (const [k, v] of [['length', 35], ['length', 20], ['length', 3010], ['connect', 'x']]) assert.throws(() => st.setParam(id, k, v), undefined, `${k}=${v}`);
  st.setParam(id, 'length', 200);
  assert.equal(reg.getType('busbar').params.taps.when.connect[0], 'pins', 'taps e pitch só valem na forma antiga');
});

test('forma bar: os fios chegam a pontos quaisquer; pinos sem fio não são rede; passar da forma antiga para bar mantém os fios', () => {
  const {doc, st, bus, add, wire} = editor(), s1 = add(400, 0), s2 = add(400, 400), s3 = add(600, 100);
  wire('T1', s1, [{x: 220, y: 40}]); wire('T2', s2, [{x: 220, y: 440}]); wire('T3', s3, [{x: 260, y: 140}]);
  const nets0 = bundles(doc);
  st.setParam(bus, 'connect', 'bar');
  assert.equal(doc.getComponent(bus).params.length, 80, 'o comprimento que taps e pitch davam');
  const [n, ...rest] = bundles(doc);
  assert.equal(rest.length, 0); assert.equal(n.wires.length, 3); assert.equal(n.wires.length, nets0[0].wires.length);
  assert.deepEqual(doc.state.wires.map((w) => w.from.portId).sort(), ['U2b', 'U2t', 'U6t'], 'cada T foi ao pino do mesmo x e lado');
  assert.deepEqual(n.ports.filter((p) => p.componentId === bus && ports({connect: 'bar'}).find((q) => q.id === p.portId)?.manual).map((p) => p.portId).sort(), ['U2b']);   // U2t e U6t são pinos do layout; só U2b é só para fio
  st.undo(); assert.equal(doc.getComponent(bus).params.connect, 'pins'); assert.deepEqual(doc.state.wires.map((w) => w.from.portId).sort(), ['T1', 'T2', 'T3']);
});

test('forma bar: editor, fios em qualquer ponto, ida e volta JSON; sem derivações para contar', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc), bus = st.addComponent({type: 'busbar', position: {x: 200, y: 200}, params: {connect: 'bar', length: 200}});
  const add = (x, y) => st.addComponent({type: 'demux', position: {x, y}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  const w = (pin, id, vertices) => st.addWire({from: at(bus, pin), to: at(id, 'u'), vertices});
  assert.equal(computeNets(doc.state, reg).length, 0);
  w('U3t', add(400, 0), [{x: 230, y: 40}]); w('U12b', add(400, 400), [{x: 320, y: 440}]); w('U19t', add(600, 100), [{x: 390, y: 140}]);
  const [n, ...rest] = bundles(doc);
  assert.equal(rest.length, 0); assert.equal(n.wires.length, 3);
  const manual = new Set(componentPorts(reg, doc.getComponent(bus)).filter((q) => q.manual).map((q) => q.id));
  assert.deepEqual(n.ports.filter((p) => p.componentId === bus && manual.has(p.portId)).map((p) => p.portId).sort(), ['U12b', 'U19t', 'U3t'], 'pinos só para fio entram na rede quando têm fio');
  assert.ok(n.ports.filter((p) => p.componentId === bus).length < componentPorts(reg, doc.getComponent(bus)).length, 'nem todos os pinos');
  assert.deepEqual(fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), reg).state.components, doc.state.components);
});

test('forma bar: a barra mais longa da forma antiga (16 derivações, passo 400) passa com todos os fios e volta ao desfazer', () => {
  const {doc, st, bus, add, wire} = editor(), ids = [add(400, 0), add(400, 400), add(600, 100)];
  st.setParam(bus, 'taps', 16); st.setParam(bus, 'pitch', 400);
  wire('T1', ids[0], [{x: 220, y: 40}]); wire('T15', ids[1], [{x: 2820, y: 440}]); wire('T16', ids[2], [{x: 2830, y: 140}]);
  const n0 = bundles(doc)[0].wires.length;
  st.setParam(bus, 'connect', 'bar');
  assert.equal(doc.getComponent(bus).params.length, 2840);
  assert.equal(bundles(doc).length, 1); assert.equal(bundles(doc)[0].wires.length, n0);
  assert.deepEqual(doc.state.wires.map((w) => w.from.portId).sort(), ['U2t', 'U282b', 'U282t'].sort());
  st.undo(); assert.equal(doc.getComponent(bus).params.connect, 'pins'); assert.deepEqual(doc.state.wires.map((w) => w.from.portId).sort(), ['T1', 'T15', 'T16']);
});
