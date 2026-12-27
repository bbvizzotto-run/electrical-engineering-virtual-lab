// P2 (D12, docs/COMPONENTES-PERSONALIZADOS.md): a porta agrupada de um submodelo no desenho. `bus = electrical(size=3, conductors='ABC')` é, dentro do submodelo, UMA porta com
// `conductors` (pino de feixe b.e#ABC) e, na instância, um pino de feixe `bus`, como a porta agrupada de um componente nativo (`S` de uma fonte trifásica unifilar). O texto volta igual,
// as edições do desenho voltam ao texto, e o desenho simula como o texto.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
import {createFastSimRegistry, deriveSubSpec} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {expandGroupPins, groupsOf, portConductors} from '../assets/js/editor/port-profile.js?v=1.1.183';   // the URL the submodel registry imports: the same module, with the sides it keeps
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-p2-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

const SUB = `  model load3
    ports
      bus = electrical(size=3, conductors='ABC')
      nn = electrical()
    end
    netlist
      RA = resistor(p=bus.A, n=nn, R=2)
      RB = resistor(p=bus.B, n=nn, R=3)
      RC = resistor(p=bus.C, n=nn, R=4)
      VB = voltmeter(p=bus.B, n=nn, v=vb, output=true)
    end
  end
`;
const TEXT = `evlm 1\nmodel m\n  simulation = transient(tStop=0.05, dt=0.00002, decimation=1)\n  netlist\n    SRC = vsine3p(Vpk=310, f=60, view='uni', S=bus, Sn=gnd)\n    LD = load3(bus=bus, nn=gnd)\n  end\n${SUB}end\n`;
const problems = (v) => [...v.problems.syntax, ...v.problems.validation, ...v.problems.engine];
const pinsOf = (reg, c) => Object.fromEntries(componentPorts(reg, c).map((p) => [p.id, p.domain]));
const vb = (signals) => signals[Object.keys(signals).find((k) => /VB/.test(k))];

test('no desenho, a instância tem o pino de feixe bus (b.e#ABC) ligado à porta S da fonte, e o submodelo uma porta com condutores', () => {
  const v = evlmView(TEXT);
  assert.deepEqual(problems(v), []);
  const reg = createFastSimRegistry(v.model.submodels), d = v.model.diagram;
  const ld = d.components.find((c) => c.id === 'LD');
  assert.deepEqual(pinsOf(reg, ld), {bus: 'b.e#ABC', nn: 'electrical'});
  const ends = d.wires.map((w) => [`${w.from.componentId}.${w.from.portId}`, `${w.to.componentId}.${w.to.portId}`].sort().join('-'));
  assert.ok(ends.includes('LD.bus-SRC.S'), ends.join(' '));
  const sub = v.model.submodels.load3.diagram, port = sub.components.find((c) => c.type === 'port' && c.params.name === 'bus');
  assert.equal(port.params.conductors, 'ABC');
  assert.deepEqual(pinsOf(reg, port), {p: 'b.e#ABC'});
  // os pinos sobre um condutor (`bus.A`) saem do feixe por um Separar, como num circuito unifilar sem submodelo
  assert.ok(sub.components.some((c) => c.type === 'demux' && c.params.conductors === 'ABC'));
});

test('o texto impresso do desenho tem a porta com size e conductors e a instância ligada pelo nome do feixe; lido de novo, não tem problemas', () => {
  const v = evlmView(TEXT), {text} = printEvlmModel(v.model);
  assert.match(text, /bus = electrical\(size=3, conductors='ABC'\)/);
  assert.match(text, /LD = load3\(bus=(\w+), nn=gnd\)/);
  const again = evlmView(text);
  assert.deepEqual(problems(again), []);
  assert.equal(again.canSimulate, true);
  assert.equal(printEvlmModel(again.model).text, text, 'o texto impresso de novo é o mesmo');
});

test('o desenho (sem o texto) simula como o texto: a tensão em B, amostra a amostra', async () => {
  const v = evlmView(TEXT), {diagram, submodels, simulation} = v.model;
  const drawn = {format: 'eevl-fastsim-model', version: 1, name: 'm', simulation, diagram, submodels};
  // a netlist do desenho: um pino por condutor na instância, nas mesmas redes dos pinos da fonte
  const nl = toNetlist({...drawn, netlist: undefined}, submodels), ld = nl.components.find((c) => c.id === 'LD'), src = nl.components.find((c) => c.id === 'SRC');
  assert.deepEqual(['bus.A', 'bus.B', 'bus.C'].map((k) => ld.ports[k]), ['a', 'b', 'c'].map((k) => src.ports[k]));
  const a = vb((await runModel(drawn, {}, {loader})).signals), b = vb((await runModel(evlmView(TEXT, {merge: false}).model, {}, {loader})).signals);
  const peak = Math.max(...b.map(Math.abs));
  assert.ok(peak > 300 && a.length === b.length, `pico ${peak}`);
  for (let k = 0; k < b.length; k++) assert.ok(Math.abs(a[k] - b[k]) <= 1e-9 * peak, `VB[${k}]`);
});

test('desligar e religar o pino de feixe no desenho escreve o texto de volta', () => {
  const doc = createEvlmDocument(TEXT);
  const cut = structuredClone(doc.view.model), wire = cut.diagram.wires.find((w) => [w.from, w.to].some((e) => e.componentId === 'LD' && e.portId === 'bus'));
  cut.diagram.wires = cut.diagram.wires.filter((w) => w !== wire);
  applyDiagram(doc, cut, doc.viewRevision);
  const line = () => doc.text.split('\n').find((l) => /LD = load3/.test(l)).trim();
  assert.notEqual(line(), 'LD = load3(bus=bus, nn=gnd)');
  const back = structuredClone(doc.view.model);
  back.diagram.wires.push(wire);
  applyDiagram(doc, back, doc.viewRevision);
  assert.equal(line(), 'LD = load3(bus=bus, nn=gnd)');
  assert.match(doc.text, /bus = electrical\(size=3, conductors='ABC'\)/);
  assert.deepEqual(problems(doc.view), []);
});

test('uma porta desenhada no editor com condutores dá à instância um pino de feixe; um condutor só, ou outro tipo de porta, segue uma porta simples', () => {
  assert.equal(portConductors({portKind: 'e', conductors: 'CBA'}), 'ABC');
  assert.equal(portConductors({conductors: 'ABCN'}), 'ABCN');
  for (const p of [{portKind: 'e', conductors: ''}, {portKind: 'e'}, {portKind: 'e', conductors: 'A'}, {portKind: 'm', conductors: 'ABC'}, {portKind: 'e', conductors: 'AXZ'}]) assert.equal(portConductors(p), null, JSON.stringify(p));
  const comps = [
    {id: 'P1', type: 'port', domainId: 'fastsim', position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {name: 'ac', portKind: 'e', conductors: 'ABC'}},
    {id: 'P2', type: 'port', domainId: 'fastsim', position: {x: 0, y: 100}, rotation: 0, mirror: false, params: {name: 'dc', portKind: 'e', conductors: ''}},
  ];
  const spec = deriveSubSpec('conv', {name: 'conv', diagram: {components: comps, wires: [], junctions: []}});
  assert.deepEqual(spec.ports.map((p) => [p.id, p.kind, p.domain]), [['ac', 'bundle', 'b.e#ABC'], ['dc', 'electrical', 'electrical']]);
  // o tipo do registro diz os lados da instância: `ac=g` são os pinos `ac.A=g.A, ...` da netlist que o motor roda
  const reg = createFastSimRegistry({conv: {name: 'conv', diagram: {components: comps, wires: [], junctions: []}}});
  assert.deepEqual(groupsOf('sub.conv', {}, reg).map((s) => [s.group, s.set]), [['ac', 'ABC']]);
  assert.deepEqual(expandGroupPins('sub.conv', {}, {ac: 'g', dc: 'x'}, reg).ports, {'ac.A': 'g.A', 'ac.B': 'g.B', 'ac.C': 'g.C', dc: 'x'});
  assert.deepEqual(groupsOf('sub.conv', {}), [], 'without the registry of the component, no grouped pin');
});

const portDiagram = (set) => ({name: 'conv', diagram: {components: [{id: 'P1', type: 'port', domainId: 'fastsim', position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {name: 'ac', portKind: 'e', conductors: set}}], wires: [], junctions: []}});

test('dois registros com submodelos de mesmo nome e portas diferentes coexistem: cada um dá os seus lados', () => {
  const a = createFastSimRegistry({conv: portDiagram('ABC')}), b = createFastSimRegistry({conv: portDiagram('AB')}), c = createFastSimRegistry({conv: portDiagram('')});
  assert.deepEqual(groupsOf('sub.conv', {}, a).map((s) => s.set), ['ABC']);
  assert.deepEqual(groupsOf('sub.conv', {}, b).map((s) => s.set), ['AB']);
  assert.deepEqual(groupsOf('sub.conv', {}, c), []);
  assert.deepEqual(groupsOf('sub.conv', {}, a).map((s) => s.set), ['ABC'], 'creating B and C did not change A');
  // toNetlist direto, com a biblioteca crua de cada escopo
  const nl = (set) => toNetlist({netlist: {components: [{id: 'X', type: 'sub.conv', params: {}, ports: {ac: 'g'}}]}}, {conv: portDiagram(set)}).components[0].ports;
  assert.deepEqual(nl('ABC'), {'ac.A': 'g.A', 'ac.B': 'g.B', 'ac.C': 'g.C'});
  assert.deepEqual(nl('AB'), {'ac.A': 'g.A', 'ac.B': 'g.B'});
  assert.deepEqual(nl('ABC'), {'ac.A': 'g.A', 'ac.B': 'g.B', 'ac.C': 'g.C'});
});

test('submodelos locais homônimos com portas diferentes (agrupada num, simples noutro): cada instância liga as suas, e a resposta é a do circuito sem submodelos', async () => {
  const load = (port, body) => `    model load\n      ports\n        bus = ${port}\n      end\n      netlist\n${body.map((l) => `        ${l}\n`).join('')}      end\n    end\n`;
  const SIM = '  simulation = transient(tStop=0.05, dt=0.00002, decimation=1)\n', SRC = "    SRC = vsine3p(Vpk=310, f=60, view='uni', S=bus, Sn=gnd)\n";
  const nested = `evlm 1\nmodel m\n${SIM}  netlist\n${SRC}    T = three(bus=bus)\n    W = one(p=bus.B)\n  end
  model three\n    ports\n      bus = electrical(size=3, conductors='ABC')\n    end\n    netlist\n      LD = load(bus=bus)\n    end
${load("electrical(size=3, conductors='ABC')", ['RA = resistor(p=bus.A, n=gnd, R=2)', 'RB = resistor(p=bus.B, n=gnd, R=3)', 'RC = resistor(p=bus.C, n=gnd, R=4)'])}  end
  model one\n    ports\n      p = electrical()\n    end\n    netlist\n      LD = load(bus=p)\n    end
${load('electrical()', ['RS = resistor(p=bus, n=x, R=5)', 'RX = resistor(p=x, n=gnd, R=5)', 'VX = voltmeter(p=x, n=gnd, v=vx, output=true)'])}  end\nend\n`;
  const flat = `evlm 1\nmodel m\n${SIM}  netlist\n${SRC}    RA = resistor(p=bus.A, n=gnd, R=2)\n    RB = resistor(p=bus.B, n=gnd, R=3)\n    RC = resistor(p=bus.C, n=gnd, R=4)
    RS = resistor(p=bus.B, n=x, R=5)\n    RX = resistor(p=x, n=gnd, R=5)\n    VX = voltmeter(p=x, n=gnd, v=vx, output=true)\n  end\nend\n`;
  const a = evlmView(nested, {merge: false}), b = evlmView(flat, {merge: false});
  assert.deepEqual(problems(a), []);
  const sig = async (m) => { const r = (await runModel(m, {}, {loader})).signals; return r[Object.keys(r).find((k) => /VX/.test(k))]; };
  const x = await sig(a.model), y = await sig(b.model), peak = Math.max(...y.map(Math.abs));
  assert.ok(peak > 150 && x.length === y.length, `pico ${peak}`);
  for (let k = 0; k < y.length; k++) assert.ok(Math.abs(x[k] - y[k]) <= 1e-9 * peak, `VX[${k}]`);
  // o mesmo, desenhado: cada nível com o seu registro
  const v = evlmView(nested), drawn = {format: 'eevl-fastsim-model', version: 1, name: 'm', simulation: v.model.simulation, diagram: v.model.diagram, submodels: v.model.submodels};
  const z = await sig(drawn);
  for (let k = 0; k < y.length; k++) assert.ok(Math.abs(z[k] - y[k]) <= 1e-9 * peak, `desenho VX[${k}]`);
});
