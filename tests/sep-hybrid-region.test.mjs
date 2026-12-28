// HVDC, entrega 3 (plano 12.1), parte 2: o fluxo híbrido a partir da Região SEP desenhada. Estações conversoras nativas do fluxo (`converter_station`) e linhas CC (`line_dc`) formam a rede
// CC; o resultado vem nas unidades da região. Referências independentes: a raiz da equação do ramo CC, as perdas refeitas na tensão da barra e a resistência de laço da linha.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion, compatibility} from '../assets/js/editor/regions.js';
import {validateFlat} from '../assets/js/fastsim/model.js';
import {groupsOf, groupDomain} from '../assets/js/editor/port-profile.js';
import {flowTables} from '../assets/js/editor/region-flow-model.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-hvdc-flow-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net) => Object.fromEntries(PH.map((k) => [k, net + k]));
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const regionOf = (ids, o = {}) => { const r = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: ids, Sbase: 100e6, mode: 'steady', analysis: 'power-flow', representation: 'positive', ...o}); assert.deepEqual(r.diagnostics, []); return r.region; };
const flow = async (parts, o) => solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), regionOf(parts.map((p) => p.id), o));
const codes = (r) => r.diagnostics.map((d) => d.code);
const LOSS = {la: 1e5, lb: 20, lc: 0.5};
const grid = (id, net) => C(id, 'equivalent_grid', {...abc(net), n: '0'}, {Vn: 230e3, Scc: 5e9, xr: 10});
const station = (id, acNet, dcNet, o = {}) => C(id, 'converter_station', {...abc(acNet), p: `${dcNet}p`, [o.conductors === 'PR' ? 'r' : 'n']: `${dcNet}n`}, {technology: 'mmc', Smax: 600e6, ...LOSS, ...o});
const lineDc = (id, from, to, o = {}) => C(id, 'line_dc', {p: `${from}p`, n: `${from}n`, p2: `${to}p`, n2: `${to}n`}, {conductors: 'PN', lineModel: 'series', len: 100, R: 0.02, L: 1e-3, Lm: 0, ...o});
/** Perdas e balanço de uma estação refeitos à parte, na tensão da barra CA do resultado. */
function checkStation(r, id) {
  const e = r.elements.find((x) => x.id === id), s = e.station, bus = r.buses.find((b) => b.id === e.terminals[0].bus);
  near(s.Vac, bus.V, 1e-6 * bus.V, `${id}: V_ca é a da barra`);
  const I = Math.hypot(s.Pac, s.Qac) / (Math.sqrt(3) * bus.V), P = LOSS.la + LOSS.lb * I + LOSS.lc * I * I;
  near(s.Ploss, P, 1e-6 * P, `${id}: perdas`);
  near(s.Pac + s.Pdc, s.Ploss, 1e-3, `${id}: balanço`);
  near(e.terminals[0].P, s.Pac, 1e-3, `${id}: o terminal CA da estação é P_ca`);
  near(e.terminals[0].Q, s.Qac, 1e-3, `${id}: e Q_ca`);
}

test('elo desenhado: duas redes, duas estações e uma linha CC PN; resistência de laço 2·R·len e tensão CC da estação em potência pela raiz do ramo', async () => {
  const r = await flow([grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', {control: 'p', Pref: 400e6, Qref: 50e6}), station('S2', 'y', 'd2', {control: 'vdc', Vdcref: 640e3}), lineDc('L1', 'd1', 'd2')]);
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  assert.deepEqual(codes(r), []);
  const R = 100 * (0.02 + 0.02), [s1, s2] = ['S1', 'S2'].map((id) => r.elements.find((e) => e.id === id).station);
  near(r.dc.branches[0].I * R, s1.Vdc - s2.Vdc, 1e-6, 'lei de Ohm com a resistência de laço');
  near(s1.Vdc, (640e3 + Math.sqrt(640e3 ** 2 + 4 * R * -s1.Pdc)) / 2, 1e-6, 'raiz do ramo');
  near(s2.Vdc, 640e3, 0);
  for (const id of ['S1', 'S2']) checkStation(r, id);
  near(r.dc.balance.dc, 0, 1e-3, 'rede CC: injeções = perdas');
  near(r.totals.station.P, s1.Pac + s2.Pac, 1e-3, 'totais: o que as estações tiram da rede CA');
  assert.deepEqual(r.dc.buses.map((b) => b.id).sort(), ['S1.p', 'S2.p']);
  // tabelas do painel: estações, barras e linhas CC, nas unidades da região
  const t = flowTables(regionOf(['G1', 'G2', 'S1', 'S2', 'L1'], {units: {power: 'MVA', voltage: 'kV'}}), r);
  assert.deepEqual(t.hvdc.stations.map((x) => [x.name, x.control]), [['S1', 'p'], ['S2', 'vdc']]);
  assert.equal(t.hvdc.stations[0].Pac, '400');
  assert.equal(t.hvdc.dcBuses.find((x) => x.name === 'S2.p').V, '640');
  assert.equal(t.units.Vdc, 'kV');
  assert.equal(t.hvdc.dcLines[0].name, 'L1');
});

test('linha PR (monopolo com retorno): laço len·(R + Rr); e rede de três terminais com estação em droop', async () => {
  const pr = await flow([grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', {control: 'p', Pref: 200e6, conductors: 'PR'}), station('S2', 'y', 'd2', {control: 'vdc', Vdcref: 320e3, conductors: 'PR'}),
    C('L1', 'line_dc', {p: 'd1p', r: 'd1n', p2: 'd2p', r2: 'd2n'}, {conductors: 'PR', lineModel: 'series', len: 100, R: 0.02, Rr: 0.05, L: 1e-3, Lr: 1e-3, Lm: 0})]);
  assert.equal(pr.ok, true, JSON.stringify(pr.diagnostics));
  const [a, b] = ['S1', 'S2'].map((id) => pr.elements.find((e) => e.id === id).station);
  near(pr.dc.branches[0].I * 100 * (0.02 + 0.05), a.Vdc - b.Vdc, 1e-6, 'laço PR');
  const three = await flow([grid('G1', 'x'), grid('G2', 'y'), grid('G3', 'z'), station('S1', 'x', 'd1', {control: 'droop', Pref: 0, Vdcref: 640e3, k: 2000}),
    station('S2', 'y', 'd2', {control: 'p', Pref: 250e6}), station('S3', 'z', 'd3', {control: 'droop', Pref: 0, Vdcref: 640e3, k: 1000}), lineDc('L12', 'd1', 'd2'), lineDc('L23', 'd2', 'd3')]);
  assert.equal(three.ok, true, JSON.stringify(three.diagnostics));
  for (const id of ['S1', 'S2', 'S3']) checkStation(three, id);
  const s1 = three.elements.find((e) => e.id === 'S1').station;
  near(-s1.Pdc, -LOSS.la + 2000 * (640e3 - s1.Vdc), 1, 'lei do droop');
});

test('diagnósticos: ABC, ilha sem referência, retorno trocado, componente de fora ligado à rede CC; sem modelo no tempo', async () => {
  const base = [grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', {control: 'p', Pref: 1e8}), station('S2', 'y', 'd2', {control: 'vdc', Vdcref: 640e3}), lineDc('L1', 'd1', 'd2')];
  assert.ok(codes(await flow(base, {representation: 'abc'})).includes('flow-hvdc-positive'));
  const none = await flow(base.map((p) => (p.id === 'S2' ? {...p, params: {...p.params, control: 'p', Pref: -1e8}} : p)));
  assert.equal(none.ok, false); assert.ok(codes(none).includes('flow-dc-island-no-reference'), JSON.stringify(codes(none)));
  const swapped = await flow(base.map((p) => (p.id === 'L1' ? {...p, ports: {...p.ports, n2: 'other'}} : p)));
  assert.ok(codes(swapped).includes('flow-dc-return'), JSON.stringify(codes(swapped)));
  const parts = [...base, C('RX', 'resistor', {p: 'd2p', n: '0'}, {R: 1e6})], outside = solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), regionOf(base.map((p) => p.id)));
  assert.ok(codes(outside).includes('flow-boundary'), JSON.stringify(codes(outside)));
  const flat = () => { const c = station('S1', 'x', 'd1'); return {components: [c], nets: [...new Set(Object.values(c.ports))].map((id) => ({id, ports: []}))}; };
  const v = validateFlat(flat());
  assert.ok(v.errors.some((e) => /só existe no fluxo de potência/.test(e)), v.errors.join('\n'));
  assert.equal(validateFlat(flat(), {flow: true}).errors.some((e) => /fluxo de potência/.test(e)), false);
});

test('na região: só no fluxo em sequência positiva; portas unifilares S (b.e#ABC) e D (b.d#<conjunto>)', () => {
  assert.deepEqual(compatibility('converter_station', {id: 'r', mode: 'steady', analysis: 'power-flow', representation: 'positive'}), {ok: true});
  assert.equal(compatibility('converter_station', {id: 'r', mode: 'steady', analysis: 'power-flow', representation: 'abc'}).ok, false);
  assert.equal(compatibility('converter_station', {id: 'r', mode: 'emt', analysis: 'transient', representation: 'single'}).ok, false);
  assert.deepEqual(groupsOf('converter_station', {view: 'uni', conductors: 'PMN'}).map((s) => [s.group, groupDomain(s)]), [['S', 'b.e#ABC'], ['D', 'b.d#PMN']]);
});

test('topologia dos condutores CC: curto P–N no terminal, cruzamento entre barras, PMN sem M ou com M no P, fase CA na rede CC; nada ligado à rede CC é ignorado', async () => {
  const base = [grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', {control: 'p', Pref: 1e8}), station('S2', 'y', 'd2', {control: 'vdc', Vdcref: 640e3}), lineDc('L1', 'd1', 'd2')];
  const set = (id, ports) => base.map((p) => (p.id === id ? {...p, ports: {...p.ports, ...ports}} : p));
  const has = async (parts, code) => { const r = await flow(parts); assert.equal(r.ok, false, code); assert.ok(codes(r).includes(code), `${code}: ${JSON.stringify(codes(r))}`); };
  // S2.n e L1.n2 na mesma rede de S2.p e L1.p2: os polos em curto, sem tensão entre eles
  await has(set('S2', {n: 'd2p'}).map((p) => (p.id === 'L1' ? {...p, ports: {...p.ports, n2: 'd2p'}} : p)), 'flow-dc-short');
  // a ponta 2 da linha com P e N trocados: o P de uma barra é o retorno da outra
  await has(set('L1', {p2: 'd2n', n2: 'd2p'}), 'flow-dc-crossed');
  // um polo numa fase CA
  await has(set('S2', {n: 'ya'}).map((p) => (p.id === 'L1' ? {...p, ports: {...p.ports, n2: 'ya'}} : p)), 'flow-dc-ac');
  // PMN: o M é conferido (solto, ou no P)
  const pmn = [grid('G1', 'x'), grid('G2', 'y'), station('S1', 'x', 'd1', {control: 'p', Pref: 1e8, conductors: 'PMN'}), station('S2', 'y', 'd2', {control: 'vdc', Vdcref: 640e3, conductors: 'PMN'}),
    lineDc('L1', 'd1', 'd2', {conductors: 'PMN', Rr: 0.02, Lr: 1e-3})].map((p) => (p.type === 'converter_station' ? {...p, ports: {...p.ports, m: `d${p.id.at(-1)}m`}} : p.id === 'L1' ? {...p, ports: {...p.ports, m: 'd1m', m2: 'd2m'}} : p));
  const ok = await flow(pmn);
  assert.equal(ok.ok, true, JSON.stringify(ok.diagnostics));
  await has(pmn.map((p) => (p.id === 'S2' ? {...p, ports: {...p.ports, m: 'd2p'}} : p)), 'flow-dc-short');
  await assert.rejects(flow(pmn.map((p) => (p.id === 'S2' ? {...p, ports: Object.fromEntries(Object.entries(p.ports).filter(([k]) => k !== 'm'))} : p))), /S2\.m: porta não conectada/, 'M solto: o modelo já o recusa');
  // um resistor entre os polos, DENTRO da região: recusado com o tipo, em vez de ignorado
  await has([...base, C('RX', 'resistor', {p: 'd2p', n: 'd2n'}, {R: 1e3})], 'flow-unsupported');
  // retorno aterrado numa ponta só: a referência comum não é fronteira nem componente ignorado
  const grounded = [...base, C('GR', 'ground', {p: 'd2n'}, {})];
  const g = await flow(grounded);
  assert.equal(g.ok, true, JSON.stringify(g.diagnostics));
});

test('retornos unidos na mesma ilha CC (a mesma rede de retorno nas duas barras, ou aterrado nas duas pontas) são recusados, em PN e em PR; um aterramento só, ou elos separados aterrados cada um uma vez, valem', async () => {
  const link = (o = {}, k = '') => {
    const r = o.conductors === 'PR' ? 'r' : 'n';
    const L = lineDc(`L1${k}`, `d1${k}`, `d2${k}`, o);
    if (r === 'r') L.ports = {p: `d1${k}p`, r: `d1${k}n`, p2: `d2${k}p`, r2: `d2${k}n`};
    return [grid(`G1${k}`, `x${k}`), grid(`G2${k}`, `y${k}`), station(`S1${k}`, `x${k}`, `d1${k}`, {control: 'p', Pref: 1e8, ...o}), station(`S2${k}`, `y${k}`, `d2${k}`, {control: 'vdc', Vdcref: 640e3, ...o}), L];
  };
  const retNet = (parts, from, to) => parts.map((p) => ({...p, ports: Object.fromEntries(Object.entries(p.ports).map(([k, v]) => [k, v === from ? to : v]))}));
  for (const o of [{}, {conductors: 'PR', Rr: 0.02, Lr: 1e-3}]) {
    const tag = o.conductors ?? 'PN';
    // S1.n, S2.n, L1.n e L1.n2 na mesma rede: o retorno da linha fica contornado
    const shared = await flow(retNet(link(o), 'd2n', 'd1n'));
    assert.equal(shared.ok, false, tag);
    assert.ok(codes(shared).includes('flow-dc-shared-return'), `${tag}: ${JSON.stringify(codes(shared))}`);
    // aterrado nas duas pontas: as duas referências são o mesmo retorno ideal
    const twice = await flow([...link(o), C('GA', 'ground', {p: 'd1n'}, {}), C('GB', 'ground', {p: 'd2n'}, {})]);
    assert.ok(codes(twice).includes('flow-dc-shared-return'), `${tag} duas terras: ${JSON.stringify(codes(twice))}`);
    // uma terra só
    const once = await flow([...link(o), C('GA', 'ground', {p: 'd1n'}, {})]);
    assert.equal(once.ok, true, `${tag} uma terra: ${JSON.stringify(once.diagnostics)}`);
  }
  // dois elos separados, cada um aterrado numa ponta: ilhas diferentes, nada é unido
  const two = await flow([...link({}, 'a'), ...link({}, 'b'), C('GA', 'ground', {p: 'd1an'}, {}), C('GB', 'ground', {p: 'd1bn'}, {})]);
  assert.equal(two.ok, true, JSON.stringify(two.diagnostics));
});
