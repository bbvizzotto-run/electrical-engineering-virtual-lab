// Biblioteca oficial de inversores (assets/libraries/inversores.evlib, id eevl.inversores; B2+ de docs/COMPONENTES-PERSONALIZADOS.md; equações em docs/BIBLIOTECA-INVERSORES.md).
// Em malha aberta, com índices senoidais de amplitude M e carga RL série em estrela (neutro flutuante; a indutância filtra a ondulação de chaveamento):
// - o médio dá a corrente de pico M·Vcc/(2R) e a corrente RMS da fundamental, M·Vcc/(2√2·|Z|);
// - o chaveado fica perto, e o erro cai com o passo;
// - o NPC tem a tensão de fase em relação ao ponto médio com três valores, e o médio fecha a corrente do ponto médio.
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

const LIB = readFileSync(new URL('../assets/libraries/inversores.evlib', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'eevl-inv-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const VDC = 600, R = 10, L = 5e-3, M = 0.8, F = 50;
const IRMS = M * VDC / 2 / Math.SQRT2 / Math.hypot(R, 2 * Math.PI * F * L);   // fundamental na carga RL em série
const DEF_MODS = [{amp: M, phase: 0, offset: 0}, {amp: M, phase: -120, offset: 0}, {amp: M, phase: 120, offset: 0}];

/**
 * Fontes CC (npc: duas, p–o e o–n, com o ponto o ligado ao terra por um amperímetro), moduladores senoidais, carga RL série em estrela de neutro flutuante.
 * Devolve os sinais: ia, ib, ic; vao, vbo, vco (tensões das fases em relação a n, ou a o no NPC); ip, in, io (correntes que entram no conversor pelos terminais CC).
 */
async function run(kind, level, {dt = 2e-6, tStop = 0.06, fsw = 10e3, deadTime, vpo = VDC / 2, von = VDC / 2, mods = DEF_MODS, Ron} = {}) {
  const npc = kind === 'inverter_npc';
  const src = npc
    ? `VP = vdc(p=p0, n=gnd, V=${vpo})\n    VN = vdc(p=gnd, n=n0, V=${von})\n    AP = ammeter(p=p0, n=p, i=ip)\n    AN = ammeter(p=n0, n=n, i=in_)\n    AO = ammeter(p=gnd, n=o, i=io)`
    : `VS = vdc(p=p0, n=gnd, V=${VDC})\n    AP = ammeter(p=p0, n=p, i=ip)`;
  const ref = npc ? 'o' : 'gnd';
  const text = `evlm 1
model t
  inv = library('lib/inv.evlib')
  simulation = transient(tStop=${tStop}, dt=${dt}, decimation=1, switchingEvents=true)
  netlist
    ${src}
${['a', 'b', 'c'].map((x, i) => `    S${x} = sine(y=m${x}, amp=${mods[i].amp}, f=${F}, phase=${mods[i].phase}, offset=${mods[i].offset})`).join('\n')}
    X = inv.${kind}(p=p, ${npc ? 'o=o, ' : ''}n=${npc ? 'n' : 'gnd'}, a=a, b=b, c=c, ma=ma, mb=mb, mc=mc, ia=ia, ib=ib, ic=ic, level='${level}', fsw=${fsw}${Ron === undefined ? '' : `, Ron=${Ron}`}${deadTime === undefined ? '' : `, deadTime=${deadTime}`})
${['a', 'b', 'c'].map((x) => `    L${x.toUpperCase()} = inductor(p=${x}, n=y, L=${L}, rser=${R}, rpar=1e6)\n    V${x} = voltmeter(p=${x}, n=${ref}, v=v${x}o)\n    P${x} = probe(u=v${x}o, name='v${x}o')\n    Q${x} = probe(u=i${x}, name='i${x}')`).join('\n')}
    PIP = probe(u=ip, name='ip')
${npc ? "    PIN = probe(u=in_, name='in')\n    PIO = probe(u=io, name='io')" : ''}
  end
end
`;
  const r = compileEvlm(text, {engine: FASTSIM_ENGINE, files: {'lib/inv.evlib': LIB}});
  assert.deepEqual([...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine].map((i) => `${i.code} ${i.message}`), []);
  return (await runModel(r.model, {}, {loader})).signals;
}
const near = (got, want, rel, what) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} (esperado ${want} ± ${rel * 100} %)`);
/** Últimos dois ciclos inteiros (0,02 s a 0,06 s). */
const win = (dt) => [Math.round(0.02 / dt), Math.round(0.06 / dt)];
/** RMS da fundamental, por projeção em seno e cosseno de 50 Hz (a ondulação de chaveamento e os harmônicos não entram). */
function fundamental(x, dt) {
  const [k0, k1] = win(dt); let c = 0, s = 0;
  for (let k = k0; k < k1; k++) { const w = 2 * Math.PI * F * k * dt; c += x[k] * Math.cos(w); s += x[k] * Math.sin(w); }
  return Math.hypot(c, s) * 2 / (k1 - k0) / Math.SQRT2;
}
const mean = (f, dt) => { const [k0, k1] = win(dt); let a = 0; for (let k = k0; k < k1; k++) a += f(k); return a / (k1 - k0); };
const maxDiff = (x, y) => x.reduce((m, v, k) => Math.max(m, Math.abs(v - y[k])), 0);

test('a biblioteca: dois componentes, cada um com os dois níveis à escolha', () => {
  const {library, errors} = parseLibrary(LIB);
  assert.deepEqual(errors, []);
  assert.equal(library.id, 'eevl.inversores');
  assert.deepEqual(library.components.map((c) => c.name), ['inverter_2l', 'inverter_npc']);
  for (const c of library.components) assert.deepEqual(readComponent(c.text).choices, {kind: 'variants', params: {name: 'level'}}, c.name);
});

test('dois níveis: a fundamental da corrente de fase é M·Vcc/(2√2·|Z|); o médio a 0,2 %, o chaveado a 1 % e perto do médio', async () => {
  near(fundamental((await run('inverter_2l', 'average')).ia, 2e-6), IRMS, 2e-3, 'médio');
  near(fundamental((await run('inverter_2l', 'switched', {dt: 1e-6})).ia, 1e-6), IRMS, 0.01, 'chaveado');
});
test('NPC: a fundamental da corrente de fase é M·Vcc/(2√2·|Z|); o médio a 0,2 % e o chaveado a 1 %', async () => {
  near(fundamental((await run('inverter_npc', 'average')).ia, 2e-6), IRMS, 2e-3, 'médio');
  near(fundamental((await run('inverter_npc', 'switched', {dt: 1e-6})).ia, 1e-6), IRMS, 0.01, 'chaveado');
});

test('os níveis da tensão do braço a: dois no de dois níveis (0 e Vcc, em relação a n) e três no NPC (−Vcc/2, 0 e +Vcc/2, em relação a o)', async () => {
  // a amostra num instante de comutação pode cair entre dois níveis: 99 % delas têm de estar num nível
  const share = (v, lv) => v.filter((x) => lv.some((l) => Math.abs(x - l) < 5)).length / v.length;
  const two = await run('inverter_2l', 'switched', {dt: 2e-6, tStop: 0.03}), tri = await run('inverter_npc', 'switched', {dt: 2e-6, tStop: 0.03});
  assert.ok(share(two.vao, [0, VDC]) > 0.99, 'dois níveis');
  assert.ok(share(tri.vao, [-VDC / 2, 0, VDC / 2]) > 0.99, 'NPC');
  assert.ok(tri.vao.some((x) => Math.abs(x - VDC / 2) < 5) && tri.vao.some((x) => Math.abs(x + VDC / 2) < 5) && tri.vao.some((x) => Math.abs(x) < 5), 'o NPC usa os três');
});

test('Ron conta nos dois inversores (nível chaveado): com 1 Ω no lugar de 1 mΩ a corrente muda', async () => {
  for (const kind of ['inverter_2l', 'inverter_npc']) {
    const a = await run(kind, 'switched', {dt: 4e-6, tStop: 0.025}), b = await run(kind, 'switched', {dt: 4e-6, tStop: 0.025, Ron: 1});
    assert.ok(maxDiff(a.ia, b.ia) > 0.5, `${kind}: Ron = 1 Ω muda a corrente em ${maxDiff(a.ia, b.ia)} A`);
  }
});

test('todo parâmetro exposto age: fsw nos dois inversores e deadTime no de dois níveis mudam a resposta do chaveado', async () => {
  const o = {dt: 2e-6, tStop: 0.025};
  for (const kind of ['inverter_2l', 'inverter_npc']) {
    const a = await run(kind, 'switched', o), b = await run(kind, 'switched', {...o, fsw: 5e3});
    assert.ok(maxDiff(a.ia, b.ia) > 0.5, `${kind}: fsw`);
  }
  const a = await run('inverter_2l', 'switched', o), b = await run('inverter_2l', 'switched', {...o, deadTime: 20e-6});
  assert.ok(maxDiff(a.ia, b.ia) > 0.2, `deadTime: ${maxDiff(a.ia, b.ia)}`);
});

// Balanço de potência do médio: a potência que as fontes CC entregam é a das fases (v em relação ao ponto de referência, correntes de fase somando zero), sem perdas.
test('dois níveis, médio: a potência CC é a das fases, com modulações assimétricas e deslocamento (neutro flutuante)', async () => {
  const dt = 2e-6, mods = [{amp: 0.7, phase: 0, offset: 0.1}, {amp: 0.5, phase: -100, offset: 0}, {amp: 0.6, phase: 130, offset: -0.05}];
  const S = await run('inverter_2l', 'average', {dt, mods});
  const pdc = mean((k) => VDC * S.ip[k], dt), pac = mean((k) => S.vao[k] * S.ia[k] + S.vbo[k] * S.ib[k] + S.vco[k] * S.ic[k], dt);
  assert.ok(pac > 1000, `potência CA ${pac}`);
  near(pdc, pac, 1e-3, 'Pcc = Pca');
});
test('dois níveis, chaveado: a potência CC é a das fases mais a perda nas chaves, a 1 %', async () => {
  const dt = 1e-6, S = await run('inverter_2l', 'switched', {dt});
  near(mean((k) => VDC * S.ip[k], dt), mean((k) => S.vao[k] * S.ia[k] + S.vbo[k] * S.ib[k] + S.vco[k] * S.ic[k], dt), 0.01, 'Pcc = Pca');
});
test('NPC: com Vpo ≠ Von e modulações assimétricas, a KCL fecha em p, n e o, e Pcc = Vpo·ip − Von·in = Σ vk·ik (médio e chaveado)', async () => {
  const vpo = 350, von = 250, mods = [{amp: 0.7, phase: 0, offset: 0.1}, {amp: 0.5, phase: -100, offset: 0}, {amp: 0.6, phase: 130, offset: -0.05}];
  for (const [level, dt, tol] of [['average', 2e-6, 1e-3], ['switched', 1e-6, 0.015]]) {
    const S = await run('inverter_npc', level, {dt, vpo, von, mods});
    const kcl = Math.max(...S.ip.map((v, k) => Math.abs(v + S.in[k] + S.io[k])));
    assert.ok(kcl < 1e-3, `${level}: ip + in + io = ${kcl}`);
    const pdc = mean((k) => vpo * S.ip[k] - von * S.in[k], dt), pac = mean((k) => S.vao[k] * S.ia[k] + S.vbo[k] * S.ib[k] + S.vco[k] * S.ic[k], dt);
    assert.ok(pac > 1000, `${level}: potência CA ${pac}`);
    near(pdc, pac, tol, `${level}: Pcc = Pca`);
    assert.ok(Math.max(...S.io.map(Math.abs)) > 1, `${level}: a corrente no ponto o não é nula`);
  }
});
