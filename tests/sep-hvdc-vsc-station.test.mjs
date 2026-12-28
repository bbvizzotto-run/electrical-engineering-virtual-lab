// HVDC, entrega 2 (plano 12.1; D14 a D16 de docs/COMPONENTES-PERSONALIZADOS.md): a estação conversora VSC como componente da biblioteca assets/libraries/hvdc.evlib.
// Modelo médio em EMT. O elo ponto a ponto (duas estações e a linha CC resistiva) é conferido pelo que se mede FORA das estações: potência CA de cada uma, tensão e
// corrente CC, e o balanço P_ca1 + P_ca2 = perdas nos reatores + perdas na linha (conversores sem perdas, regime permanente). O resíduo do balanço vem da discretização:
// cai com o passo, na proporção dele (primeira ordem).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {parseLibrary} from '../assets/js/component-library/format.js';
import {readComponent, placeComponent} from '../assets/js/fastsim/component-library.js';
import {checkSepProfile} from '../assets/js/editor/sep-profile.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const LIB = readFileSync(new URL('../assets/libraries/hvdc.evlib', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'eevl-hvdc-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const RL = 0.2, RS = 0.05;   // resistência de cada condutor da linha; resistência do reator de fase (padrão da estação)

/** Elo: rede 1 (400 V, 60 Hz) — S1 — linha CC (PN, 0,2 Ω por condutor) — S2 — rede 2 (400 V, defasada 10°). Medidores fora das estações. */
const link = ({s1 = '', s2 = '', dt = 20e-6} = {}) => `evlm 1
model elo
  hvdc = library('lib/hvdc.evlib')
  simulation = transient(tStop=0.6, dt=${dt})
  netlist
    G1 = vsine3(a=a1, b=b1, c=c1, n=gnd, Vll=400, f=60)
    G2 = vsine3(a=a2, b=b2, c=c2, n=gnd, Vll=400, f=60, phase=10)
    M1 = ammeter(p=a1, n=s1.A, i=i1a, output=true)
    M2 = ammeter(p=b1, n=s1.B, i=i1b, output=true)
    M3 = ammeter(p=c1, n=s1.C, i=i1c, output=true)
    M4 = ammeter(p=a2, n=s2.A, i=i2a, output=true)
    M5 = ammeter(p=b2, n=s2.B, i=i2b, output=true)
    M6 = ammeter(p=c2, n=s2.C, i=i2c, output=true)
    V1 = voltmeter(p=a1, n=gnd, v=v1a, output=true)
    V2 = voltmeter(p=b1, n=gnd, v=v1b, output=true)
    V3 = voltmeter(p=c1, n=gnd, v=v1c, output=true)
    V4 = voltmeter(p=a2, n=gnd, v=v2a, output=true)
    V5 = voltmeter(p=b2, n=gnd, v=v2b, output=true)
    V6 = voltmeter(p=c2, n=gnd, v=v2c, output=true)
    S1 = hvdc.vsc_station(ac=s1, dc=d1, control='vdc', Vdcref=800${s1})
    S2 = hvdc.vsc_station(ac=s2, dc=d2, control='p', Vdcref=800${s2})
    AD = ammeter(p=d1.P, n=x1, i=idc, output=true)
    RP = resistor(p=x1, n=d2.P, R=${RL})
    RN = resistor(p=d2.N, n=d1.N, R=${RL})
    VD1 = voltmeter(p=d1.P, n=d1.N, v=vdc1, output=true)
    VD2 = voltmeter(p=d2.P, n=d2.N, v=vdc2, output=true)
  end
end
`;
const compile = (text) => compileEvlm(text, {engine: FASTSIM_ENGINE, files: {'lib/hvdc.evlib': LIB}});
const errors = (r) => [...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine].map((i) => `${i.code} ${i.message}`);

/** Médias no último sexto (0,1 s = 6 ciclos inteiros de 60 Hz). P e Q entrando em cada estação pelos terminais CA; Q pelas tensões de linha (√3). */
async function measure(opts) {
  const r = compile(link(opts));
  assert.deepEqual(errors(r), []);
  const S = (await runModel(r.model, {}, {loader})).signals, N = S.AD.length, from = Math.round(N * 5 / 6);
  const avg = (f) => { let s = 0; for (let k = from; k < N; k++) s += f(k); return s / (N - from); };
  const ph = (i, k) => [0, 1, 2].map((j) => [S[`V${3 * i + j - 2}`][k], S[`M${3 * i + j - 2}`][k]]);
  const P = (i) => avg((k) => ph(i, k).reduce((s, [v, c]) => s + v * c, 0));
  const Q = (i) => avg((k) => { const [[a, ia], [b, ib], [c, ic]] = ph(i, k); return ((b - c) * ia + (c - a) * ib + (a - b) * ic) / Math.sqrt(3); });
  const I2 = (i) => avg((k) => ph(i, k).reduce((s, [, c]) => s + c * c, 0));
  const losses = RS * (I2(1) + I2(2)) + 2 * RL * avg((k) => S.AD[k] ** 2);
  return {p1: P(1), p2: P(2), q1: Q(1), q2: Q(2), vdc1: avg((k) => S.VD1[k]), vdc2: avg((k) => S.VD2[k]), idc: avg((k) => S.AD[k]), losses};
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

test('a biblioteca do repositório: lida sem erros, id eevl.hvdc, a estação é o único componente e o perfil SEP declarado (EMT, abc) é conferido', () => {
  const r = parseLibrary(LIB);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.library.id, 'eevl.hvdc');
  assert.deepEqual(r.library.components.map((c) => c.name), ['vsc_station']);
  const c = compile(link());
  const subs = c.model.submodels, sub = subs.hvdc_vsc_station;
  assert.deepEqual(sub.sep, {analyses: ['transient'], representations: ['abc']});
  assert.deepEqual(checkSepProfile(sub, subs), {ok: true, profile: {analyses: ['transient'], representations: ['abc']}, issues: []});
  // pela paleta: o bloco do componente vai ao circuito com o mesmo perfil e as portas agrupadas
  const block = LIB.slice(LIB.indexOf('  model vsc_station'), LIB.lastIndexOf('end')).replace(/^ {2}/gm, '');
  const read = readComponent(block);
  assert.equal(read.ok, true, JSON.stringify(read.problems));
  const placed = placeComponent({}, read), copy = placed.submodels[placed.key];
  assert.deepEqual(copy.sep, {analyses: ['transient'], representations: ['abc']});
  assert.equal(checkSepProfile(copy, placed.submodels).ok, true);
});

test('elo, S2 em potência (−10 kW: entrega à rede 2) e S1 na tensão CC: referências seguidas e balanço de energia fechado', async () => {
  const m = await measure({s2: ', Pref=-10e3'});
  near(m.p2, -10e3, 10, 'P de S2 segue Pref');
  near(m.q1, 0, 1, 'Q de S1'); near(m.q2, 0, 1, 'Q de S2');
  near(m.vdc1, 800, 0.1, 'S1 mantém a tensão CC');
  near(m.vdc2, m.vdc1 - 2 * RL * m.idc, 1e-3, 'queda na linha CC');
  assert.ok(m.idc > 0 && m.p1 > 0, 'a potência sai da rede 1 para a rede 2');
  near(m.p1 + m.p2, m.losses, 2e-3 * Math.abs(m.p2), 'P_ca1 + P_ca2 = perdas (reatores e linha)');
});

test('elo no sentido contrário (+8 kW em S2) com reativos nas duas estações', async () => {
  const m = await measure({s2: ', Pref=8e3, Qref=3e3', s1: ', Qref=-2e3'});
  near(m.p2, 8e3, 8, 'P de S2'); near(m.q2, 3e3, 3, 'Q de S2'); near(m.q1, -2e3, 2, 'Q de S1');
  near(m.vdc1, 800, 0.1, 'S1 mantém a tensão CC');
  assert.ok(m.idc < 0 && m.p1 < 0, 'a potência vai da rede 2 para a rede 1');
  near(m.p1 + m.p2, m.losses, 2e-3 * Math.abs(m.p2), 'balanço');
});

test('o resíduo do balanço é de discretização: com passo 4 vezes menor ele cai ao menos 3 vezes', async () => {
  const res = async (dt) => { const m = await measure({s2: ', Pref=-10e3', dt}); return Math.abs(m.p1 + m.p2 - m.losses); };
  const big = await res(20e-6), small = await res(5e-6);
  assert.ok(small * 3 <= big, `${big} -> ${small}`);
});
