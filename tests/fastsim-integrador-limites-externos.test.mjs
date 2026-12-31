// Integrador com limites externos (layout `ext-limits`): `lo` embaixo e `hi` em cima, lidos a cada passo (docs/FAST-SIM.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';
import { fastsimSymbolRenderer } from '../assets/js/editor/domains/fastsim-view.js';
import { openArrow } from '../assets/js/editor/arrow-symbols.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-ext-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop: 1, dt: 1e-3, decimation: 1, ...sim } }, {}, { loader });
const Y = (d, n = 'y') => Array.from(d.signals[n]);
const K = (id, net, value) => C(id, 'constant', { y: net }, { value });

test('portas do layout ext-limits: u, lo, hi, y (editor e motor)', () => {
  assert.deepEqual(portSpecs('integrator', { layout: 'ext-limits' }).map((p) => p.id), ['u', 'lo', 'hi', 'y']);
  const ps = fastsimDomain.types.integrator.ports({ layout: 'ext-limits' });
  assert.deepEqual(ps.map((p) => p.id).sort(), ['hi', 'lo', 'u', 'y']);
  const at = (id) => ps.find((p) => p.id === id);
  assert.ok(at('hi').offset.y < at('u').offset.y && at('lo').offset.y > at('u').offset.y, 'hi em cima, lo embaixo');
});

test('símbolo ext-limits: entradas verticais independentes, setas na borda e rótulos dentro do corpo', () => {
  const fake = { createElementNS: (_ns, tag) => ({
    tag, attrs: {}, children: [], style: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    append(...c) { this.children.push(...c); },
    appendChild(c) { this.children.push(c); return c; },
    set textContent(v) { this.text = v; }
  }) };
  const render = (params) => fastsimSymbolRenderer({
    id: 'INT1', type: 'integrator', position: { x: 0, y: 0 }, rotation: 0, mirror: false, params
  }, { document: fake }).node.children;
  for (const extra of [{ domain: 'continuous' }, { domain: 'discretized', dmethod: 'tustin' },
    ...['forward', 'backward', 'trapezoidal'].map(imethod => ({ domain: 'discrete', imethod }))]) {
    const nodes = render({ layout: 'ext-limits', ...extra });
    const body = nodes.find(n => n.tag === 'rect').attrs;
    assert.equal(body.y, '10');
    assert.equal(body.height, '40');
    const leads = nodes.find(n => n.tag === 'path' && !n.attrs.class).attrs.d;
    assert.equal(leads, 'M0 20H10M40 0V10M40 60V50M70 20H80');
    const arrows = nodes.filter(n => n.attrs.class === 'fs-arrow').map(n => n.attrs.d);
    assert.deepEqual(arrows, [openArrow(10, 20), openArrow(40, 10, 0, 1), openArrow(40, 50, 0, -1)]);
    const pins = nodes.filter(n => n.attrs['data-pin']).map(n => [n.attrs['data-pin'], n.attrs.cx, n.attrs.cy]);
    assert.deepEqual(pins, [['u', '0', '20'], ['hi', '40', '0'], ['lo', '40', '60'], ['y', '80', '20']]);
    const label = name => nodes.find(n => n.tag === 'g' && n.children.some(c => c.text === name));
    assert.match(label('hi').attrs.transform, /^translate\(53 16\)/);
    assert.match(label('lo').attrs.transform, /^translate\(53 44\)/);
    const fraction = nodes.find(n => n.attrs['data-tex']?.startsWith('\\frac'));
    assert.match(fraction.attrs.transform, /^translate\(40 30\)/);
  }
  // Reset/pause layouts retain their previous body and bottom leads.
  for (const [layout, expected, height] of [
    ['normal', 'M0 20H10M70 20H80', '30'],
    ['reset', 'M0 20H10M40 60V50M70 20H80', '45'],
    ['reset-pause', 'M0 20H10M30 60V50M50 60V50M70 20H80', '45'],
    ['wrap-pause', 'M0 20H10M40 60V50M70 20H80', '45']
  ]) {
    const nodes = render({ layout });
    assert.equal(nodes.find(n => n.tag === 'path' && !n.attrs.class).attrs.d, expected);
    const body = nodes.find(n => n.tag === 'rect').attrs;
    assert.equal(body.y, '5');
    assert.equal(body.height, height);
  }
});

for (const integration of ['euler', 'tustin', 'rk4']) {
  test(`limites constantes por sinal = lower/upper fixos (${integration})`, async () => {
    for (const [u, lo, hi] of [[1, -0.3, 0.5], [-1, -0.3, 0.5]]) {
      const ext = await run([K('U', 'u', u), K('L', 'lo', lo), K('H', 'hi', hi), C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits' }), probe('y')], { integration });
      const fix = await run([K('U', 'u', u), C('I', 'integrator', { u: 'u', y: 'y' }, { layout: 'normal', lower: String(lo), upper: String(hi) }), probe('y')], { integration });
      Y(ext).forEach((v, k) => assert.ok(Math.abs(v - Y(fix)[k]) < 1e-12, `${integration} u=${u} k=${k}`));
      assert.ok(Math.abs(Y(ext).at(-1) - (u > 0 ? hi : lo)) < 1e-9);
    }
  });
}

test('limite superior variável (rampa) segura o estado: ao subir o teto, o integrador volta a subir', async () => {
  // u = 10, hi(t) = 0.2 até t = 0,5 e 0.6 depois; lo = -1
  const d = await run([K('U', 'u', 10), K('L', 'lo', -1), C('S', 'step', { y: 'hi' }, { t0: 0.5, before: 0.2, after: 0.6 }), C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits' }), probe('y')], { integration: 'euler' });
  const y = Y(d), t = Array.from(d.t);
  assert.ok(Math.max(...y.filter((_, k) => t[k] < 0.49)) <= 0.2 + 1e-12);
  assert.ok(Math.abs(y.at(-1) - 0.6) < 1e-9);
});

test('limite inferior acima do estado empurra o estado para cima (lo manda mesmo com u = 0)', async () => {
  const d = await run([K('U', 'u', 0), K('L', 'lo', 0.4), K('H', 'hi', 1), C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', x0: '0' }), probe('y')], { integration: 'euler' });
  assert.ok(Math.abs(Y(d).at(-1) - 0.4) < 1e-12);
});

test('discreto (dintegrator): limites externos saturam a saída', async () => {
  const d = await run([K('U', 'u', 1), K('L', 'lo', -0.25), K('H', 'hi', 0.3), C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', domain: 'discrete', Ts: 0.01, imethod: 'forward' }), probe('y')]);
  assert.ok(Math.abs(Y(d).at(-1) - 0.3) < 1e-12);
  assert.ok(Math.max(...Y(d)) <= 0.3 + 1e-12);
});

test('integrador vetorial: um limite por elemento (contínuo e discreto)', async () => {
  for (const extra of [{}, { domain: 'discrete', Ts: 0.001, imethod: 'forward' }]) {
    const d = await run([C('U', 'constant', { y: 'u' }, { value: [1, 1, 1] }), K('L', 'lo', -1), C('H', 'constant', { y: 'hi' }, { value: [0.2, 0.7, 5] }),
      C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', x0: '[0 0 0]', ...extra }), probe('y')], { integration: 'euler' });
    const cols = d.signals.y.map((c) => Array.from(c).at(-1));   // uma coluna por elemento
    assert.ok(Math.abs(cols[0] - 0.2) < 1e-9 && Math.abs(cols[1] - 0.7) < 1e-9 && cols[2] > 0.9, JSON.stringify(cols));
  }
});

test('limite com largura incompatível ou complexo é rejeitado ao iniciar (contínuo e discreto)', async () => {
  for (const extra of [{}, { domain: 'discrete', Ts: 0.001, imethod: 'forward' }]) {
    await assert.rejects(run([C('U', 'constant', { y: 'u' }, { value: [0, 0, 0] }), K('L', 'lo', -1), C('H', 'constant', { y: 'hi' }, { value: [0.2, 0.7] }),
      C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', x0: '[1 1 1]', ...extra }), probe('y')]), /largura/);
  }
});

test('limites invertidos (lo > hi): o superior vence; NaN não limita aquele lado', async () => {
  const inv = await run([K('U', 'u', 0), K('L', 'lo', 0.8), K('H', 'hi', 0.3), C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', x0: '0.5' }), probe('y')], { integration: 'euler' });
  assert.ok(Math.abs(Y(inv).at(-1) - 0.3) < 1e-12);
  const nan = await run([K('U', 'u', 1), K('L', 'lo', NaN), K('H', 'hi', NaN), C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits' }), probe('y')], { integration: 'euler' });
  assert.ok(Math.abs(Y(nan).at(-1) - 1) < 1e-2);
});

test('discreto: limite produzido por bloco listado depois do integrador vale no mesmo instante, em qualquer ordem e regra', async () => {
  for (const imethod of ['forward', 'backward', 'trapezoidal']) {
    const mk = (swap) => {
      const parts = [C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', domain: 'discrete', Ts: 0.1, imethod, x0: '0.6' }),
        C('S', 'step', { y: 'h0' }, { t0: 0.45, before: 0.8, after: 0.2 }), C('G', 'gain', { u: 'h0', y: 'hi' }, { K: 1 })];
      return [K('U', 'u', 0), K('L', 'lo', -1), ...(swap ? parts.reverse() : parts), probe('y')];
    };
    const a = await run(mk(false), { tStop: 1, dt: 0.01 }), b = await run(mk(true), { tStop: 1, dt: 0.01 });
    assert.deepEqual(Y(a), Y(b), imethod);
    const t = Array.from(a.t), y = Y(a);
    y.forEach((v, k) => { if (t[k] >= 0.5 + 1e-9) assert.ok(v <= 0.2 + 1e-12, `${imethod} t=${t[k]}`); });
    assert.ok(y.some((v, k) => t[k] < 0.45 && Math.abs(v - 0.6) < 1e-12));
  }
});

test('predictive (explícito e Tustin rebaixado): teto descendente não depende da ordem dos blocos; vale o limite do passo anterior', async () => {
  const mk = (swap, laco) => {
    const parts = [C('I', 'integrator', { u: laco ? 'e' : 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', x0: '0.6' }),
      C('S', 'step', { y: 'h0' }, { t0: 0.45, before: 0.8, after: 0.2 }), C('G', 'gain', { u: 'h0', y: 'hi' }, { K: 1 })];
    if (laco) parts.push(C('F', 'gain', { u: 'y', y: 'e' }, { K: -1 }));   // realimentação em u: o Tustin vira predictive
    return [K('U', 'u', 0), K('L', 'lo', -1), ...(swap ? parts.reverse() : parts), probe('y')];
  };
  for (const [integration, laco] of [['predictive', false], ['tustin', true]]) {
    const a = await run(mk(false, laco), { tStop: 1, dt: 0.01, integration }), b = await run(mk(true, laco), { tStop: 1, dt: 0.01, integration });
    assert.deepEqual(Y(a), Y(b), integration);
    const t = Array.from(a.t), y = Y(a);
    y.forEach((v, k) => { if (t[k] >= 0.47) assert.ok(v <= 0.2 + 1e-12, `${integration} t=${t[k]} y=${v}`); });
  }
});

test('limite complexo é rejeitado de fato (contínuo e discreto)', async () => {
  for (const extra of [{}, { domain: 'discrete', Ts: 0.001, imethod: 'forward' }]) {
    await assert.rejects(run([K('U', 'u', 0), K('R', 're', 1), K('M', 'im', 1), C('Z', 'real2complex', { re: 're', im: 'im', z: 'lo' }), K('H', 'hi', 2),
      C('I', 'integrator', { u: 'u', lo: 'lo', hi: 'hi', y: 'y' }, { layout: 'ext-limits', ...extra }), probe('y')]), /complex/);
  }
});
