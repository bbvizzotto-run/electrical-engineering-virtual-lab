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

/** Fontes de 600 V (npc: duas de 300 V, com o ponto o no terra), moduladores senoidais, carga em estrela; médias no último ciclo inteiro. */
async function run(kind, level, {dt = 2e-6, tStop = 0.06, fsw = 10e3} = {}) {
  const npc = kind === 'inverter_npc';
  const text = `evlm 1
model t
  inv = library('lib/inv.evlib')
  simulation = transient(tStop=${tStop}, dt=${dt}, decimation=1, switchingEvents=true)
  netlist
    ${npc ? `VP = vdc(p=p, n=gnd, V=${VDC / 2})
    VN = vdc(p=gnd, n=n, V=${VDC / 2})` : `VS = vdc(p=p, n=gnd, V=${VDC})`}
    SA = sine(y=ma, amp=${M}, f=${F}, phase=0)
    SB = sine(y=mb, amp=${M}, f=${F}, phase=-120)
    SC = sine(y=mc, amp=${M}, f=${F}, phase=120)
    X = inv.${kind}(p=p, ${npc ? 'o=gnd, ' : ''}n=${npc ? 'n' : 'gnd'}, a=a, b=b, c=c, ma=ma, mb=mb, mc=mc, ia=ia, ib=ib, ic=ic, level='${level}', fsw=${fsw})
    LA = inductor(p=a, n=y, L=${L}, rser=${R}, rpar=1e6)
    LB = inductor(p=b, n=y, L=${L}, rser=${R}, rpar=1e6)
    LC = inductor(p=c, n=y, L=${L}, rser=${R}, rpar=1e6)
    VA = voltmeter(p=a, n=y, v=van, output=true)
    VAO = voltmeter(p=a, n=gnd, v=vao)
    PIA = probe(u=ia, name='ia')
    PVA = probe(u=vao, name='vao')
  end
end
`;
  const r = compileEvlm(text, {engine: FASTSIM_ENGINE, files: {'lib/inv.evlib': LIB}});
  assert.deepEqual([...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine].map((i) => `${i.code} ${i.message}`), []);
  const S = (await runModel(r.model, {}, {loader})).signals;
  return S;
}
const near = (got, want, rel, what) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got} (esperado ${want} ± ${rel * 100} %)`);
const rms = (x, dt, T = 1 / F, t1 = 0.06) => { const n = Math.round(T / dt), s = Math.round(t1 / dt) - n; let a = 0; for (let k = s; k < s + n; k++) a += x[k] ** 2; return Math.sqrt(a / n); };

test('a biblioteca: dois componentes, cada um com os dois níveis à escolha', () => {
  const {library, errors} = parseLibrary(LIB);
  assert.deepEqual(errors, []);
  assert.equal(library.id, 'eevl.inversores');
  assert.deepEqual(library.components.map((c) => c.name), ['inverter_2l', 'inverter_npc']);
  for (const c of library.components) assert.deepEqual(readComponent(c.text).choices, {kind: 'variants', params: {name: 'level'}}, c.name);
});

test('dois níveis, médio: corrente de fase com RMS da fundamental', async () => {
  const S = await run('inverter_2l', 'average');
  near(rms(S.ia, 2e-6), IRMS, 2e-3, 'RMS de ia');
});
test('dois níveis, chaveado: perto do médio, e o erro cai com o passo', async () => {
  const want = IRMS;
  const e = await Promise.all([[4e-6], [1e-6]].map(async ([dt]) => Math.abs(rms((await run('inverter_2l', 'switched', {dt})).ia, dt) / want - 1)));
  assert.ok(e[1] < 0.01 && e[1] <= e[0] + 1e-4, `erros ${e}`);
});
test('NPC, médio e chaveado: corrente de fase com RMS da fundamental', async () => {
  const want = IRMS;
  near(rms((await run('inverter_npc', 'average')).ia, 2e-6), want, 2e-3, 'médio');
  near(rms((await run('inverter_npc', 'switched', {dt: 1e-6})).ia, 1e-6), want, 0.01, 'chaveado');
});

test('os níveis da tensão do braço a: dois no de dois níveis (0 e Vcc, em relação a n) e três no NPC (−Vcc/2, 0 e +Vcc/2, em relação a o)', async () => {
  // a amostra num instante de comutação pode cair entre dois níveis: 99 % delas têm de estar num nível
  const share = (v, lv) => v.filter((x) => lv.some((l) => Math.abs(x - l) < 5)).length / v.length;
  const two = await run('inverter_2l', 'switched', {dt: 2e-6, tStop: 0.03}), tri = await run('inverter_npc', 'switched', {dt: 2e-6, tStop: 0.03});
  assert.ok(share(two.vao, [0, VDC]) > 0.99, 'dois níveis');
  assert.ok(share(tri.vao, [-VDC / 2, 0, VDC / 2]) > 0.99, 'NPC');
  assert.ok(tri.vao.some((x) => Math.abs(x - VDC / 2) < 5) && tri.vao.some((x) => Math.abs(x + VDC / 2) < 5) && tri.vao.some((x) => Math.abs(x) < 5), 'o NPC usa os três');
});
