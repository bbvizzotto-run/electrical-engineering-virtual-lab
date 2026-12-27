// "Ver Bode" do bloco Filtros (fastsim/filter-bode.js): dados da figura e coeficientes em z, a partir dos campos de texto do inspetor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCoefficients, filterResponse } from '../assets/js/core/filters.js';
import { filterBode, filterCoefficientText, filterFromFields } from '../assets/js/fastsim/filter-bode.js';
import { acBodeSpec } from '../assets/js/circuits/analysis-figures.js';

const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);
const at = (r, node, f) => { const i = r.frequencies.reduce((best, x, k) => (Math.abs(Math.log(x / f)) < Math.abs(Math.log(r.frequencies[best] / f)) ? k : best), 0); return { mag: r.magnitudeDb[node][i], phase: r.phaseDeg[node][i], f: r.frequencies[i] }; };

test('contínuo: uma curva, −3 dB e −45° em fc no LPF de 1ª ordem; a grade vai de fc/100 a 100·fc', () => {
  const r = filterBode({ kind: 'lpf', domain: 'continuous', order: '1', fc: '100' });
  assert.deepEqual(r.nodes, ['continuous']); assert.equal(r.frequencies.length, 500);
  assert.ok(r.frequencies[0] <= 1.0001 && r.frequencies.at(-1) >= 9999);
  const p = at(r, 'continuous', 100);
  near(p.mag, -10 * Math.log10(2), 0.05, 'ganho em fc'); near(p.phase, -45, 1, 'fase em fc');
  const ac = acBodeSpec(r, { id: 3 });   // o formato é o que a figura espera
  assert.equal(ac.spec.axes.length, 2); assert.equal(ac.spec.axes[0].traces.length, 1);
});

test('discretizado: contínuo e discreto na mesma grade, até Nyquist; Tustin se afasta do contínuo perto de Nyquist', () => {
  const r = filterBode({ kind: 'lpf', domain: 'discretized', order: '1', fc: '100', Ts: '1/1000', dmethod: 'tustin' });
  assert.deepEqual(r.nodes, ['continuous', 'discrete']); assert.ok(r.frequencies.at(-1) < 500);
  const lo = at(r, 'discrete', r.frequencies[0]), loC = at(r, 'continuous', r.frequencies[0]);
  near(lo.mag, loC.mag, 1e-3, 'concordam em baixa frequência');
  const hi = at(r, 'discrete', 450), hiC = at(r, 'continuous', 450);
  assert.ok(hi.mag < hiC.mag - 3, `Tustin cai mais perto de Nyquist: ${hi.mag} vs ${hiC.mag}`);
  assert.equal(acBodeSpec(r, { id: 1 }).spec.axes[0].traces.length, 2);
});

test('discreto: só a curva discreta, com prewarp (−3 dB em fc mesmo com fs = 8·fc)', () => {
  const r = filterBode({ kind: 'lpf', domain: 'discrete', order: '1', fc: '100', Ts: '0.00125' });
  assert.deepEqual(r.nodes, ['discrete']); assert.equal(r.method, 'prewarp');
  const p = at(r, 'discrete', 100);
  near(p.mag, -10 * Math.log10(2), 0.05, 'prewarp');
});

test('todos os tipos geram dados finitos; BPF/BSF só leem os campos do tipo escolhido', () => {
  const cases = [{ kind: 'hpf', order: '2', fc: '50', zeta: '0.5' }, { kind: 'bpf', pole: 'real', f1: '20', f2: '500' }, { kind: 'bpf', pole: 'complex', f0: '60', zetaB: '0.1' },
    { kind: 'bsf', pole: 'notch', f0: '60', zetaP: '0.5', zetaZ: '0' }, { kind: 'bsf', pole: 'real', f1: '20', f2: '500', f0: 'texto inválido de outro tipo' }];
  for (const c of cases) {
    const r = filterBode({ domain: 'continuous', ...c });
    assert.equal(r.error, undefined, JSON.stringify(c));
    assert.ok(r.magnitudeDb.continuous.every(Number.isFinite) && r.phaseDeg.continuous.every(Number.isFinite), JSON.stringify(c));
  }
});

test('erros: campo não constante, f1 ≥ f2, Ts ausente ou acima de Nyquist', () => {
  assert.match(filterBode({ kind: 'lpf', order: '1', fc: 'fc_modelo' }).error, /fc/);
  assert.match(filterBode({ kind: 'bpf', pole: 'real', f1: '100', f2: '10' }).error, /f1 < f2/);
  assert.match(filterBode({ kind: 'lpf', order: '1', fc: '1', domain: 'discrete', Ts: '' }).error, /Ts/);
  assert.match(filterBode({ kind: 'lpf', order: '1', fc: '600', domain: 'discrete', Ts: '0.001' }).error, /Nyquist/);
  assert.equal(filterFromFields({ kind: 'lpf', order: '2', fc: '5', zeta: '0.7' }).spec.zeta, 0.7);
});

test('coeficientes: só nos domínios amostrados; LPF de 1ª ordem por prewarp bate com a fórmula', () => {
  assert.equal(filterCoefficientText({ kind: 'lpf', order: '1', fc: '100', domain: 'continuous' }), null);
  const text = filterCoefficientText({ kind: 'lpf', order: '1', fc: '100', domain: 'discrete', Ts: '1e-3' });
  const k = Math.tan(Math.PI * 100 * 1e-3), b0 = k / (1 + k), a1 = (k - 1) / (1 + k);
  const m = /b = \[(\S+) (\S+)\]\na = \[1 (\S+)\]/.exec(text);
  assert.ok(m, text); near(Number(m[1]), b0, 1e-7, 'b0'); near(Number(m[2]), b0, 1e-7, 'b1'); near(Number(m[3]), a1, 1e-7, 'a1');
  assert.equal(filterCoefficientText({ kind: 'lpf', order: '1', fc: 'x', domain: 'discrete', Ts: '1e-3' }), null);
});

test('coeficientes copiados: precisão total; filtro estreito de 2ª ordem reconstrói H(z) e mantém 1 + a1 + a2 > 0', () => {
  // fc/fs = 1e-4: 1 + a1 + a2 ≈ 4e-8 (cancelamento forte); 8 dígitos já deslocariam os polos
  const raw = { kind: 'lpf', order: '2', fc: '0.1', zeta: '0.7', domain: 'discretized', dmethod: 'zoh', Ts: '1e-3' };
  const text = filterCoefficientText(raw), f = filterFromFields(raw);
  const m = /b = \[(.+)\]\na = \[(.+)\]/.exec(text), b = m[1].split(' ').map(Number), a = m[2].split(' ').map(Number);
  const ref = filterCoefficients(f.spec, f.Ts, f.method);
  assert.deepEqual(b, ref.b); assert.deepEqual(a, ref.a);   // idêntico, bit a bit, ao que o motor usa
  assert.ok(1 + a[1] + a[2] > 0, '1 + a1 + a2 positivo');
  const freq = [0.05, 0.1, 0.5, 5], R = filterResponse(f.spec, freq, { Ts: f.Ts, method: f.method });
  freq.forEach((fr, i) => {   // H(z) reconstruído dos coeficientes copiados
    const w = 2 * Math.PI * fr * f.Ts, ev = (c) => c.reduce(([re, im], v, k) => [re + v * Math.cos(-w * k), im + v * Math.sin(-w * k)], [0, 0]);
    const N = ev(b), D = ev(a), mag = 20 * Math.log10(Math.hypot(...N) / Math.hypot(...D));
    near(mag, R.magDb[i], 1e-6, `|H| em ${fr} Hz`);
  });
});
