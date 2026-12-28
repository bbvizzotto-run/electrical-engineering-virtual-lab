// P2 (D13, docs/COMPONENTES-PERSONALIZADOS.md): a moldura unifilar de um componente. `single = box(width=, height=, label=)` em `external` e os desenhos com
// `view='single'` são o símbolo da instância no perfil unifilar (`view=uni`), como o `view` de um componente nativo: inserida numa região unifilar, ou levada para ela,
// a instância passa a desenhar essa moldura, com os mesmos pinos (agrupados ou não) nas bordas dela. O circuito não muda.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {symbolFromExternal} from '../assets/js/evlm/symbol-drawings.js';
import {externalFromState, symbolDocument} from '../assets/js/evlm/symbol-edit.js';
import {createFastSimRegistry, deriveSubSpec} from '../assets/js/fastsim/submodel.js';
import {sizedSubSpec} from '../assets/js/editor/domains/fastsim-display-areas.js?v=1.1.183';
import {planTransfer} from '../assets/js/editor/transfer.js?v=1.1.183';
import {componentPorts} from '../assets/js/editor/document.js?v=1.1.183';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-single-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

const EXT = `    external
      symbol = box(width=120, height=80, label='Carga')
      single = box(width=40, height=40, label='Z')
      Z1 = line(points=[10 10; 30 30], view='single')
      L1 = line(points=[20 20; 100 20])
    end
`;
const text = (ld = 'view=uni', ext = EXT) => `evlm 1\nmodel m\n  simulation = transient(tStop=0.02, dt=0.00002, decimation=1)\n  netlist\n    SRC = vsine3p(Vpk=310, f=60, view='uni', S=bus, Sn=gnd)
    LD = load3(bus=bus, nn=gnd${ld ? `, ${ld}` : ''})\n    L2 = load3(bus=bus, nn=gnd)\n  end\n  model load3\n    ports\n      bus = electrical(size=3, conductors='ABC')\n      nn = electrical()\n    end
    netlist\n      RA = resistor(p=bus.A, n=nn, R=2)\n      RB = resistor(p=bus.B, n=nn, R=3)\n      RC = resistor(p=bus.C, n=nn, R=4)\n      VB = voltmeter(p=bus.B, n=nn, v=vb, output=true)\n    end\n${ext}  end\nend\n`;
const problems = (v) => [...v.problems.syntax, ...v.problems.validation, ...v.problems.engine];

test('external lê a moldura single e os desenhos dela; um desenho de view=single sem a moldura fica de fora, com o nome', () => {
  const r = symbolFromExternal([{type: 'box', name: 'symbol', width: 120, height: 80}, {type: 'box', name: 'single', width: 40, height: 40, label: 'Z'},
    {type: 'line', name: 'Z1', points: [[10, 10], [30, 30]], view: 'single'}, {type: 'line', name: 'L1', points: [[20, 20], [100, 20]]}]);
  assert.deepEqual(r.symbol.single, {width: 40, height: 40, label: 'Z'});
  assert.deepEqual(r.symbol.drawings.map((d) => [d.id, d.view ?? null]), [['Z1', 'single'], ['L1', null]]);
  assert.deepEqual(r.lost, []);
  const alone = symbolFromExternal([{type: 'line', name: 'Z1', points: [[10, 10], [30, 30]], view: 'single'}, {type: 'box', name: 'single', width: 5}]);
  assert.deepEqual(alone.lost, ['single.width']);
  assert.deepEqual(symbolFromExternal([{type: 'line', name: 'Z1', points: [[10, 10], [30, 30]], view: 'single'}]).lost, ['Z1']);
});

test('a instância com view=uni usa a moldura single: tamanho, desenhos, título e os mesmos pinos nas bordas dela', () => {
  const v = evlmView(text());
  assert.deepEqual(problems(v), []);
  const spec = deriveSubSpec('load3', v.model.submodels.load3);
  assert.deepEqual([spec.W, spec.H, spec.title, spec.drawings.map((d) => d.id)], [120, 80, 'Carga', ['L1']]);
  assert.deepEqual([spec.single.W, spec.single.H, spec.single.title, spec.single.drawings.map((d) => d.id)], [40, 40, 'Z', ['Z1']]);
  const uni = sizedSubSpec(spec, {view: 'uni'}), conv = sizedSubSpec(spec, {view: 'conv'});
  assert.deepEqual(uni.ports.map((p) => [p.id, p.side, p.offset.x, p.offset.y, p.domain]), [['bus', 'l', 0, 20, 'b.e#ABC'], ['nn', 'r', 40, 20, 'electrical']]);
  assert.deepEqual(conv.ports.map((p) => [p.id, p.offset.x]), [['bus', 0], ['nn', 120]]);
  // o registro: a instância tem o `view` oculto só quando o submodelo tem a moldura
  const reg = createFastSimRegistry(v.model.submodels);
  assert.equal(reg.getType('sub.load3').params.view.default, 'conv');
  assert.equal(createFastSimRegistry(evlmView(text('', EXT.replace(/ {6}single = .*\n/, '').replace(/ {6}Z1 = .*\n/, ''))).model.submodels).getType('sub.load3').params.view, undefined);
  const ld = v.model.diagram.components.find((c) => c.id === 'LD'), l2 = v.model.diagram.components.find((c) => c.id === 'L2');
  assert.equal(ld.params.view, 'uni');
  assert.deepEqual(componentPorts(reg, ld).map((p) => p.offset.x), [0, 40]);
  assert.deepEqual(componentPorts(reg, l2).map((p) => p.offset.x), [0, 120]);
});

test('o texto escreve view=uni só na instância unifilar, e lido de novo é o mesmo; view com outro valor é erro', () => {
  const v = evlmView(text()), {text: printed} = printEvlmModel(v.model);
  assert.match(printed, /LD = load3\([^)]*view=uni/);
  assert.doesNotMatch(printed, /L2 = load3\([^)]*view=/);
  assert.match(printed, /single = box\(width=40, height=40, label='Z'\)/);
  assert.match(printed, /Z1 = line\([^)]*view='single'\)/);
  const again = evlmView(printed);
  assert.deepEqual(problems(again), []);
  assert.equal(printEvlmModel(again.model).text, printed);
  const bad = validateEvlm(text('view=one'), {engine: FASTSIM_ENGINE}).issues.filter((d) => d.severity === 'error');
  assert.ok(bad.some((d) => /view/.test(d.message)), JSON.stringify(bad));
});

test('a moldura só muda o desenho: o circuito com as duas instâncias em uni simula como com as duas em conv', async () => {
  const run = async (src) => { const s = (await runModel(evlmView(src, {merge: false}).model, {}, {loader})).signals; return Object.keys(s).filter((k) => /VB/.test(k)).sort().map((k) => s[k]); };
  const a = await run(text()), b = await run(text(''));
  assert.equal(a.length, 2);
  for (let i = 0; i < 2; i++) { assert.ok(a[i].length > 100); for (let k = 0; k < a[i].length; k++) assert.equal(a[i][k], b[i][k]); }
});

test('trocar o perfil de uma instância no desenho escreve view=uni no texto, e voltar a conv o tira', () => {
  const doc = createEvlmDocument(text(''));
  const line = () => doc.text.split('\n').find((l) => /L2 = load3/.test(l)).trim();
  const e1 = structuredClone(doc.view.model);
  e1.diagram.components.find((c) => c.id === 'L2').params.view = 'uni';
  applyDiagram(doc, e1, doc.viewRevision);
  assert.match(line(), /view=uni\b/);
  assert.deepEqual(problems(doc.view), []);
  const e2 = structuredClone(doc.view.model);
  e2.diagram.components.find((c) => c.id === 'L2').params.view = 'conv';
  applyDiagram(doc, e2, doc.viewRevision);
  assert.doesNotMatch(line(), /view=/);
});

test('levar a instância para uma região unifilar troca só a moldura (set-view, sem mexer nos fios); sem moldura single, ela só se move', () => {
  const v = evlmView(text('')), reg = createFastSimRegistry(v.model.submodels), state = v.model.diagram;
  const plan = planTransfer(state, ['L2'], 'uni', {registry: reg});
  assert.deepEqual(plan.items.map((i) => [i.id, i.change, i.from, i.to, i.sides.length]), [['L2', 'set-view', 'conv', 'uni', 0]]);
  assert.equal(plan.ok, true);
  const bare = evlmView(text('', '')), breg = createFastSimRegistry(bare.model.submodels);
  assert.deepEqual(planTransfer(bare.model.diagram, ['L2'], 'uni', {registry: breg}).items.map((i) => i.change), ['move']);
});

test('editar o símbolo no Canvas guarda a moldura single e os desenhos dela como estão', () => {
  const ext = evlmView(text()).model.submodels.load3.external;
  const state = symbolDocument(ext, {format: 'eevl-editor-document', version: 5, domain: 'fastsim', components: [], junctions: [], wires: [], meta: {}, counters: {component: {}, wire: 0, junction: 0}});
  const back = externalFromState(state, ext, ['bus', 'nn']);
  assert.deepEqual(back.symbol.single, {width: 40, height: 40, label: 'Z'});
  assert.ok(back.symbol.drawings.some((d) => d.id === 'Z1' && d.view === 'single'));
});

test('os desenhos condicionais da moldura do símbolo não passam para a unifilar (nem as portas condicionais dela)', () => {
  const ext = EXT.replace("      L1 = line(points=[20 20; 100 20])\n", "      L1 = line(points=[20 20; 100 20])\n      L2 = line(points=[20 40; 100 40], when=k == 1)\n");
  const src = text('view=uni', ext).replace("      nn = electrical()\n    end\n", "      nn = electrical()\n    end\n    parameters\n      k = param(1)\n    end\n");
  const v = evlmView(src);
  assert.deepEqual(problems(v).filter((p) => p.severity === 'error'), []);
  const spec = deriveSubSpec('load3', v.model.submodels.load3);
  assert.ok(spec.drawn, 'the symbol has a drawing of one value only');
  assert.deepEqual(sizedSubSpec(spec, {view: 'uni', k: '1'}).drawings.map((d) => d.id), ['Z1']);
  assert.deepEqual(sizedSubSpec(spec, {view: 'conv', k: '1'}).drawings.map((d) => d.id), ['L1', 'L2']);
  assert.deepEqual(sizedSubSpec(spec, {view: 'conv', k: '2'}).drawings.map((d) => d.id), ['L1']);
});

test('um modelo com parâmetro view: a moldura single não vale (W211), o parâmetro continua do modelo, e inserir ou transferir não o muda', async () => {
  const src = text("view=2").replace("      nn = electrical()\n    end\n", "      nn = electrical()\n    end\n    parameters\n      view = param(1)\n    end\n").replace('RA = resistor(p=bus.A, n=nn, R=2)', 'RA = resistor(p=bus.A, n=x, R=2*view)\n      RX = resistor(p=x, n=nn, R=2)\n      VX = voltmeter(p=x, n=nn, v=vx, output=true)');
  const v = evlmView(src);
  assert.deepEqual(problems(v).filter((p) => p.severity === 'error'), []);
  assert.ok(v.problems.validation.some((p) => p.code === 'W211' && /single/.test(p.message)), JSON.stringify(v.problems.validation));
  const reg = createFastSimRegistry(v.model.submodels), t = reg.getType('sub.load3');
  assert.equal(t.singleFrame, undefined);
  assert.equal(t.params.view.hidden, undefined, 'the field is the parameter of the model');
  const spec = deriveSubSpec('load3', v.model.submodels.load3);
  assert.equal(spec.single, undefined);
  assert.equal(sizedSubSpec(spec, {view: 'uni'}).W, 120, 'no other frame');
  assert.deepEqual(planTransfer(v.model.diagram, ['LD'], 'uni', {registry: reg}).items.map((i) => i.change), ['move'], 'the transfer leaves the parameter alone');
  // the text keeps view=2 as the parameter, and the circuit uses it: RA = 4 Ω in LD, 2 Ω in L2 (the divider RA, RX gives another voltage at x)
  const printed = printEvlmModel(v.model).text;
  assert.match(printed, /LD = load3\([^)]*view=2/);
  const run = async (s) => { const r = (await runModel(evlmView(s, {merge: false}).model, {}, {loader})).signals; return Object.keys(r).filter((k) => /^LD.*VX/.test(k)).map((k) => r[k]); };
  const a = await run(src), b = await run(src.replace('view=2', 'view=1'));
  assert.equal(a.length, 1);
  const peak = (y) => Math.max(...y.map(Math.abs));
  assert.ok(Math.abs(peak(a[0]) / peak(b[0]) - (2 / 6) / (2 / 4)) < 0.01, `view=2 changes LD, as a parameter does: ${peak(a[0])} ${peak(b[0])}`);
});

test('um modelo com parâmetro view e sem external lê e simula (sem moldura nenhuma)', async () => {
  const src = text('view=2', '').replace("      nn = electrical()\n    end\n", "      nn = electrical()\n    end\n    parameters\n      view = param(1)\n    end\n").replace('R=2)', 'R=2*view)');
  const v = evlmView(src, {merge: false});
  assert.deepEqual(problems(v), []);
  assert.equal(v.canSimulate, true);
  const s = (await runModel(v.model, {}, {loader})).signals;
  assert.ok(Object.keys(s).some((k) => /VB/.test(k)));
});

test('um submodelo com porta chamada view: a moldura single não vale (W211), o pino continua sendo o pino, e o texto não ganha um segundo view', () => {
  const src = `evlm 1\nmodel m\n  simulation = transient(tStop=0.01, dt=0.00002)\n  netlist\n    V1 = vdc(p=a, n=gnd, V=10)\n    X = blk(view=a, ref=gnd)\n  end
  model blk\n    ports\n      view = electrical()\n      ref = electrical()\n    end\n    netlist\n      R1 = resistor(p=view, n=ref, R=10)\n    end
    external\n      symbol = box(width=80, height=60)\n      single = box(width=40, height=40)\n      Z1 = line(points=[0 0; 40 40], view='single')\n    end\n  end\nend\n`;
  const v = evlmView(src);
  assert.deepEqual(problems(v).filter((p) => p.severity === 'error'), []);
  assert.ok(v.problems.validation.some((p) => p.code === 'W211' && /single/.test(p.message)), JSON.stringify(v.problems.validation));
  const reg = createFastSimRegistry(v.model.submodels);
  assert.equal(reg.getType('sub.blk').singleFrame, undefined);
  assert.equal(reg.getType('sub.blk').params.view, undefined, 'no hidden field over the pin');
  assert.equal(deriveSubSpec('blk', v.model.submodels.blk).single, undefined);
  assert.deepEqual(planTransfer(v.model.diagram, ['X'], 'uni', {registry: reg}).items.map((i) => i.change), ['move']);
  const printed = printEvlmModel(v.model).text, line = printed.split('\n').find((l) => /X = blk\(/.test(l));
  assert.equal((line.match(/\bview=/g) ?? []).length, 1, line);
  assert.deepEqual(problems(evlmView(printed)).filter((p) => p.severity === 'error'), []);
});
