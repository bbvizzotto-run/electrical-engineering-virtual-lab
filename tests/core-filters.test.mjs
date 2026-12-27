// Filtros lineares (core/filters.js): ganhos analíticos, realização em espaço de estados, discretização e erros de entrada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ss2tf } from '../assets/js/core/control.js';
import { filterTF, filterSS, filterCoefficients, filterSSDiscrete, filterResponse, filterBodeGrid, normalizeFilter } from '../assets/js/core/filters.js';

const mag = (spec, f, o) => filterResponse(spec, [f], o).magDb[0];
const phase = (spec, f, o) => filterResponse(spec, [f], o).phaseDeg[0];
const close = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);
const DB3 = -10 * Math.log10(2);

// H(jω) = C (jωI − A)^-1 B + D por Gauss complexo (só para o teste)
const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cd = (a, b) => { const m = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / m, (a[1] * b[0] - a[0] * b[1]) / m]; };
function hss({ A, B, C, D }, w) {
  const n = A.length, M = A.map((r, i) => [...r.map((v, j) => [i === j ? -v : -v, i === j ? w : 0]), [B[i][0], 0]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.hypot(...M[r][c]) > Math.hypot(...M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = cd(M[r][c], M[c][c]); for (let j = c; j <= n; j++) { const t = cm(f, M[c][j]); M[r][j] = [M[r][j][0] - t[0], M[r][j][1] - t[1]]; } }
  }
  let y = [D[0][0], 0];
  for (let i = 0; i < n; i++) { const t = cm([C[0][i], 0], cd(M[i][n], M[i][i])); y = [y[0] + t[0], y[1] + t[1]]; }
  return y;
}
const SPECS = [
  { kind: 'lpf', order: 1, fc: 100 }, { kind: 'lpf', order: 2, fc: 100, zeta: 0.4 },
  { kind: 'hpf', order: 1, fc: 100 }, { kind: 'hpf', order: 2, fc: 100, zeta: 0.707 },
  { kind: 'bpf', poles: 'real', f1: 20, f2: 500 }, { kind: 'bpf', poles: 'complex', f0: 100, zeta: 0.1 },
  { kind: 'bsf', poles: 'real', f1: 20, f2: 500 }, { kind: 'bsf', poles: 'complex', f0: 60, zeta: 0.2 }, { kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.5, zetaZ: 0.1 },
];

test('ganhos nos pontos notáveis: DC, fc (−3 dB) e alta frequência', () => {
  close(mag({ kind: 'lpf', order: 1, fc: 100 }, 1e-3), 0, 1e-6, 'LPF1 DC');
  close(mag({ kind: 'lpf', order: 1, fc: 100 }, 100), DB3, 1e-9, 'LPF1 fc');
  close(mag({ kind: 'lpf', order: 2, fc: 100, zeta: Math.SQRT1_2 }, 100), DB3, 1e-9, 'LPF2 Butterworth fc');
  close(phase({ kind: 'lpf', order: 2, fc: 100, zeta: 0.3 }, 100), -90, 1e-9, 'LPF2 fase em fc');
  close(mag({ kind: 'lpf', order: 2, fc: 100, zeta: 0.1 }, 100), 20 * Math.log10(1 / 0.2), 1e-9, 'LPF2 pico 1/(2ζ)');
  close(mag({ kind: 'hpf', order: 1, fc: 100 }, 100), DB3, 1e-9, 'HPF1 fc');
  close(mag({ kind: 'hpf', order: 1, fc: 100 }, 1e6), 0, 1e-6, 'HPF1 alta frequência');
  close(mag({ kind: 'hpf', order: 2, fc: 100, zeta: Math.SQRT1_2 }, 100), DB3, 1e-9, 'HPF2 Butterworth fc');
  close(mag({ kind: 'hpf', order: 2, fc: 100, zeta: 0.5 }, 1), 40 * Math.log10(0.01), 1e-3, 'HPF2 40 dB/década');
});

test('passa-faixa: ganho 1 no pico (f0 ou √(f1·f2)) e quedas dos lados', () => {
  close(mag({ kind: 'bpf', poles: 'complex', f0: 100, zeta: 0.1 }, 100), 0, 1e-9, 'BPF complexo em f0');
  close(phase({ kind: 'bpf', poles: 'complex', f0: 100, zeta: 0.1 }, 100), 0, 1e-9, 'BPF complexo, fase 0 em f0');
  const r = { kind: 'bpf', poles: 'real', f1: 20, f2: 500 }, f0 = Math.sqrt(20 * 500);
  close(mag(r, f0), 0, 1e-9, 'BPF real no centro geométrico');
  assert.ok(mag(r, f0 * 1.1) < 0 && mag(r, f0 / 1.1) < 0 && mag(r, 1) < -20 && mag(r, 1e5) < -20, 'pico em √(f1 f2)');
  // largura de banda do complexo: ζ = 1/(2Q) ⇒ −3 dB em f0(√(1+ζ²) ± ζ)
  const z = 0.1, c = { kind: 'bpf', poles: 'complex', f0: 100, zeta: z };
  close(mag(c, 100 * (Math.sqrt(1 + z * z) + z)), DB3, 1e-9, 'BPF −3 dB superior');
});

test('rejeita-faixa: ganho 1 em DC e alta frequência; notch com profundidade ζz/ζp', () => {
  for (const s of [{ kind: 'bsf', poles: 'real', f1: 20, f2: 500 }, { kind: 'bsf', poles: 'complex', f0: 60, zeta: 0.2 }, { kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.5, zetaZ: 0.1 }]) {
    close(mag(s, 1e-3), 0, 1e-5, 'BSF DC'); close(mag(s, 1e7), 0, 1e-5, 'BSF alta frequência');
  }
  close(mag({ kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.5, zetaZ: 0.1 }, 60), 20 * Math.log10(0.1 / 0.5), 1e-9, 'notch: profundidade em f0');
  assert.ok(mag({ kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.5, zetaZ: 0 }, 60) < -200, 'ζz = 0: zero exato em f0');
  assert.ok(mag({ kind: 'bsf', poles: 'real', f1: 20, f2: 500 }, Math.sqrt(20 * 500)) < -200, 'BSF real: zero em √(f1 f2)');
});

test('espaço de estados reproduz o polinômio em vários pontos, e o LPF tem y = x1', () => {
  for (const s of SPECS) {
    const { num, den } = filterTF(s), ss = filterSS(s);
    for (const w of [1, 40, 628, 5000, 1e5]) {
      const n = num.reduce((a, c) => { const t = cm(a, [0, w]); return [t[0] + c, t[1]]; }, [0, 0]), d = den.reduce((a, c) => { const t = cm(a, [0, w]); return [t[0] + c, t[1]]; }, [0, 0]);
      const h = cd(n, d), g = hss(ss, w);
      assert.ok(Math.hypot(h[0] - g[0], h[1] - g[1]) < 1e-9 * Math.max(1, Math.hypot(...h)), `${JSON.stringify(s)} w=${w}`);
    }
  }
  for (const s of [SPECS[0], SPECS[1]]) { const ss = filterSS(s); assert.equal(ss.stateIsOutput, true); assert.deepEqual(ss.C[0], ss.C[0].map((_, i) => (i ? 0 : 1))); assert.equal(ss.D[0][0], 0); }
});

test('discretização: prewarp mantém o ganho em fc; Tustin comprime; Ts → 0 converge ao contínuo', () => {
  const s = { kind: 'lpf', order: 1, fc: 1000 }, Ts = 1 / 8000;
  close(mag(s, 1000, { Ts, method: 'prewarp' }), DB3, 1e-9, 'prewarp: −3 dB em fc');
  assert.ok(Math.abs(mag(s, 1000, { Ts, method: 'tustin' }) - DB3) > 0.05, 'Tustin sem prewarp erra fc');
  for (const m of ['tustin', 'zoh', 'euler', 'prewarp']) {
    const e = Math.abs(mag(s, 100, { Ts: 1e-6, method: m }) - mag(s, 100));
    assert.ok(e < 1e-2, `${m}: ${e}`);
  }
  const n = { kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.3, zetaZ: 0 };
  assert.ok(mag(n, 60, { Ts: 1 / 2000, method: 'prewarp' }) < -150, 'notch discreto com zero exato em f0');
});

test('coeficientes b, a: LPF de 1ª ordem por Tustin e consistência com o espaço de estados discreto', () => {
  const Ts = 1e-3, s = { kind: 'lpf', order: 1, fc: 100 }, k = Math.tan(Math.PI * 100 * Ts), { b, a } = filterCoefficients(s, Ts, 'prewarp');
  close(b[0], k / (1 + k), 1e-12, 'b0'); close(b[1], k / (1 + k), 1e-12, 'b1'); close(a[1], (k - 1) / (1 + k), 1e-12, 'a1'); assert.equal(a[0], 1);
  for (const sp of SPECS) {
    const d = filterSSDiscrete(sp, 1e-5, 'tustin'), c = filterCoefficients(sp, 1e-5, 'tustin');
    // y(DC) pelo SS discreto: C (I − A)^-1 B + D, contra Σb/Σa
    const n = d.A.length; let h;
    if (n === 1) h = d.C[0][0] * d.B[0][0] / (1 - d.A[0][0]) + d.D[0][0];
    else { const det = (1 - d.A[0][0]) * (1 - d.A[1][1]) - d.A[0][1] * d.A[1][0]; const x0 = ((1 - d.A[1][1]) * d.B[0][0] + d.A[0][1] * d.B[1][0]) / det, x1 = (d.A[1][0] * d.B[0][0] + (1 - d.A[0][0]) * d.B[1][0]) / det; h = d.C[0][0] * x0 + d.C[0][1] * x1 + d.D[0][0]; }
    const dc = c.b.reduce((x, y) => x + y, 0) / c.a.reduce((x, y) => x + y, 0);
    close(h, dc, 1e-6 * Math.max(1, Math.abs(dc)), `DC ${JSON.stringify(sp)}`);
  }
});

test('entradas inválidas', () => {
  const bad = [{ kind: 'xyz' }, { kind: 'lpf', order: 3, fc: 1 }, { kind: 'lpf', order: 1, fc: 0 }, { kind: 'lpf', order: 1, fc: -5 }, { kind: 'lpf', order: 1, fc: NaN }, { kind: 'lpf', order: 2, fc: 1, zeta: -0.1 },
    { kind: 'bpf', poles: 'real', f1: 100, f2: 10 }, { kind: 'bpf', poles: 'real', f1: 10, f2: 10 }, { kind: 'bpf', poles: 'notch', f0: 1 }, { kind: 'bpf', poles: 'complex', f0: 1, zeta: 0 },
    { kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0 }, { kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.5, zetaZ: -1 }, { kind: 'bsf', poles: 'complex', f0: 0, zeta: 0.1 }];
  for (const s of bad) assert.throws(() => normalizeFilter(s), RangeError, JSON.stringify(s));
  assert.throws(() => filterCoefficients({ kind: 'lpf', order: 1, fc: 600 }, 1e-3), /Nyquist/);
  assert.throws(() => filterCoefficients({ kind: 'lpf', order: 1, fc: 100 }, 0), RangeError);
});

test('grade do Bode: logarítmica, crescente, abaixo de Nyquist no amostrado', () => {
  const g = filterBodeGrid({ kind: 'lpf', order: 1, fc: 100 }), h = filterBodeGrid({ kind: 'lpf', order: 1, fc: 100 }, { Ts: 1e-3 });
  assert.equal(g.length, 500); assert.ok(g[0] < 2 && g.at(-1) > 5000); assert.ok(g.every((v, i) => !i || v > g[i - 1]));
  assert.ok(h.at(-1) < 500);
});

test('polos reais: Nyquist vale para f2, não só para a média geométrica f0 = √(f1 f2)', () => {
  // Ts = 1 ms (Nyquist 500 Hz): f0 = √(100·900) = 300 Hz < Nyquist, mas f2 = 900 Hz > Nyquist
  for (const kind of ['bpf', 'bsf']) {
    assert.throws(() => filterCoefficients({ kind, poles: 'real', f1: 100, f2: 900 }, 1e-3), /f2.*Nyquist/, kind);
    assert.throws(() => filterSSDiscrete({ kind, poles: 'real', f1: 100, f2: 900 }, 1e-3), /Nyquist/, kind);
    assert.ok(filterCoefficients({ kind, poles: 'real', f1: 100, f2: 400 }, 1e-3).a.length === 3, kind + ' f2 < Nyquist');
  }
});

test('coeficientes b/a coincidem com o espaço de estados discreto, em cada método e tipo', () => {
  const specs = [{ kind: 'lpf', order: 1, fc: 50 }, { kind: 'lpf', order: 2, fc: 50, zeta: 0.5 }, { kind: 'hpf', order: 2, fc: 50, zeta: 0.7 },
    { kind: 'bpf', poles: 'complex', f0: 80, zeta: 0.2 }, { kind: 'bpf', poles: 'real', f1: 20, f2: 200 }, { kind: 'bsf', poles: 'real', f1: 20, f2: 200 }, { kind: 'bsf', poles: 'notch', f0: 60, zetaP: 0.4, zetaZ: 0.05 }];
  const Ts = 1e-3;
  for (const method of ['tustin', 'zoh', 'euler', 'prewarp']) for (const spec of specs) {
    const { b, a } = filterCoefficients(spec, Ts, method), d = filterSSDiscrete(spec, Ts, method), t = ss2tf(d.A, d.B, d.C, d.D);
    for (const f of [5, 50, 150, 400]) {
      const w = 2 * Math.PI * f * Ts, ev = (c) => c.reduce(([re, im], v, i) => { const k = c.length - 1 - i; return [re + v * Math.cos(-w * k), im + v * Math.sin(-w * k)]; }, [0, 0]);
      const h = (n, dn) => { const N = ev(n), D = ev(dn), q = D[0] * D[0] + D[1] * D[1]; return [(N[0] * D[0] + N[1] * D[1]) / q, (N[1] * D[0] - N[0] * D[1]) / q]; };
      const h1 = h(b, a), h2 = h(Array.from(t.num), Array.from(t.den));
      close(Math.hypot(h1[0] - h2[0], h1[1] - h2[1]), 0, 1e-6, `${method} ${spec.kind}/${spec.poles ?? spec.order} @ ${f} Hz`);
    }
  }
});
