// HVDC, entrega 2 (plano 12.1; D12 e D15 de docs/COMPONENTES-PERSONALIZADOS.md): porta agrupada CC de submodelo. `dc = electrical(size=2, conductors='PN')` é uma porta de feixe
// b.d#PN, que liga na linha e na barra CC unifilares e nunca numa porta CA; dentro do submodelo os condutores são `dc.P` e `dc.N`, como `bus.A` numa porta CA.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {anySet, setSystem, bundleDomain} from '../assets/js/evlm/conductors.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {groupsOf, portConductors} from '../assets/js/editor/port-profile.js?v=1.1.183';   // the URL the submodel registry imports: the same module, with the sides it keeps
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-dcport-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const problems = (v) => [...v.problems.syntax, ...v.problems.validation.filter((i) => i.severity === 'error'), ...v.problems.engine];
const codes = (v) => problems(v).map((i) => i.code);

const SUBS = `  model fonte
    ports
      dc = electrical(size=2, conductors='PN')
    end
    netlist
      V1 = vdc(p=dc.P, n=m, V=500)
      V2 = vdc(p=m, n=dc.N, V=500)
      G = ground(p=m)
    end
  end
  model carga
    ports
      dc = electrical(size=2, conductors='PN')
    end
    netlist
      R1 = resistor(p=dc.P, n=x, R=100)
      A1 = ammeter(p=x, n=dc.N, i=i1, output=true)
    end
  end
`;
const TEXT = `evlm 1
model m
  simulation = transient(tStop=0.02, dt=1e-5)
  netlist
    S = fonte(dc=d1)
    L1 = line_dc(P=d1, Q=d2, view='uni', conductors='PN', lineModel='series', len=10, R=0.1, L=1e-3, Lm=0)
    C = carga(dc=d2)
    RG = resistor(p=d2.N, n=gnd, R=1e12)   % o terra da fonte fica dentro dela, que a conferência não vê
  end
${SUBS}end
`;

test('anySet e setSystem: CA por A, B, C e N; CC quando há P, M ou R; o domínio do feixe segue o sistema', () => {
  assert.deepEqual([setSystem('ABC'), setSystem('N'), setSystem('PN'), setSystem('PMN'), setSystem('RP')], ['e', 'e', 'd', 'd', 'd']);
  assert.deepEqual(anySet('NP'), {ok: true, set: 'PN', list: ['P', 'N'], system: 'd'});
  assert.deepEqual(anySet('CBA'), {ok: true, set: 'ABC', list: ['A', 'B', 'C'], system: 'e'});
  assert.equal(anySet('PM').code, 'dc-set-unsupported');
  assert.equal(anySet('PA').ok, false, 'CA e CC nunca no mesmo conjunto');
  assert.deepEqual([bundleDomain('PN').domain, bundleDomain('ABC').domain, bundleDomain('PN', 'e').ok], ['b.d#PN', 'b.e#ABC', false], 'o sistema dado explicitamente não muda');
  assert.equal(portConductors({portKind: 'e', conductors: 'PMN'}), 'PMN');
  assert.deepEqual(groupsOf('port', {portKind: 'e', conductors: 'PR'}), [{group: 'p', set: 'PR', system: 'd', pins: ['p.P', 'p.R'], neutral: null}]);
});

test('no desenho, a instância tem o pino de feixe CC (b.d#PN) e a porta do submodelo também; o texto impresso volta igual e simula', async () => {
  const v = evlmView(TEXT);
  assert.deepEqual(problems(v), []);
  const reg = createFastSimRegistry(v.model.submodels), d = v.model.diagram;
  const pins = (c) => Object.fromEntries(componentPorts(reg, c).map((p) => [p.id, p.domain]));
  assert.deepEqual(pins(d.components.find((c) => c.id === 'C')), {dc: 'b.d#PN'});
  const port = v.model.submodels.carga.diagram.components.find((c) => c.type === 'port' && c.params.name === 'dc');
  assert.equal(port.params.conductors, 'PN');
  assert.deepEqual(pins(port), {p: 'b.d#PN'});
  const {text} = printEvlmModel(v.model);
  assert.match(text, /dc = electrical\(size=2, conductors='PN'\)/);
  assert.deepEqual(problems(evlmView(text)), [], 'o texto impresso do desenho, lido de novo, não tem problemas');
  // ±500 V na fonte, linha série de 1 Ω por condutor (R = 0,1 Ω/km × 10 km) e carga de 100 Ω: i = 1000 / 102
  const s = (await runModel(v.model, {}, {loader})).signals;
  const i = s['C/A1'].at(-1);
  assert.ok(Math.abs(i - 1000 / 102) < 1e-6, `${i}`);
});

test('erros: conjunto CC inválido, CA ligada em CC e conjunto que não bate com size', () => {
  assert.ok(codes(evlmView(TEXT.replace("dc = electrical(size=2, conductors='PN')\n    end\n    netlist\n      V1", "dc = electrical(size=2, conductors='PM')\n    end\n    netlist\n      V1"))).includes('E117'));
  const ac = TEXT.replace("model carga\n    ports\n      dc = electrical(size=2, conductors='PN')", "model carga\n    ports\n      dc = electrical(size=3, conductors='ABC')");
  assert.ok(codes(evlmView(ac)).includes('E118'), 'uma porta CA na rede de uma porta CC é recusada');
  assert.ok(codes(evlmView(TEXT.replace("model fonte\n    ports\n      dc = electrical(size=2, conductors='PN')", "model fonte\n    ports\n      dc = electrical(size=3, conductors='PN')"))).includes('E118'));
});

test('E110: um pino de feixe ligado pelos condutores chega ao gnd por eles; uma ilha sem terra continua acusada', () => {
  const byMembers = `evlm 1
model m
  simulation = transient(tStop=1e-3, dt=1e-5)
  netlist
    C = carga(dc=d2)
    V1 = vdc(p=d2.P, n=gnd, V=500)
    R3 = resistor(p=d2.N, n=gnd, R=1)
  end
${SUBS}end
`;
  assert.deepEqual(codes(evlmView(byMembers)), []);
  const floating = byMembers.replace('V1 = vdc(p=d2.P, n=gnd, V=500)', 'V1 = vdc(p=d2.P, n=fl, V=500)').replace('R3 = resistor(p=d2.N, n=gnd, R=1)', 'R3 = resistor(p=d2.N, n=fl, R=1)');
  assert.ok(codes(evlmView(floating)).includes('E110'));
});
