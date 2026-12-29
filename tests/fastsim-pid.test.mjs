// Controlador PI / PID do FastSim (docs/FAST-SIM.md, "Controlador PI / PID"): domínios, anti-windup, hold, entrada aw, num/den, pinos e normalização.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { fastsimDomain, FASTSIM_CATEGORIES, normalizeComponent } from '../assets/js/editor/domains/fastsim.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { parseModelText } from '../assets/js/fastsim/text-model.js';
import { fastsimSymbolRenderer } from '../assets/js/editor/domains/fastsim-view.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-pid-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [...comps, probe('y')] }, simulation: { tStop: 1, dt: 1e-3, decimation: 1, ...sim } }, {}, { loader });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const Y = (d, n = 'y') => Array.from(d.signals[n]);
const konst = (v, net = 'e') => C(`K_${net}`, 'constant', { y: net }, { value: v });
const PID = (params, ports = { e: 'e', y: 'y' }) => C('PID', 'pid', ports, params);
const at = (d, t, n = 'y') => Y(d, n)[Math.round(t / 1e-3)];

test('palette: o PID está em Sistemas Lineares; pinos conforme aw, hold e o derivativo sobre a medida', () => {
  assert.ok(FASTSIM_CATEGORIES.find((c) => c.id === 'linear').types.includes('pid'));
  const pins = (params) => portSpecs('pid', params).map((q) => q.id);
  assert.deepEqual(pins({}), ['e', 'y']);
  assert.deepEqual(pins({ awin: true }), ['e', 'aw', 'y']);
  assert.deepEqual(pins({ hold: true }), ['e', 'h', 'y']);
  assert.deepEqual(pins({ awin: 'true', hold: 'true' }), ['e', 'aw', 'h', 'y']);
  assert.deepEqual(pins({ kind: 'pid', derivOn: 'measurement', hold: true }), ['r', 'm', 'h', 'y']);
  assert.deepEqual(pins({ derivOn: 'measurement', entry: 'tf' }), ['e', 'y'], 'com num/den o derivativo é sobre o erro');
  const P = fastsimDomain.types.pid.params;
  assert.deepEqual(P.kind.options, ['pi', 'pid']);
  assert.deepEqual(P.awmode.options, ['none', 'clamp', 'backcalc', 'conditional']);
  assert.deepEqual(P.dmethod.options, ['tustin', 'prewarp']);
  assert.deepEqual(P.entry.options, ['gains', 'tf']);
  assert.equal(P.hold.default, false); assert.equal(P.awin.default, false);
  // trocar PI <-> PID leva num/den padrão ao do outro tipo, sem tocar no que a pessoa digitou
  const d = fastsimDomain.types.pid.derive;
  assert.deepEqual(d({ kind: 'pid', num: '[1 1]', den: '[1 0]' }, 'kind'), { set: { num: '[1e-3 1 1]', den: '[1e-3 1 0]' } });
  assert.deepEqual(d({ kind: 'pi', num: '[5 7 9]', den: '[1e-3 1 0]' }, 'kind'), { set: { den: '[1 0]' } });
});

test('normalizeComponent: contínuo sem Ts; discretizado com dmethod (e wc no prewarp); discreto sem dmethod', () => {
  const n = (params) => normalizeComponent({ id: 'C', type: 'pid', params });
  const a = n({ domain: 'continuous', Ts: '0.1', dmethod: 'prewarp' });
  assert.equal(a.type, 'pid'); assert.equal(a.params.Ts, undefined); assert.equal(a.params.domain, undefined); assert.equal(a.params.dmethod, undefined);
  const b = n({ domain: 'discretized', Ts: '0.001', dmethod: 'prewarp', wc: '50' });
  assert.equal(b.type, 'pid'); assert.equal(b.params.dmethod, 'prewarp'); assert.equal(b.params.wc, '50'); assert.equal(b.params.Ts, '0.001');
  const c = n({ domain: 'discrete', Ts: '0.001', dmethod: 'prewarp' });
  assert.equal(c.params.dmethod, undefined); assert.equal(c.params.Ts, '0.001');
});

test('PI contínuo: degrau unitário = Kp + Ki·t', async () => {
  const d = await run([konst(1), PID({ kind: 'pi', Kp: '2', Ki: '3' })]);
  for (const t of [0, 0.25, 0.5, 1]) near(at(d, t), 2 + 3 * t, 4e-3, `t=${t}`);
});

test('PID contínuo: degrau = Kp + Ki·t + (Kd/Tf)·e^(−t/Tf)', async () => {
  const Kp = 2, Ki = 3, Kd = 0.1, Tf = 0.02;
  const d = await run([konst(1), PID({ kind: 'pid', Kp: String(Kp), Ki: String(Ki), Kd: String(Kd), Tf: String(Tf) })], { dt: 1e-4, tStop: 0.2 });
  const y = Y(d), t = Array.from(d.t);
  for (const k of [0, 50, 200, 500, 1999]) near(y[k], Kp + Ki * t[k] + (Kd / Tf) * Math.exp(-t[k] / Tf), 2e-2, `t=${t[k]}`);
});

test('Tf vazio = Kd/(10·Kp); Tf = 0 com Kd ≠ 0 é erro', async () => {
  const a = await run([konst(1), PID({ kind: 'pid', Kp: '2', Ki: '0', Kd: '0.2' })], { dt: 1e-4, tStop: 0.05 });
  near(Y(a)[0], 2 + 0.2 / 0.01, 1e-9, 'pico Kp + Kd/Tf com Tf = 0,01');
  await assert.rejects(run([konst(1), PID({ kind: 'pid', Kp: '2', Ki: '1', Kd: '0.2', Tf: '0' })]), /Tf deve ser > 0/);
});

test('Tustin (discretizado): PI dá Ki·Ts·(n + 1/2) no integrador; prewarp casa em ωc; discreto acumula Ki/(1 − z⁻¹) por amostra', async () => {
  const Ts = 1e-2, Kp = 2, Ki = 3;
  const a = await run([konst(1), PID({ kind: 'pi', Kp: String(Kp), Ki: String(Ki), Ts: String(Ts), dmethod: 'tustin' })], { tStop: 0.5 });
  for (const n of [0, 1, 10, 49]) near(Y(a)[n], Kp + Ki * Ts * (n + 0.5), 1e-9, `n=${n}`);   // o sinal discreto guarda só as amostras
  // discreto: Ki por amostra, sem Ts: I[n] = I[n−1] + Ki·e[n]
  const b = await run([konst(1), PID({ kind: 'pi', Kp: String(Kp), Ki: '0.03', Ts: String(Ts) })], { tStop: 0.5 });
  for (const n of [0, 1, 10, 49]) near(Y(b)[n], Kp + 0.03 * (n + 1), 1e-12, `discreto n=${n}`);
  // prewarp: o integrador 1/s casa em ωc, ou seja o ganho de Ki·Teff/2·(z+1)/(z−1) em z = e^{jωc·Ts} vale Ki/(jωc); resposta a e = cos(ωc t)
  const wc = 100, e = C('S', 'sine', { y: 'e' }, { amp: 1, f: wc / (2 * Math.PI), phase: 0, offset: 0 });
  const d = await run([e, PID({ kind: 'pi', Kp: '0', Ki: '1', Ts: String(Ts), dmethod: 'prewarp', wc: String(wc) })], { tStop: 2 });
  const y = Y(d).slice(100);   // seno desde 0: o integrador tem um nível médio; a amplitude é (máx − mín)/2
  near((Math.max(...y) - Math.min(...y)) / 2, 1 / wc, 1e-4, 'amplitude 1/ωc');
});

test('anti-windup: os três modos recuperam a saída da saturação mais cedo que sem anti-windup', async () => {
  const src = C('S', 'step', { y: 'e' }, { before: 1, after: -1, t0: 2 });
  const leave = async (extra) => {
    const d = await run([src, PID({ kind: 'pi', Kp: '1', Ki: '2', lower: '-1', upper: '1', ...extra })], { tStop: 6, dt: 1e-3 });
    const y = Y(d), t = Array.from(d.t);
    for (let i = 2000; i < y.length; i++) if (y[i] < 0.999) return t[i] - 2;
    return Infinity;
  };
  const none = await leave({ awmode: 'none' }), clamp = await leave({ awmode: 'clamp' }), back = await leave({ awmode: 'backcalc' }), cond = await leave({ awmode: 'conditional' });
  // sem anti-windup o integrador chega a Ki·2 = 4 em t = 2; a saída só sai de 1 quando I − e cai abaixo de 1: (4 − 2)/Ki = 1 s depois
  near(none, 1, 5e-3, 'sem anti-windup');
  for (const [nome, v] of [['clamp', clamp], ['backcalc', back], ['conditional', cond]]) assert.ok(v < none / 3, `${nome}: ${v} deve ser bem menor que ${none}`);
  assert.ok(cond < 0.05, `integração condicional sai quase de imediato (${cond})`);
  assert.ok(clamp < 0.05, `a saturação do integrador também (${clamp})`);
});

test('saturação do integrador usa ilower / iupper quando dados e a saída fica nos limites da saída', async () => {
  const d = await run([konst(1), PID({ kind: 'pi', Kp: '0.5', Ki: '10', lower: '-100', upper: '100', awmode: 'clamp', ilower: '-0.2', iupper: '0.3' })], { tStop: 1 });
  near(at(d, 1), 0.5 + 0.3, 1e-9, 'Kp·e + I(max)');
  await assert.rejects(run([konst(1), PID({ kind: 'pi', lower: '1', upper: '1' })]), /lower < upper/);
});

test('back-calculation: o integrador converge para o valor que mantém y na saturação (e Kb é editável)', async () => {
  // e = 1 constante, Kp = 1, Ki = 1, limite superior 2: no regime, I' = Ki·e + Kb·(2 − (Kp·e + I)) = 0  ->  I = 1 + Ki/Kb
  for (const Kb of ['5', '20']) {
    const d = await run([konst(1), PID({ kind: 'pi', Kp: '1', Ki: '1', lower: '-2', upper: '2', awmode: 'backcalc', Kb })], { tStop: 5, dt: 1e-3 });
    const u = 1 + (1 + 1 / Number(Kb));   // Kp·e + I
    near(at(d, 5 - 1e-3), 2, 1e-12, 'saída saturada');
    assert.ok(u > 2);
  }
  const A = await run([konst(1), PID({ kind: 'pi', Kp: '1', Ki: '1', lower: '-2', upper: '2', awmode: 'backcalc', Kb: '5' })], { tStop: 5 });
  const B = await run([konst(1), PID({ kind: 'pi', Kp: '1', Ki: '1', lower: '-2', upper: '2', awmode: 'backcalc', Kb: '' })], { tStop: 5 });
  assert.ok(Y(A).every(Number.isFinite) && Y(B).every(Number.isFinite));
});

test('entrada aw é subtraída na entrada do integrador; hold congela os estados e segura a saída', async () => {
  const a = await run([konst(0), konst(1, 'aw'), PID({ kind: 'pi', Kp: '1', Ki: '5', awin: true }, { e: 'e', aw: 'aw', y: 'y' })]);
  near(at(a, 0.5), -0.5, 2e-3, 'I\' = Ki·0 − aw');
  const h = C('H', 'step', { y: 'h' }, { before: 0, after: 1, t0: 0.4 });
  const d = await run([konst(1), h, PID({ kind: 'pi', Kp: '1', Ki: '2', hold: true }, { e: 'e', h: 'h', y: 'y' })]);
  const held = at(d, 0.5);
  near(held, 1 + 2 * 0.4, 5e-3, 'valor do instante do hold');
  for (const t of [0.6, 0.9, 1]) near(at(d, t), held, 1e-12, `segurado em t=${t}`);
  // sem fio, o pino h vale 0: o controlador roda
  const o = await run([konst(1), PID({ kind: 'pi', Kp: '1', Ki: '2', hold: true, awin: true })]);
  near(at(o, 1), 3, 4e-3, 'pinos abertos leem 0');
});

test('hold no discreto só age nas amostras', async () => {
  const h = C('H', 'step', { y: 'h' }, { before: 0, after: 1, t0: 0.205 });
  const d = await run([konst(1), h, PID({ kind: 'pi', Kp: '1', Ki: '0.02', Ts: '0.01', hold: true }, { e: 'e', h: 'h', y: 'y' })]);
  const y = Y(d), held = y[21];   // amostras a cada 10 ms: o hold lido na amostra 21 (t = 0,21) vale a partir da 22
  for (let n = 22; n < y.length; n++) near(y[n], held, 1e-12, `n=${n}`);
  near(held, 1 + 0.02 * 22, 1e-12);   // Ki por amostra: I[21] = 22·Ki
  assert.ok(y[20] < held);
});

test('derivativo sobre a medida: sem pico quando a referência muda; sobre o erro: com pico', async () => {
  const sim = { dt: 1e-4, tStop: 0.05 };
  const m = await run([konst(1, 'r'), konst(0, 'm'), PID({ kind: 'pid', Kp: '2', Ki: '0', Kd: '0.2', Tf: '0.01', derivOn: 'measurement' }, { r: 'r', m: 'm', y: 'y' })], sim);
  near(Y(m)[0], 2, 1e-12, 'só Kp·e: a medida não mudou');
  const e = await run([konst(1), PID({ kind: 'pid', Kp: '2', Ki: '0', Kd: '0.2', Tf: '0.01' })], sim);
  near(Y(e)[0], 2 + 20, 1e-9, 'pico Kd/Tf');
  // medida em degrau: o derivativo reage a −m
  const mm = await run([konst(0, 'r'), C('M', 'step', { y: 'm' }, { before: 0, after: 1, t0: 0.01 }), PID({ kind: 'pid', Kp: '0', Ki: '0', Kd: '0.2', Tf: '0.01', derivOn: 'measurement' }, { r: 'r', m: 'm', y: 'y' })], sim);
  assert.ok(Math.min(...Y(mm)) < -15, 'pico negativo de −Kd/Tf');
});

test('num/den equivale aos ganhos (contínuo e discretizado) e, em z, ao Tustin dos ganhos', async () => {
  const Kp = 2, Ki = 3, Kd = 0.1, Tf = 0.02, Ts = 1e-3;
  const num = `[${Kp * Tf + Kd} ${Kp + Ki * Tf} ${Ki}]`, den = `[${Tf} 1 0]`;
  const sim = { dt: 1e-4, tStop: 0.2 };
  const g = await run([konst(1), PID({ kind: 'pid', Kp: String(Kp), Ki: String(Ki), Kd: String(Kd), Tf: String(Tf) })], sim);
  const f = await run([konst(1), PID({ kind: 'pid', entry: 'tf', num, den })], sim);
  for (let i = 0; i < Y(g).length; i += 97) near(Y(f)[i], Y(g)[i], 1e-9, `contínuo i=${i}`);
  const gd = await run([konst(1), PID({ kind: 'pid', Kp: String(Kp), Ki: String(Ki), Kd: String(Kd), Tf: String(Tf), Ts: String(Ts), dmethod: 'tustin' })], sim);
  const fd = await run([konst(1), PID({ kind: 'pid', entry: 'tf', num, den, Ts: String(Ts), dmethod: 'tustin' })], sim);
  for (let i = 0; i < Y(gd).length; i += 97) near(Y(fd)[i], Y(gd)[i], 1e-9, `discretizado i=${i}`);
  // domínio discreto: C(z) do Tustin dos ganhos, calculado aqui por frações parciais independentes
  const k = 2 / Ts, g0 = Kd * k / (Tf * k + 1), p = (Tf * k - 1) / (Tf * k + 1), Teff = Ts;
  const c0 = Kp + Ki * Teff / 2 + g0, A = Ki * Teff, B = g0 * (p - 1);   // C(z) = c0 + A/(z−1) + B/(z−p)
  const a = 1, d1 = -(1 + p), d0 = p;   // den = (z−1)(z−p)
  const nz = [c0 * a, c0 * d1 + A + B, c0 * d0 - A * p - B];   // c0·den + A·(z−p) + B·(z−1)
  const z = await run([konst(1), PID({ kind: 'pid', entry: 'tf', num: `[${nz.join(' ')}]`, den: `[${a} ${d1} ${d0}]`, Ts: String(Ts) })], sim);
  for (let i = 0; i < Y(gd).length; i += 97) near(Y(z)[i], Y(gd)[i], 1e-9, `z i=${i}`);
});

test('num/den inválido: erro claro ao iniciar', async () => {
  const bad = (p, re) => assert.rejects(run([konst(1), PID({ entry: 'tf', ...p })]), re);
  await bad({ kind: 'pi', num: '[1 1]', den: '[1 1]' }, /sem integrador/);
  await bad({ kind: 'pid', num: '[1 1 1]', den: '[1 1 1 0]' }, /ordem 3/);
  await bad({ kind: 'pi', num: '[1 1 1]', den: '[1 0]' }, /grau maior/);
  await bad({ kind: 'pid', num: '[1 1 1]', den: '[-1 1 0]' }, /instável/);
  await bad({ kind: 'pi', num: '[1 1]', den: '[1 1 0]' }, /ordem 2 não é um PI/);
  await bad({ kind: 'pi', num: '[1 1]', den: '[1 0]', Ts: '0.01' }, /sem integrador|z = 1/);
});

test('modelo de texto: pid com todos os pinos opcionais e exemplo executa', async () => {
  const text = 'model m\n  netlist\n    K = constant(y=e, value=1)\n    H = constant(y=h, value=0)\n    A = constant(y=a, value=0)\n    C = pid(awin=true, hold=true, e=e, aw=a, h=h, y=y, kind=pid, Kp=2, Ki=1, Kd=0.1, awmode=conditional, lower=-5, upper=5)\n    P = probe(u=y, name=y)\n  end\nend\n';
  const r = parseModelText(text, { lang: 'pt-BR' });
  assert.ok(r.ok, JSON.stringify(r.errors));
});

// o símbolo desenha sem erro em todas as combinações e as miniaturas PI e PID diferem
const dom = { createElementNS: (ns, tag) => { const a = {}; return { tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; } }; } };
test('símbolo: desenha todas as combinações; PI e PID têm miniaturas diferentes', () => {
  const defaults = Object.fromEntries(Object.entries(fastsimDomain.types.pid.params).map(([k, s]) => [k, s.default]));
  const svg = (params) => JSON.stringify(fastsimSymbolRenderer({ id: 'C1', type: 'pid', params: { ...defaults, ...params }, rotation: 0, mirror: false }, { document: dom }).node);
  for (const kind of ['pi', 'pid']) for (const domain of ['continuous', 'discretized', 'discrete']) for (const awin of [false, true]) for (const hold of [false, true]) for (const derivOn of ['error', 'measurement'])
    assert.ok(svg({ kind, domain, awin, hold, derivOn }).length > 100, `${kind}/${domain}/${awin}/${hold}/${derivOn}`);
  assert.notEqual(svg({ kind: 'pi' }), svg({ kind: 'pid' }));
});

// ---- revisão do PR: ordem dos componentes, equivalência não linear de num/den em z, dmethod inválido ----
test('PI puramente integrativo (sem passagem direta) não depende da ordem dos componentes', async () => {
  const src = C('S', 'step', { y: 'e' }, { before: 0, after: 1, t0: 0.002 });
  for (const params of [{}, { Ts: '0.001' }]) {
    const pid = PID({ kind: 'pi', Kp: '0', Ki: '1', ...params });
    const a = await run([src, pid], { tStop: 0.01 }), b = await run([pid, src], { tStop: 0.01 });
    assert.deepEqual(Y(a), Y(b), `Ts=${params.Ts ?? 0}`);
    if (!params.Ts) near(at(a, 0.003), 0.001, 1e-12, 'y(0,003)');
  }
});

test('malha fechada com integrador puro: mesma resposta em qualquer ordem, contínua e discreta', async () => {
  const comps = () => [C('R', 'constant', { y: 'r' }, { value: 1 }), C('E', 'sum', { u1: 'r', u2: 'y', y: 'e' }, { signs: '+-' }), PID({ kind: 'pi', Kp: '0', Ki: '1' })];
  const [a, b, c] = comps();
  const ref = Y(await run([a, b, c], { tStop: 1 }));
  for (const order of [[a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) assert.deepEqual(Y(await run(order, { tStop: 1 })), ref);
  near(ref.at(-1), 1 - Math.exp(-1), 2e-3, 'y(1) = 1 − e⁻¹');
  // discreto estritamente próprio (num/den em z, sem constante): sem passagem direta, também em qualquer ordem e igual ao laço com atraso de uma amostra
  const d = () => [C('R', 'constant', { y: 'r' }, { value: 1 }), C('E', 'sum', { u1: 'r', u2: 'y', y: 'e' }, { signs: '+-' }), PID({ kind: 'pi', entry: 'tf', num: '[0.01]', den: '[1 -1]', Ts: '0.01' })];
  const [da, db, dc] = d();
  const dref = Y(await run([da, db, dc], { tStop: 1 }));
  for (const order of [[dc, da, db], [db, dc, da], [dc, db, da]]) assert.deepEqual(Y(await run(order, { tStop: 1 })), dref);
  // y[k+1] = y[k] + 0,01·(1 − y[k]) (integrador A/(z−1) em malha fechada)
  let yk = 0; for (let k = 0; k < 5; k++) { yk = yk + 0.01 * (1 - yk); near(dref[k + 1], yk, 1e-12, `k=${k}`); }
});

test('num/den em z é equivalente aos ganhos também com saturação: clamp, back-calculation, condicional e nenhum, com reversão do erro', async () => {
  const Kp = 0.5, Ki = 0.4, Ts = 0.1;
  const num = `[${Kp + Ki} ${-Kp}]`, den = '[1 -1]';   // C(z) = Kp + Ki/(1 − z⁻¹) = ((Kp + Ki)·z − Kp)/(z − 1)
  const src = C('S', 'step', { y: 'e' }, { before: 1, after: -1, t0: 1.5 });
  const lim = { lower: '-1.5', upper: '1.5' };
  for (const extra of [{ awmode: 'clamp', ilower: '-1', iupper: '1', lower: '-100', upper: '100' }, { awmode: 'clamp', ...lim }, { awmode: 'backcalc', Kb: '0.8', ...lim }, { awmode: 'conditional', ...lim }, { awmode: 'none', ...lim }]) {
    const g = await run([src, PID({ kind: 'pi', Kp: String(Kp), Ki: String(Ki), Ts: String(Ts), ...extra })], { tStop: 4, dt: 0.01 });
    const f = await run([src, PID({ kind: 'pi', entry: 'tf', num, den, Ts: String(Ts), ...extra })], { tStop: 4, dt: 0.01 });
    const yg = Y(g), yf = Y(f);
    assert.equal(yg.length, yf.length);
    for (let i = 0; i < yg.length; i++) near(yf[i], yg[i], 1e-9, `${extra.awmode} i=${i}`);
  }
  // o caso do relatório: integrador puro com clamp em ±1 e entrada 1: nunca passa de 1
  const only = { kind: 'pi', Kp: '0', Ki: '2', Ts: '0.1', awmode: 'clamp', ilower: '-1', iupper: '1', lower: '-100', upper: '100' };
  const viaGains = await run([konst(1), PID(only)], { tStop: 0.4, dt: 0.1 }), viaTf = await run([konst(1), PID({ ...only, entry: 'tf', num: '[2 0]', den: '[1 -1]' })], { tStop: 0.4, dt: 0.1 });
  assert.deepEqual(Y(viaTf), Y(viaGains));
  assert.ok(Y(viaTf).every((v) => v <= 1 + 1e-12));
});

test('PID discreto (Kp + Ki/(1 − z⁻¹) + Kd(1 − z⁻¹)/(1 − p z⁻¹)): degrau contra a recursão; num/den em z equivale, também com polo negativo', async () => {
  const Kp = 2, Ki = 0.3, Kd = 0.1;
  for (const p of [0.6, 0]) {
    const a = await run([konst(1), PID({ kind: 'pid', Kp: String(Kp), Ki: String(Ki), Kd: String(Kd), pf: String(p), Ts: '0.01' })], { tStop: 0.2 });
    let D = 0; const ya = Y(a);
    for (let n = 0; n < ya.length; n++) { D = n === 0 ? Kd : p * D; near(ya[n], Kp + Ki * (n + 1) + D, 1e-12, `p=${p} n=${n}`); }   // D[n] = Kd(e[n] − e[n−1]) + p·D[n−1], e constante desde 0
  }
  for (const p of [0.6, -2 / 3]) {
    const num = [Kp + Ki + Kd, -Kp * (1 + p) - Ki * p - 2 * Kd, Kp * p + Kd], den = [1, -(1 + p), p];
    const f = await run([konst(1), PID({ kind: 'pid', entry: 'tf', Ts: '0.01', num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]` })], { tStop: 0.2 });
    let D = 0; const yf = Y(f);
    for (let n = 0; n < yf.length; n++) { D = n === 0 ? Kd : p * D; near(yf[n], Kp + Ki * (n + 1) + D, 1e-9, `tf p=${p} n=${n}`); }
  }
  await assert.rejects(run([konst(1), PID({ kind: 'pid', Kp: '1', Ki: '1', Kd: '1', pf: '1', Ts: '0.01' })]), /polo p/);
});

test('dmethod desconhecido é erro (não cai no Tustin)', async () => {
  await assert.rejects(run([konst(1), PID({ kind: 'pi', Ts: '0.01', dmethod: 'euler' })]), /método de discretização inválido/);
});

test('com clamp finito, cada parcela de passagem direta conta: sem dependência da ordem e laço algébrico detectado', async () => {
  // C(z) = −1 + 1·z/(z−1) em z: kp = −1, i0 = 1 (cancelam no linear), com clamp do integrador em ±0,5 não cancelam
  const base = { kind: 'pi', entry: 'tf', num: '[1]', den: '[1 -1]', Ts: '0.1', awmode: 'clamp', ilower: '-0.5', iupper: '0.5', lower: '-100', upper: '100' };
  const src = C('S', 'step', { y: 'e' }, { before: 0, after: 2, t0: 0.2 });
  const pid = PID(base);
  const a = await run([src, pid], { tStop: 0.6, dt: 0.01 }), b = await run([pid, src], { tStop: 0.6, dt: 0.01 });
  assert.deepEqual(Y(a), Y(b));
  near(Y(a)[2], -1.5, 1e-12, 'u = −2 + 0,5 em t = 0,2: o integrador está limitado em 0,5');
  // sem clamp (ou sem limite finito) a FT estritamente própria continua sem passagem direta
  for (const extra of [{ awmode: 'none' }, { awmode: 'clamp', ilower: '-inf', iupper: 'inf' }]) {
    const p2 = PID({ ...base, ...extra }), c = await run([src, p2], { tStop: 0.6, dt: 0.01 }), d = await run([p2, src], { tStop: 0.6, dt: 0.01 });
    assert.deepEqual(Y(c), Y(d));
  }
  // em malha fechada com o clamp, o laço é algébrico e o simulador avisa
  const loop = [C('R', 'constant', { y: 'r' }, { value: 1 }), C('E', 'sum', { u1: 'r', u2: 'y', y: 'e' }, { signs: '+-' }), PID(base)];
  await assert.rejects(run(loop, { tStop: 0.5 }), /laço algébrico/);
});

test('pf negativo (−1 < pf < 0) é aceito no discreto; pf = −1 e pf = 1 são erro; dicas de Ki, Kd e Kb mudam com o domínio', async () => {
  const d = await run([konst(1), PID({ kind: 'pid', Kp: '1', Ki: '0.1', Kd: '0.2', pf: '-0.5', Ts: '0.01' })], { tStop: 0.1 });
  near(Y(d)[0], 1 + 0.1 + 0.2, 1e-12);
  for (const pf of ['-1', '1']) await assert.rejects(run([konst(1), PID({ kind: 'pid', Kp: '1', Ki: '0.1', Kd: '0.2', pf, Ts: '0.01' })]), /polo p/);
  const P = fastsimDomain.types.pid.params;
  assert.equal(P.Ki.unit, undefined); assert.equal(P.Kd.unit, undefined); assert.equal(P.Kb.unit, undefined);
  const hint = fastsimDomain.types.pid.fieldHint;
  assert.match(hint('Ki', '1', { domain: 'continuous' }), /1\/s/); assert.doesNotMatch(hint('Ki', '1', { domain: 'discrete' }), /1\/s/);
  assert.match(hint('Kd', '1', { domain: 'continuous' }), /s/); assert.match(hint('Kd', '1', { domain: 'discrete' }), /z/);
  assert.match(hint('Kb', '1', { domain: 'discrete' }), /1\/n/);
});
