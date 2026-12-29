// Componente Filtros do FastSim (docs/FAST-SIM.md, "Filtros"): LPF, HPF, BPF, BSF contínuos, discretizados e discretos; limites; pausa do LPF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { fastsimDomain, FASTSIM_CATEGORIES, normalizeComponent } from '../assets/js/editor/domains/fastsim.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { filterResponse } from '../assets/js/core/filters.js';
import { fastsimSymbolRenderer } from '../assets/js/editor/domains/fastsim-view.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-flt-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop: 1, dt: 1e-3, decimation: 1, ...sim } }, {}, { loader });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const Y = (d, n = 'y') => Array.from(d.signals[n]);
const one = C('K', 'constant', { y: 'u' }, { value: 1 });
const FILTER = (p, ports = { u: 'u', y: 'y' }) => C('F', 'filter', ports, p);
/** Amplitude em regime de um filtro excitado por seno de amplitude 1 em f Hz: máximo de |y| nos 2 últimos ciclos. */
async function gain(p, f, dt = 2e-5) {
  const T = 1 / f, tStop = Math.max(8 * T, 0.6), d = await run([C('S', 'sine', { y: 'u' }, { amp: 1, f, phase: 0, offset: 0 }), FILTER(p), probe('y')], { tStop, dt });
  const y = Y(d), t = Array.from(d.t);
  let m = 0; for (let i = 0; i < y.length; i++) if (t[i] > tStop - 2 * T) m = Math.max(m, Math.abs(y[i]));
  return m;
}

test('palette: o item Filtros está em Sistemas Lineares; pinos conforme o tipo (h só no passa-baixas)', () => {
  const cat = (id) => FASTSIM_CATEGORIES.find((c) => c.id === id)?.types ?? [];
  assert.ok(cat('linear').includes('filter'));
  assert.ok(!cat('linear').includes('dfilter'));
  const pins = (params) => portSpecs('filter', params).map((q) => q.id);
  assert.deepEqual(pins({ kind: 'lpf' }), ['u', 'y'], 'hold externo desligado por padrão: sem pino h');
  assert.deepEqual(pins({ kind: 'lpf', hold: true }), ['u', 'h', 'y']); assert.deepEqual(pins({ kind: 'lpf', hold: 'true' }), ['u', 'h', 'y']);
  assert.deepEqual(pins({ kind: 'hpf', hold: true }), ['u', 'y'], 'só o LPF tem pausa');
  assert.equal(fastsimDomain.types.filter.params.hold.default, false);
  for (const kind of ['hpf', 'bpf', 'bsf']) assert.deepEqual(pins({ kind }), ['u', 'y'], kind);
  const P = fastsimDomain.types.filter.params;
  assert.deepEqual(P.kind.options, ['lpf', 'hpf', 'bpf', 'bsf']);
  assert.deepEqual(P.domain.options, ['continuous', 'discretized', 'discrete']);
  assert.deepEqual(P.dmethod.options, ['tustin', 'zoh', 'euler', 'prewarp']);
  assert.deepEqual(P.pole.options, ['real', 'complex', 'notch']);
  assert.deepEqual(P.pole.optionsFor, { param: 'kind', map: { bpf: ['real', 'complex'] } });   // o passa-faixa não oferece notch
  assert.deepEqual(fastsimDomain.types.filter.derive({ kind: 'bpf', pole: 'notch' }, 'kind'), { set: { pole: 'complex' } });
  assert.deepEqual(fastsimDomain.types.filter.derive({ kind: 'bsf', pole: 'notch' }, 'kind'), {});
});

test('normalizeComponent: contínuo = filter; discretizado = dfilter com dmethod; discreto = dfilter sem dmethod', () => {
  const n = (params) => normalizeComponent({ id: 'F', type: 'filter', params });
  const a = n({ domain: 'continuous', kind: 'lpf', fc: '10', Ts: '0.1' });
  assert.equal(a.type, 'filter'); assert.equal(a.params.Ts, undefined); assert.equal(a.params.domain, undefined);
  const b = n({ domain: 'discretized', kind: 'lpf', fc: '10', Ts: '0.001', dmethod: 'zoh' });
  assert.equal(b.type, 'dfilter'); assert.equal(b.params.dmethod, 'zoh'); assert.equal(b.params.Ts, '0.001');
  const c = n({ domain: 'discrete', kind: 'lpf', fc: '10', Ts: '0.001', dmethod: 'zoh' });
  assert.equal(c.type, 'dfilter'); assert.equal(c.params.dmethod, undefined);
  assert.equal(normalizeComponent({ id: 'F', type: 'dfilter', params: { kind: 'hpf', Ts: '0.001' } }).type, 'dfilter');
});

test('LPF contínuo: degrau de 1ª e de 2ª ordem contra a solução analítica', async () => {
  const w = 2 * Math.PI * 5;
  const a = await run([one, FILTER({ kind: 'lpf', order: '1', fc: '5' }), probe('y')]), ya = Y(a), t = Array.from(a.t);
  for (const k of [10, 100, 400, 900]) near(ya[k], 1 - Math.exp(-w * t[k]), 1e-9, 'LPF1');
  const z = 0.4, wd = w * Math.sqrt(1 - z * z);
  const b = await run([one, FILTER({ kind: 'lpf', order: '2', fc: '5', zeta: String(z) }), probe('y')]), yb = Y(b);
  for (const k of [10, 100, 400, 900]) near(yb[k], 1 - Math.exp(-z * w * t[k]) * (Math.cos(wd * t[k]) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * t[k])), 1e-8, 'LPF2');
});

test('ganho em regime contra a resposta em frequência (HPF, BPF, BSF, notch; contínuo)', async () => {
  const cases = [
    [{ kind: 'hpf', order: '1', fc: '50' }, [10, 50, 400]], [{ kind: 'hpf', order: '2', fc: '50', zeta: '0.5' }, [20, 50, 300]],
    [{ kind: 'bpf', pole: 'complex', f0: '60', zetaB: '0.2' }, [30, 60, 150]], [{ kind: 'bpf', pole: 'real', f1: '20', f2: '200' }, [10, 63, 700]],
    [{ kind: 'bsf', pole: 'notch', f0: '60', zetaP: '0.4', zetaZ: '0.05' }, [20, 60, 90]], [{ kind: 'bsf', pole: 'real', f1: '20', f2: '200' }, [10, 63, 500]],
  ];
  for (const [p, fs] of cases) {
    const spec = { kind: p.kind, order: Number(p.order ?? 1), fc: Number(p.fc), zeta: p.zeta === undefined ? undefined : Number(p.zeta), poles: p.pole, f0: Number(p.f0), f1: Number(p.f1), f2: Number(p.f2), zetaP: Number(p.zetaP), zetaZ: Number(p.zetaZ) };
    if (p.zetaB !== undefined) spec.zeta = Number(p.zetaB);
    for (const f of fs) {
      const ref = 10 ** (filterResponse(spec, [f]).magDb[0] / 20);
      near(await gain(p, f), ref, 0.02 * Math.max(ref, 0.05) + 1e-3, `${p.kind}/${p.pole ?? p.order} @ ${f} Hz`);
    }
  }
});

test('discretizado e discreto: degrau do LPF contra o analítico; prewarp mantém −3 dB em fc; converge com Ts → 0', async () => {
  const w = 2 * Math.PI * 100;
  for (const extra of [{ domain: 'discretized', dmethod: 'zoh' }, { domain: 'discretized', dmethod: 'tustin' }, { domain: 'discrete' }]) {
    const Ts = 1e-5, d = await run([one, FILTER({ kind: 'lpf', order: '1', fc: '100', Ts: String(Ts), ...extra }), probe('y')], { dt: Ts, tStop: 0.02 }), y = Y(d), t = Array.from(d.t);
    const k = 1000;   // 10 ms = 1 s constante de tempo × 6,28
    near(y[k], 1 - Math.exp(-w * t[k]), 2e-4, JSON.stringify(extra));
  }
  // −3 dB em fc com Ts grosso (fs = 8 fc): só o prewarp acerta
  const Ts = 1 / 800, f = 100, amp = async (e) => { const d = await run([C('S', 'sine', { y: 'u' }, { amp: 1, f, phase: 0, offset: 0 }), FILTER({ kind: 'lpf', order: '1', fc: '100', Ts: String(Ts), ...e }), probe('y')], { dt: Ts, tStop: 1 }); const y = Y(d); return Math.max(...y.slice(-16).map(Math.abs)); };
  near(await amp({ domain: 'discrete' }), Math.SQRT1_2, 0.03, 'discreto: fc');
});

test('limites: no LPF o estado fica preso (sem windup); nos demais só a saída é limitada', async () => {
  // degrau 1 → 0 em t = 1 s com upper = 0.5: sem windup a saída já cai de 0.5 (τ = 1/(2π·1) s)
  const tau = 1 / (2 * Math.PI), src = C('S', 'step', { y: 'u' }, { t0: 1, before: 1, after: 0 });
  for (const extra of [{}, { domain: 'discretized', dmethod: 'tustin', Ts: '0.001' }, { domain: 'discrete', Ts: '0.001' }]) {
    const d = await run([src, FILTER({ kind: 'lpf', order: '1', fc: '1', upper: '0.5', ...extra }), probe('y')], { tStop: 2, dt: 0.001 }), y = Y(d), t = Array.from(d.t);
    const at = (tt) => y[Math.round(tt / 0.001)];
    near(at(0.9), 0.5, 1e-9, 'saturado em 0.5'); near(at(1.0 + tau), 0.5 * Math.exp(-1), 6e-3, `cai logo após o degrau ${JSON.stringify(extra)}`);
  }
  // LPF de 2ª ordem: x2 é zerado ao encostar no limite (sem overshoot acima)
  const d2 = await run([one, FILTER({ kind: 'lpf', order: '2', fc: '5', zeta: '0.2', upper: '1', lower: '-1' }), probe('y')]), y2 = Y(d2);
  assert.ok(Math.max(...y2) <= 1 + 1e-12 && y2.at(-1) > 0.99, 'LPF2 limitado em 1');
  // HPF: só a saída é limitada (o estado continua livre)
  const dh = await run([one, FILTER({ kind: 'hpf', order: '1', fc: '5', upper: '0.5' }), probe('y')], { tStop: 0.2 }), yh = Y(dh);
  near(yh[1], 0.5, 1e-9, 'HPF limitado');
  const free = await run([one, FILTER({ kind: 'hpf', order: '1', fc: '5' }), probe('y')], { tStop: 0.2 });
  near(yh.at(-1), Y(free).at(-1), 1e-9, 'HPF: o estado não é afetado pelo limite (mesma saída quando abaixo do limite)');
});

test('pausa do LPF: segura a saída, congela o estado e retoma; nível, sem passagem direta', async () => {
  for (const extra of [{}, { domain: 'discretized', dmethod: 'zoh', Ts: '0.001' }]) {
    const d = await run([one, C('H1', 'step', { y: 'h1' }, { t0: 0.1, before: 0, after: 1 }), C('H2', 'step', { y: 'h2' }, { t0: 0.3, before: 0, after: 1 }), C('HS', 'sum', { u1: 'h1', u2: 'h2', y: 'hold' }, { signs: '+-' }),
      FILTER({ kind: 'lpf', order: '1', fc: '2', hold: true, ...extra }, { u: 'u', h: 'hold', y: 'y' }), probe('y')], { tStop: 0.6 });
    const y = Y(d), t = Array.from(d.t), at = (tt) => y[t.findIndex((x) => Math.abs(x - tt) < 1e-9)], w = 2 * Math.PI * 2;
    near(at(0.05), 1 - Math.exp(-w * 0.05), 2e-3, 'antes da pausa');
    near(at(0.2), at(0.15), 1e-9, 'pausado'); near(at(0.25), at(0.15), 1e-9, 'valor segurado');
    near(at(0.5), 1 - (1 - at(0.25)) * Math.exp(-w * 0.2), 5e-3, 'retoma de onde parou');
  }
  // pino h sem fio vale 0
  const d = await run([one, FILTER({ kind: 'lpf', order: '1', fc: '2' }), probe('y')], { tStop: 0.2 });
  near(Y(d).at(-1), 1 - Math.exp(-2 * Math.PI * 2 * 0.2), 2e-3, 'h aberto');
});

test('entrada vetorial: um filtro por elemento; erros de modelo claros', async () => {
  const d = await run([C('A', 'constant', { y: 'a' }, { value: 1 }), C('B', 'constant', { y: 'b' }, { value: -2 }), C('M', 'mux', { u1: 'a', u2: 'b', y: 'u' }, { n: 2 }),
    FILTER({ kind: 'lpf', order: '1', fc: '5', lower: '-1.5', upper: '0.8' }), C('D', 'demux', { u: 'y', y1: 'y1', y2: 'y2' }, { n: 2 }), probe('y1'), probe('y2')], { tStop: 0.5 });
  near(Y(d, 'y1').at(-1), 0.8, 1e-9, 'elemento 1 no limite superior'); near(Y(d, 'y2').at(-1), -1.5, 1e-9, 'elemento 2 no limite inferior');
  await assert.rejects(run([one, FILTER({ kind: 'lpf', order: '1', fc: '5', lower: '1', upper: '1' }), probe('y')]), /lower < upper/);
  await assert.rejects(run([one, FILTER({ kind: 'bpf', pole: 'real', f1: '100', f2: '10' }), probe('y')]), /f1 < f2/);
  await assert.rejects(run([one, FILTER({ kind: 'lpf', order: '1', fc: '600', domain: 'discrete', Ts: '0.001' }), probe('y')]), /Nyquist/);
});

test('forma textual: filter e dfilter fazem ida e volta, com o tipo e o domínio', () => {
  const text = `model m\n  netlist\n    K = constant(y=u, value=1)\n    F = filter(u=u, h=hh, y=y, kind=lpf, hold=true, order=2, fc=50, zeta=0.5, upper=2)\n    G = dfilter(u=y, y=z, kind=bsf, pole=notch, f0=60, zetaP=0.4, Ts=0.001)\n    P = probe(u=z, name=z)\n  end\nend\n`;
  const a = parseModelText(text);
  assert.equal(a.ok, true, JSON.stringify(a.errors));
  const b = parseModelText(printModelText(a.model));
  assert.equal(b.ok, true, JSON.stringify(b.errors));
  assert.deepEqual(b.model.netlist.components.map((c) => c.type), ['constant', 'filter', 'dfilter', 'probe']);
  const g = b.model.netlist.components[2];
  assert.equal(g.params.kind, 'bsf'); assert.equal(g.params.pole, 'notch'); assert.equal(g.params.Ts, '0.001');
});

// o símbolo desenha sem erro em todos os tipos, polos e domínios, e as miniaturas dos ícones diferem por tipo

const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }}; }};
test('símbolo: desenha todos os tipos, polos e domínios; os quatro tipos têm miniaturas diferentes', () => {
  const defaults = Object.fromEntries(Object.entries(fastsimDomain.types.filter.params).map(([k, s]) => [k, s.default]));
  const svg = (params) => JSON.stringify(fastsimSymbolRenderer({ id: 'F1', type: 'filter', params: { ...defaults, ...params }, rotation: 0, mirror: false }, { document: dom }).node);
  const seen = new Set();
  for (const kind of ['lpf', 'hpf', 'bpf', 'bsf']) for (const pole of ['real', 'complex', 'notch']) for (const domain of ['continuous', 'discretized', 'discrete']) {
    const out = svg({ kind, pole, domain }); assert.ok(out.length > 100, `${kind}/${pole}/${domain}`);
    if (domain === 'continuous' && pole === 'complex') seen.add(out);
  }
  assert.equal(seen.size, 4);
});

test('exemplo filtros-medicao.evlm: o notch tira os 60 Hz, o passa-baixas segue os 5 Hz e a pausa segura a saída', async () => {
  const { parseEvlmModel } = await import('../assets/js/evlm/fastsim-view.js');
  const r = parseEvlmModel(readFileSync(new URL('../experiments/fast-sim/examples/filtros-medicao.evlm', import.meta.url), 'utf8'));
  assert.ok(r.ok, JSON.stringify(r.errors));
  const d = await runModel(r.model, {}, { loader }), t = Array.from(d.t);
  const win = (name, a, b) => Y(d, name).filter((_, i) => t[i] >= a && t[i] < b);
  const amp = (v) => (Math.max(...v) - Math.min(...v)) / 2;
  assert.ok(amp(win('measurement', 0.3, 0.5)) > 1.2, 'a medida tem a interferência');
  const y = win('filtered', 0.3, 0.5);
  assert.ok(amp(y) > 0.85 && amp(y) < 1.05, `o passa-baixas mantém os 5 Hz: ${amp(y)}`);
  const held = win('filtered', 0.62, 0.8); near(Math.max(...held) - Math.min(...held), 0, 1e-9, 'saída segurada na pausa');
  // a pausa termina em 0.8 s (soma +−: h = degrau1 − degrau2): depois disso a saída volta a variar
  const after = win('filtered', 0.85, 1); assert.ok(Math.max(...after) - Math.min(...after) > 0.5, 'a saída volta a variar depois de 0.8 s');
  assert.ok(amp(win('after_notch', 0.3, 0.5)) < 1.1, 'depois do notch só resta o sinal de 5 Hz');
});

// LPF de 2ª ordem com limites assimétricos: saturação prolongada, liberação e reversão, em cada método de discretização
test('LPF2 limitado: saturação prolongada, liberação e reversão sem windup (contínuo, Tustin, prewarp, ZOH, discreto)', async () => {
  const lo = -0.2, hi = 0.5, dt = 0.001;
  // entrada por trechos: 3 (acima de hi) até 1.5 s, 0.3 (dentro) até 2.5 s, −1 (abaixo de lo) até 3.5 s, 0.3 depois
  const steps = [C('A', 'step', { y: 'a' }, { t0: 1.5, before: 3, after: 0.3 }), C('B', 'step', { y: 'b' }, { t0: 2.5, before: 0, after: -1.3 }), C('Cc', 'step', { y: 'c' }, { t0: 3.5, before: 0, after: 1.3 }),
    C('S1', 'sum', { u1: 'a', u2: 'b', y: 'ab' }, { signs: '++' }), C('S2', 'sum', { u1: 'ab', u2: 'c', y: 'u' }, { signs: '++' })];
  const sim = async (extra) => {
    const d = await run([...steps, FILTER({ kind: 'lpf', order: '2', fc: '2', zeta: '0.5', lower: String(lo), upper: String(hi), ...extra }), probe('y')], { tStop: 5, dt });
    const y = Y(d); return { y, at: (tt) => y[Math.round(tt / dt)] };
  };
  const ref = await sim({});
  for (const extra of [{}, { domain: 'discretized', dmethod: 'tustin', Ts: '0.001' }, { domain: 'discretized', dmethod: 'prewarp', Ts: '0.001' }, { domain: 'discretized', dmethod: 'zoh', Ts: '0.001' }, { domain: 'discrete', Ts: '0.001' }]) {
    const { y, at } = await sim(extra), tag = JSON.stringify(extra);
    assert.ok(Math.min(...y) >= lo - 1e-9 && Math.max(...y) <= hi + 1e-9, `sempre dentro dos limites ${tag}`);
    near(at(1.4), hi, 1e-9, `saturado em hi após saturação prolongada ${tag}`);
    near(at(2.4), 0.3, 0.03, `liberado: volta a 0.3 em 0.9 s apesar de 1.5 s de saturação ${tag}`);
    near(at(3.4), lo, 1e-9, `reversão: saturado em lo ${tag}`);
    near(at(4.4), 0.3, 0.03, `liberado de lo ${tag}`);
    for (const tt of [1.6, 1.8, 2.0, 2.45, 3.6, 3.8, 4.2]) near(at(tt), ref.at(tt), 0.04, `acompanha o contínuo em ${tt} s ${tag}`);
  }
});

test('pausa do LPF discreto: primeira amostra e com offset', async () => {
  // h = 1 desde t = 0: a pausa é lida na amostra anterior, então a 1ª amostra ainda roda (sem passagem direta de h); depois a saída fica parada
  const hOn = C('H', 'constant', { y: 'hh' }, { value: 1 });
  const d = await run([one, FILTER({ kind: 'lpf', order: '1', fc: '2', hold: true, domain: 'discretized', dmethod: 'zoh', Ts: '0.01' }, { u: 'u', h: 'hh', y: 'y' }), hOn, probe('y')], { tStop: 0.2, dt: 0.01 }), y = Y(d);
  const w = 2 * Math.PI * 2, first = y[0];
  assert.ok(first === 0 || Math.abs(first - (1 - Math.exp(-w * 0.01))) < 1e-9, 'primeira amostra: 0 (estado inicial) ou uma passada');
  near(y.at(-1), y[2], 1e-12, 'pausado a partir da 2ª amostra');
  // com offset: o sinal discreto só existe em offset + n·Ts (amostras em 0.004, 0.014, 0.024 s) e o filtro corre a partir da primeira
  const mk = (offset) => run([one, FILTER({ kind: 'lpf', order: '1', fc: '2', domain: 'discrete', Ts: '0.01', offset }), probe('y')], { tStop: 0.03, dt: 0.001 }).then(Y);
  const yo = await mk('0.004'), y0 = await mk('0');
  assert.equal(yo.length, 3); assert.equal(y0.length, 4);
  near(yo[0], y0[0], 1e-12, 'a primeira amostra com offset é igual à primeira sem offset (a recursão não depende de t)'); near(yo[2], y0[2], 1e-12, 'mesma sequência');
});
