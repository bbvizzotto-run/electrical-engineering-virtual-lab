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
import {checkSepProfile, sepProfileProviderFor} from '../assets/js/editor/sep-profile.js';
import {compatibility, setSepProfileProvider} from '../assets/js/editor/regions.js?v=1.1.183';   // the URL sep-profile.js imports: the same module, with the provider it keeps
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
/** Média e balanço no regime: sinais da última simulação de `measure`. */
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

test('a biblioteca do repositório: lida sem erros, id eevl.hvdc, a estação é o único componente e o perfil SEP declarado (EMT, unifilar e abc) é conferido', () => {
  const r = parseLibrary(LIB);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.library.id, 'eevl.hvdc');
  assert.deepEqual(r.library.components.map((c) => c.name), ['vsc_station']);
  const c = compile(link());
  const subs = c.model.submodels, sub = subs.hvdc_vsc_station;
  const SEP = {analyses: ['transient'], representations: ['single', 'abc']};
  assert.deepEqual(sub.sep, SEP);
  assert.deepEqual(checkSepProfile(sub, subs), {ok: true, profile: SEP, issues: []});
  // pela paleta: o bloco do componente vai ao circuito com o mesmo perfil e as portas agrupadas
  const block = LIB.slice(LIB.indexOf('  model vsc_station'), LIB.lastIndexOf('end')).replace(/^ {2}/gm, '');
  const read = readComponent(block);
  assert.equal(read.ok, true, JSON.stringify(read.problems));
  const placed = placeComponent({}, read), copy = placed.submodels[placed.key];
  assert.deepEqual(copy.sep, SEP);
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

// ---- limites do modelo médio: tensão CC baixa (revisão da #943) ----
// A modulação é limitada a |m| <= 1, com e = m·vdc/2 e idc = 0,75·(m·i): a potência que sai pelos terminais CA do conversor é a que entra na rede CC com qualquer vdc,
// inclusive perto de zero. Conferido pelo balanço de energia medido fora da estação, amostra a amostra (trapézio), com os estados de energia dela (reatores e capacitores).
const LOW = ({load, dt}) => `evlm 1
model baixa
  hvdc = library('lib/hvdc.evlib')
  simulation = transient(tStop=0.3, dt=${dt}, decimation=1)
  netlist
    G1 = vsine3(a=a1, b=b1, c=c1, n=gnd, Vll=400, f=60)
    M1 = ammeter(p=a1, n=s.A, i=i1a, output=true)
    M2 = ammeter(p=b1, n=s.B, i=i1b, output=true)
    M3 = ammeter(p=c1, n=s.C, i=i1c, output=true)
    V1 = voltmeter(p=a1, n=gnd, v=v1a, output=true)
    V2 = voltmeter(p=b1, n=gnd, v=v1b, output=true)
    V3 = voltmeter(p=c1, n=gnd, v=v1c, output=true)
    S = hvdc.vsc_station(ac=s, dc=d, control='p', Pref=10e3, Vdcref=800, mlim=ml)
    PL = probe(u=ml, name='mlim')
    AP = ammeter(p=d.P, n=x, i=ip, output=true)
    AN = ammeter(p=d.N, n=y, i=in, output=true)
    RD = resistor(p=x, n=y, R=${load})
    VP = voltmeter(p=d.P, n=gnd, v=vp, output=true)
    VN = voltmeter(p=d.N, n=gnd, v=vn, output=true)
  end
end
`;
const LS = 5e-3, CS = 4e-3;   // reator de fase e cada capacitor CC (2·Cdc) da estação, nos valores padrão
const reactors = (S, st, k) => ['AA', 'AB', 'AC'].reduce((s, m) => s + S[`${st}/${m}`][k] ** 2, 0);
const pac = (S, first, k) => [0, 1, 2].reduce((s, j) => s + S[`V${first + j}`][k] * S[`M${first + j}`][k], 0);
/** ∫ f dt pelo trapézio e o maior ∫|f| dt de uma lista de potências, de `from` ao fim. */
const integrate = (N, h, from, f) => { let s = 0; for (let k = from; k < N - 1; k++) s += 0.5 * h * (f(k) + f(k + 1)); return s; };

async function lowRun(load, dt) {
  const r = compile(LOW({load, dt}));
  assert.deepEqual(errors(r), []);
  const S = (await runModel(r.model, {}, {loader})).signals, N = S.AP.length, from = Math.round(N / 2);
  const E = (k) => 0.5 * LS * reactors(S, 'S', k) + 0.5 * CS * (S.VP[k] ** 2 + S.VN[k] ** 2);
  const net = (k) => pac(S, 1, k) - RS * reactors(S, 'S', k) - (S.VP[k] * S.AP[k] + S.VN[k] * S.AN[k]);
  return {vdc: S.VP[N - 1] - S.VN[N - 1], mlim: S.mlim.slice(from), residual: integrate(N, dt, from, net) - (E(N - 1) - E(from)), scale: integrate(N, dt, from, (k) => Math.abs(pac(S, 1, k)))};
}

test('tensão CC baixa (carga de 0,5 Ω e quase curto de 1 mΩ): a modulação chega ao limite e a energia continua conservada', async () => {
  for (const load of [0.5, 1e-3]) {
    const m = await lowRun(load, 20e-6);
    assert.ok(m.mlim.every((x) => x === 1), `${load} Ω: o limite de modulação age e é sinalizado`);
    assert.ok(Math.abs(m.residual) <= 1e-3 * m.scale, `${load} Ω: ${m.residual} J de ${m.scale} J`);
  }
  for (const load of [0.5, 1e-3]) {
    const coarse = await lowRun(load, 20e-6), fine = await lowRun(load, 5e-6);
    if (load < 0.01) assert.ok(coarse.vdc > 0 && coarse.vdc < 1, `abaixo de 1 V: ${coarse.vdc}`);
    assert.ok(Math.abs(fine.residual) * 3 <= Math.abs(coarse.residual), `${load} Ω, resíduo de discretização: ${coarse.residual} -> ${fine.residual}`);
  }
});

test('no regime nominal a modulação fica abaixo do limite', async () => {
  const r = compile(link({s2: ', Pref=-10e3'}).replace('S2 = hvdc.vsc_station(ac=s2, dc=d2,', 'S2 = hvdc.vsc_station(ac=s2, dc=d2, mlim=ml2,').replace('  end\nend', "    PL = probe(u=ml2, name='mlim2')\n  end\nend"));
  assert.deepEqual(errors(r), []);
  const s = (await runModel(r.model, {}, {loader})).signals.mlim2;
  assert.ok(s.slice(Math.round(s.length / 6)).every((x) => x === 0));
});

// ---- elo integrado: linha CC unifilar na região EMT, contra o circuito convencional, e balanço de energia no transitório ----
// Duas estações, linha CC série (R = 0,2 Ω e L = 1 mH por condutor) e, em t = 0,3 s, uma carga CC de 100 Ω ligada no terminal de S2. No unifilar a linha liga pelas
// portas agrupadas (P, Q) e fica numa Região SEP EMT com as estações; no convencional a mesma linha tem os pinos por condutor. Sinais externos iguais ponto a ponto.
const integrated = ({uni, dt}) => `evlm 1
model elo_integrado
  hvdc = library('lib/hvdc.evlib')
  simulation = transient(tStop=0.6, dt=${dt}, decimation=1)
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
    S1 = hvdc.vsc_station(ac=s1, dc=d1, control='vdc', Vdcref=800)
    S2 = hvdc.vsc_station(ac=s2, dc=d2, control='p', Pref=-10e3, Vdcref=800)
${uni ? `    AP = ammeter(p=d1.P, n=e1.P, i=ilp, output=true)
    AN = ammeter(p=d1.N, n=e1.N, i=iln, output=true)
    L1 = line_dc(P=e1, Q=d2, view='uni', conductors='PN', lineModel='series', len=10, R=0.02, L=1e-4, Lm=0)`
    : `    AP = ammeter(p=d1.P, n=e1p, i=ilp, output=true)
    AN = ammeter(p=d1.N, n=e1n, i=iln, output=true)
    L1 = line_dc(p=e1p, n=e1n, p2=d2.P, n2=d2.N, conductors='PN', lineModel='series', len=10, R=0.02, L=1e-4, Lm=0)`}
    ST = step(y=on, t0=0.3, before=0, after=1)
    SW = switch(p=d2.P, n=z, g=on, Ron=1e-3, Roff=1e9)
    AL = ammeter(p=z, n=w, i=iload, output=true)
    RD = resistor(p=w, n=d2.N, R=100)
    VP1 = voltmeter(p=d1.P, n=gnd, v=vp1, output=true)
    VN1 = voltmeter(p=d1.N, n=gnd, v=vn1, output=true)
    VP2 = voltmeter(p=d2.P, n=gnd, v=vp2, output=true)
    VN2 = voltmeter(p=d2.N, n=gnd, v=vn2, output=true)
  end
  drawings
    SEP1 = sep_region(label='Elo HVDC', mode=emt, members=['S1', 'S2', 'AP', 'AN', 'L1'], width=600, height=300, x=0, y=0)
  end
end
`;
const RLINE = 0.2, LLINE = 1e-3;
async function integratedRun(uni, dt) {
  const r = compile(integrated({uni, dt}));
  assert.deepEqual(errors(r), []);
  return {r, S: (await runModel(r.model, {}, {loader})).signals};
}
/**
 * Resíduo de ∫(P_ca1 + P_ca2 − perdas − carga CC) dt − ΔE de 0,29 s a 0,33 s: o degrau de carga em 0,3 s e o afundamento da tensão CC que ele causa, quando a energia
 * armazenada (sobretudo nos capacitores) muda dezenas de joules. Fora do transitório ΔE volta a quase zero e o balanço não distinguiria um erro de energia.
 */
function transientBalance(S, dt) {
  const from = Math.round(0.29 / dt), to = Math.round(0.33 / dt);
  const E = (k) => 0.5 * LS * (reactors(S, 'S1', k) + reactors(S, 'S2', k)) + 0.5 * CS * (S.VP1[k] ** 2 + S.VN1[k] ** 2 + S.VP2[k] ** 2 + S.VN2[k] ** 2) + 0.5 * LLINE * (S.AP[k] ** 2 + S.AN[k] ** 2);
  const net = (k) => pac(S, 1, k) + pac(S, 4, k) - RS * (reactors(S, 'S1', k) + reactors(S, 'S2', k)) - RLINE * (S.AP[k] ** 2 + S.AN[k] ** 2) - (S.VP2[k] - S.VN2[k]) * S.AL[k];
  const dE = E(to) - E(from);
  return {residual: integrate(to + 1, dt, from, net) - dE, dE};
}

test('elo integrado: a região EMT aceita as estações e a linha CC unifilar, e o unifilar simula igual ao convencional, ponto a ponto', async () => {
  const uni = await integratedRun(true, 20e-6), conv = await integratedRun(false, 20e-6);
  const subs = uni.r.model.submodels;
  setSepProfileProvider(sepProfileProviderFor(() => subs));
  try {
    const region = {id: 'SEP1', mode: 'emt', analysis: 'transient', representation: 'single'};
    for (const type of ['sub.hvdc_vsc_station', 'line_dc', 'ammeter']) assert.deepEqual(compatibility(type, region), {ok: true}, type);
  } finally { setSepProfileProvider(null); }
  for (const k of ['VP1', 'VN1', 'VP2', 'VN2', 'AP', 'AN', 'AL', 'M1', 'M4']) {
    const a = uni.S[k], b = conv.S[k], top = Math.max(...b.map(Math.abs));
    assert.equal(a.length, b.length);
    const worst = a.reduce((w, x, i) => Math.max(w, Math.abs(x - b[i])), 0);
    assert.ok(worst <= 1e-9 * top, `${k}: ${worst} de ${top}`);
  }
  assert.ok(Math.max(...uni.S.AL) > 7, 'a carga CC entra em 0,3 s (cerca de 8 A)');
});

test('elo integrado, transitório do degrau de carga CC: ∫(P_ca1 + P_ca2 − perdas − carga) dt = ΔE, com resíduo que cai com o passo', async () => {
  const coarse = transientBalance((await integratedRun(true, 20e-6)).S, 20e-6), fine = transientBalance((await integratedRun(true, 5e-6)).S, 5e-6);
  assert.ok(Math.abs(coarse.dE) > 20, `a energia armazenada muda no transitório: ${coarse.dE} J`);
  assert.ok(Math.abs(coarse.residual) <= 0.01 * Math.abs(coarse.dE), `${coarse.residual} J para ΔE = ${coarse.dE} J`);
  assert.ok(Math.abs(fine.residual) * 3 <= Math.abs(coarse.residual), `${coarse.residual} -> ${fine.residual}`);
});
