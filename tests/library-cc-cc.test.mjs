// Biblioteca oficial CC-CC (assets/libraries/cc-cc.evlib, id eevl.cc_cc; B1 de docs/COMPONENTES-PERSONALIZADOS.md; equações em docs/BIBLIOTECA-CC-CC.md).
// Cada conversor tem dois níveis (variants level): chaveado e médio. Em malha aberta, com razão cíclica fixa e carga resistiva:
// - o médio tem de dar a tensão de regime analítica com a perda em rL (tolerância 1e-3) e fechar o balanço de potência;
// - o chaveado tem erro de primeira ordem no passo (a comutação cai na grade do passo): com 100 e 200 passos por período (fsw = 20 kHz) o erro cai
//   e fica abaixo de 0,6 % na tensão e de 1 % na potência;
// - em condução descontínua (carga leve), o chaveado sobe acima de d·Vin e o médio não: a limitação documentada do médio.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {parseLibrary} from '../assets/js/component-library/format.js';
import {readComponent} from '../assets/js/fastsim/component-library.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';

const LIB = readFileSync(new URL('../assets/libraries/cc-cc.evlib', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'eevl-cc-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const VIN = 24, R = 10, RL = 0.01;

/** Fonte VIN com amperímetro de entrada, o conversor, a carga e o voltímetro de saída; médias no último quarto. */
async function run(call, {load = `RL = resistor(p=vo, n=gnd, R=${R})`, d = 0.4, tStop = 0.04, dt = 1e-6} = {}) {
  const text = `evlm 1
model t
  cc = library('lib/cc.evlib')
  simulation = transient(tStop=${tStop}, dt=${dt}, decimation=1, switchingEvents=true)
  netlist
    VS = vdc(p=v0, n=gnd, V=${VIN})
    AS = ammeter(p=vi, n=v0, i=iin, output=true)
    DC = constant(y=dd, value=${d})
    X = ${call}
    ${load}
    VM = voltmeter(p=vo, n=gnd, v=vout, output=true)
    PIL = probe(u=il, name='il')
  end
end
`;
  const r = compileEvlm(text, {engine: FASTSIM_ENGINE, files: {'lib/cc.evlib': LIB}});
  assert.deepEqual([...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine].map((i) => `${i.code} ${i.message}`), []);
  const S = (await runModel(r.model, {}, {loader})).signals, N = S.VM.length, from = Math.round(N * 3 / 4);
  const avg = (f) => { let s = 0; for (let k = from; k < N; k++) s += f(k); return s / (N - from); };
  const min = (a) => { let m = Infinity; for (let k = from; k < N; k++) m = Math.min(m, a[k]); return m; };
  return {S, avg, min, vo: avg((k) => S.VM[k]), pin: avg((k) => VIN * S.AS[k])};
}
const near = (got, want, rel, what) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} (esperado ${want} ± ${rel * 100} %)`);

test('a biblioteca: quatro componentes, cada um com os dois níveis à escolha', () => {
  const {library, errors} = parseLibrary(LIB);
  assert.deepEqual(errors, []);
  assert.equal(library.id, 'eevl.cc_cc');
  assert.deepEqual(library.components.map((c) => c.name), ['buck', 'boost', 'buck_boost', 'h_bridge']);
  for (const c of library.components) assert.deepEqual(readComponent(c.text).choices, {kind: 'variants', params: {name: 'level'}}, c.name);
});

// Regime com a perda no indutor: Vo = G(d)·Vin / (1 + rL/(k²R)), com k = 1 no buck e k = 1−d no boost e no buck-boost.
const d = 0.4;
for (const [name, ideal, k] of [['buck', d * VIN, 1], ['boost', VIN / (1 - d), 1 - d], ['buck_boost', -VIN * d / (1 - d), 1 - d]]) {
  const want = ideal / (1 + RL / (k * k * R)), call = (level) => `cc.${name}(inp=vi, out=vo, com=gnd, d=dd, il=il, rL=${RL}, level='${level}')`;
  test(`${name}: o médio dá o regime analítico e fecha a potência; o chaveado fica perto`, async () => {
    const a = await run(call('average'));
    near(a.vo, want, 1e-3, `${name} médio, Vo`);
    const iL = Math.abs(want) / R / k;   // corrente média no indutor
    near(-a.pin, want * want / R + RL * iL * iL, 1e-3, `${name} médio, potência de entrada = carga + rL·iL²`);
    // chaveado: erro de primeira ordem no passo; com dt = 0,5 µs e 0,25 µs (100 e 200 passos por período) ele cai e fica abaixo de 0,6 %
    const [e1, e2] = await Promise.all([5e-7, 2.5e-7].map(async (dt) => { const s = await run(call('switched'), {dt, tStop: 0.03}); return [Math.abs(s.vo / want - 1), Math.abs(s.pin / a.pin - 1)]; }));
    assert.ok(e2[0] < 0.006 && e2[0] < e1[0], `${name} chaveado, Vo: erro ${e1[0]} com 0,5 µs e ${e2[0]} com 0,25 µs`);
    assert.ok(e2[1] < 0.01, `${name} chaveado, potência de entrada: erro ${e2[1]}`);
  });
}

test('buck com carga leve (condução descontínua): o chaveado sobe acima de d·Vin, e o médio não, como documentado; a corrente do chaveado não inverte', async () => {
  const call = (level) => `cc.buck(inp=vi, out=vo, com=gnd, d=dd, il=il, level='${level}')`, load = 'RL = resistor(p=vo, n=gnd, R=100)';
  // com R = 100 Ω o filtro LC quase não tem amortecimento (ζ ≈ 0,011, constante de tempo de 20 ms): 0,15 s até a média do último quarto
  const s = await run(call('switched'), {load, tStop: 0.15}), a = await run(call('average'), {load, tStop: 0.15});
  near(a.vo, d * VIN / (1 + RL / 100), 1e-3, 'médio');
  assert.ok(s.vo > 1.05 * a.vo, `chaveado em descontínua: ${s.vo} > ${a.vo}`);
  assert.ok(s.min(s.S.il) >= -1e-3, `o diodo não deixa a corrente inverter: ${s.min(s.S.il)}`);
  assert.ok(s.min(s.S.il) < 0.05 * s.avg((k) => s.S.il[k]), 'e ela chega a zero em cada período (descontínua)');
});

test('razão cíclica fora de 0 a 1 é limitada', async () => {
  const a = await run(`cc.buck(inp=vi, out=vo, com=gnd, d=dd, il=il, level='average')`, {d: 1.3});
  near(a.vo, VIN / (1 + RL / R), 1e-3, 'd = 1,3 vale como 1');
});

test('ponte H: vab médio = m·Vcc nos dois sentidos, e a potência de entrada é a da carga', async () => {
  for (const level of ['average', 'switched']) for (const m of [0.5, -0.5]) {
    // a corrente de entrada da ponte é pulsada: um filtro RC (0,05 Ω, 200 µF) na entrada deixa a da fonte lisa, para a média amostrada no passo valer;
    // a perda no filtro (≈ 0,1 % da potência) cabe na tolerância
    const load = `RF = resistor(p=vi, n=vf, R=0.05)\n    CF = capacitor(p=vf, n=gnd, C=200e-6)\n    LL = inductor(p=a, n=y, L=2e-3)\n    RL = resistor(p=y, n=vo, R=${R})\n    RB = resistor(p=vo, n=b, R=1e-6)`;
    const call = `cc.h_bridge(p=vf, n=gnd, a=a, b=b, m=dd, ia=il, level='${level}')`;
    // a saída medida é o nó vo, ligado a b por 1 µΩ; a corrente na carga sai da tensão em RL
    const r = await run(call, {load: `${load}\n    VR = voltmeter(p=y, n=vo, v=vr, output=true)\n    VB = voltmeter(p=vf, n=gnd, v=vb, output=true)`, d: m, ...(level === 'switched' ? {dt: 2.5e-7, tStop: 0.03} : {})});
    const i = r.avg((k) => r.S.VR[k]) / R, tol = level === 'average' ? 1e-3 : 0.006;
    near(i, m * r.avg((k) => r.S.VB[k]) / R, tol, `${level}, m = ${m}: corrente na carga`);
    near(-r.pin, r.avg((k) => r.S.VR[k] ** 2) / R, level === 'average' ? 3e-3 : 0.01, `${level}, m = ${m}: potência`);
  }
});
