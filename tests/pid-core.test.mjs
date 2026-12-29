import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tfToGains, gainsToTf, tustinCoefficients, continuousCoefficients, zTfCoefficients,
  equivalentGainsTustin, defaultBackCalcGain, defaultPrewarpFrequency, pidZeros, PidError
} from '../assets/js/core/pid.js';

// ---------- referências independentes (complexos e polinômios escritos aqui, sem código do módulo) ----------
const close = (a, b, tol = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)), `${a} != ${b} (tol ${tol})`);
const C = (re, im = 0) => ({re, im});
const cadd = (a, b) => C(a.re + b.re, a.im + b.im);
const csub = (a, b) => C(a.re - b.re, a.im - b.im);
const cmul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const cscale = (k, a) => C(k * a.re, k * a.im);
const cexpj = (w) => C(Math.cos(w), Math.sin(w));
const cpoly = (coeffs, x) => coeffs.reduce((acc, c) => cadd(cmul(acc, x), C(c)), C(0));
const cclose = (a, b, tol = 1e-9) => {
  const m = Math.max(1, Math.hypot(a.re, a.im), Math.hypot(b.re, b.im));
  assert.ok(Math.hypot(a.re - b.re, a.im - b.im) <= tol * m, `${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
// C(s) = Kp + Ki/s + Kd·s/(Tf·s + 1)
const Cs = ({Kp, Ki, Kd = 0, Tf = 0}, s) => {
  let r = cadd(C(Kp), cdiv(C(Ki), s));
  if (Kd !== 0) r = cadd(r, cdiv(cscale(Kd, s), cadd(cscale(Tf, s), C(1))));
  return r;
};
// Realização discreta/contínua: C(z) = kp + dd + i0 + i1/(z−1) + r2/(z−p)
const Cz = (co, z) => {
  let r = C(co.kp + co.dd + co.i0);
  r = cadd(r, cdiv(C(co.i1), csub(z, C(1))));
  r = cadd(r, cdiv(C(co.r2), csub(z, C(co.p))));
  return r;
};

// ---------- 1. tfToGains / gainsToTf ----------
test('gainsToTf reproduz C(s) = Kp + Ki/s + Kd·s/(Tf·s+1) (PID)', () => {
  const g = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const {num, den} = gainsToTf(g);
  for (const s of [C(0, 0.5), C(0, 30), C(-2, 7)]) {
    cclose(cdiv(cpoly(num, s), cpoly(den, s)), Cs(g, s));
  }
  // forma por multiplicação explícita: s(Tf·s+1)·C(s) = (Kp·Tf + Kd)s² + (Kp + Ki·Tf)s + Ki
  close(num[0], g.Kp * g.Tf + g.Kd);
  close(num[1], g.Kp + g.Ki * g.Tf);
  close(num[2], g.Ki);
  assert.deepEqual(den.map(Number), [g.Tf, 1, 0]);
});

test('ida e volta: tfToGains(gainsToTf(g)) devolve os ganhos (PI e PID)', () => {
  const pid = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const r1 = tfToGains(...Object.values(gainsToTf(pid)), 'pid');
  close(r1.Kp, pid.Kp); close(r1.Ki, pid.Ki); close(r1.Kd, pid.Kd); close(r1.Tf, pid.Tf);

  const pi = {Kp: 0.7, Ki: 4};
  const p = gainsToTf(pi, 'pi');
  const r2 = tfToGains(p.num, p.den, 'pi');
  close(r2.Kp, pi.Kp); close(r2.Ki, pi.Ki); assert.equal(r2.Kd, 0); assert.equal(r2.Tf, 0);
});

test('tfToGains lê num/den de um PID escrito à mão', () => {
  // C(s) = (2s² + 5s + 3) / (0.5s² + s): Tf = 0.5, Ki = 3, Kp = 5 − 3·0.5 = 3.5, Kd = 2 − 3.5·0.5 = 0.25
  const r = tfToGains([2, 5, 3], [0.5, 1, 0], 'pid');
  close(r.Tf, 0.5); close(r.Ki, 3); close(r.Kp, 3.5); close(r.Kd, 0.25);
  // o mesmo C(s) avaliado diretamente
  const g = r;
  for (const s of [C(0, 2), C(0, 40)]) cclose(cdiv(cpoly([2, 5, 3], s), cpoly([0.5, 1, 0], s)), Cs(g, s));
});

test('tfToGains: erros (PidError)', () => {
  assert.throws(() => tfToGains([1], [1, 1], 'pid'), PidError);              // [1 1]: sem raiz em s = 0
  assert.throws(() => tfToGains([1], [1, 0, 0, 0], 'pid'), PidError);       // ordem 3
  assert.throws(() => tfToGains([1, 0, 0, 0], [1, 0], 'pi'), PidError);     // num de grau maior que den
  assert.throws(() => tfToGains([1, 1, 1], [-1, 1, 0], 'pid'), PidError);   // Tf < 0
  assert.throws(() => tfToGains([1, 2], [1, 1, 0], 'pi'), PidError);        // den de ordem 2 com kind 'pi'
  assert.throws(() => tfToGains([1, 2], [1, 0], 'pid'), PidError);          // den de ordem 1 com kind 'pid'
});

// ---------- 2. tustinCoefficients ----------
test('tustinCoefficients (Tustin): C(z) coincide com C(s) em s = k(z−1)/(z+1), k = 2/Ts', () => {
  const g = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const Ts = 0.01;
  const co = tustinCoefficients(g, Ts);
  const k = 2 / Ts;
  for (const w of [0.1, 1, 10, 50]) {
    const z = cexpj(w * Ts);
    const s = cscale(k, cdiv(csub(z, C(1)), cadd(z, C(1))));
    cclose(Cz(co, z), Cs(g, s), 1e-9);
  }
});

test('tustinCoefficients (prewarp): em z = exp(j·wc·Ts) coincide com C(j·wc)', () => {
  const g = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const Ts = 0.01;
  for (const wc of [5, 20, 80]) {
    const co = tustinCoefficients(g, Ts, 'prewarp', wc);
    cclose(Cz(co, cexpj(wc * Ts)), Cs(g, C(0, wc)), 1e-9);
  }
});

test('tustinCoefficients: erros (PidError)', () => {
  assert.throws(() => tustinCoefficients({Kp: 1, Ki: 1, Kd: 0.1, Tf: 0}, 0.01), PidError);          // Tf = 0 com Kd ≠ 0
  assert.throws(() => tustinCoefficients({Kp: 1, Ki: 1, Kd: 0.1, Tf: 0.01}, 0.01, 'prewarp', 3.5 / 0.01), PidError); // wc·Ts > π
  assert.throws(() => tustinCoefficients({Kp: 1, Ki: 1}, 0.01, 'prewarp', 4 / 0.01), PidError);       // wc·Ts > π sem Kd
  assert.throws(() => tustinCoefficients({Kp: 1, Ki: 1}, 0.01, 'bilinear'), PidError);               // método inválido
});

// ---------- 3. continuousCoefficients ----------
test('continuousCoefficients: degrau simulado (dt = 1e-6) bate com y(t) = Kp + Ki·t + (Kd/Tf)·e^(−t/Tf)', () => {
  const g = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const dt = 1e-6;
  const co = continuousCoefficients(g, dt);
  const N = Math.round(1 / dt);
  const probes = [0, 0.002, 0.01, 0.05, 0.2, 1];
  const probeAt = new Map(probes.map((t) => [Math.round(t / dt), t]));
  const got = new Map();
  const e = 1, ed = 1;
  let s = 0, v = 0;
  for (let n = 0; n <= N; n++) {
    const u = co.kp * e + co.dd * ed + (s + co.i0 * e) + v;
    if (probeAt.has(n)) got.set(probeAt.get(n), u);
    s = s + co.i1 * e;
    v = co.p * v + co.r2 * ed;
  }
  for (const t of probes) {
    const ref = g.Kp + g.Ki * t + (g.Kd / g.Tf) * Math.exp(-t / g.Tf);
    assert.ok(Math.abs(got.get(t) - ref) <= 1e-3 * Math.abs(ref), `t=${t}: ${got.get(t)} != ${ref}`);
  }
});

test('continuousCoefficients: PI (sem derivativo) e erro com Tf = 0', () => {
  const co = continuousCoefficients({Kp: 1, Ki: 2}, 1e-3);
  close(co.kp, 1); close(co.i1, 2e-3); assert.equal(co.dd, 0); assert.equal(co.r2, 0); assert.equal(co.p, 0);
  assert.throws(() => continuousCoefficients({Kp: 1, Ki: 1, Kd: 0.1, Tf: 0}, 1e-3), PidError);
});

// ---------- 4. zTfCoefficients / equivalentGainsTustin ----------
test('zTfCoefficients (PI): kp + i1/(z−1) reproduz num(z)/den(z)', () => {
  const Ts = 0.01;
  for (const [num, den] of [[[2.5, -1.3], [1, -1]], [[5, -3], [2, -2]]]) {
    const co = zTfCoefficients(num, den, 'pi', Ts);
    for (const w of [0.5, 3, 40]) {
      const z = cexpj(w * Ts);
      cclose(Cz(co, z), cdiv(cpoly(num, z), cpoly(den, z)), 1e-9);
    }
  }
});

test('zTfCoefficients (PID): kp + i1/(z−1) + r2/(z−p) reproduz num(z)/den(z), p = 0.8', () => {
  const Ts = 0.01, p = 0.8;
  const num = [3, -2, 0.5];
  const den = [1, -(1 + p), p];                 // (z−1)(z−p) expandido aqui à mão
  const co = zTfCoefficients(num, den, 'pid', Ts);
  close(co.p, p);
  for (const w of [0.5, 3, 40, 150]) {
    const z = cexpj(w * Ts);
    const denRef = cmul(csub(z, C(1)), csub(z, C(p)));   // (z−1)(z−p) direto
    cclose(Cz(co, z), cdiv(cpoly(num, z), denRef), 1e-9);
    cclose(Cz(co, z), cdiv(cpoly(num, z), cpoly(den, z)), 1e-9);
  }
});

test('zTfCoefficients: erros (PidError)', () => {
  const Ts = 0.01;
  assert.throws(() => zTfCoefficients([1, 0], [1, -0.5], 'pi', Ts), PidError);                   // sem raiz em z = 1
  assert.throws(() => zTfCoefficients([1, 0, 0], [1, -2.2, 1.2], 'pid', Ts), PidError);          // p = 1.2 (fora de [0,1))
  assert.throws(() => zTfCoefficients([1, 0, 0], [1, -0.5, -0.5], 'pid', Ts), PidError);         // p = −0.5
  assert.throws(() => zTfCoefficients([1, 0, 0], [1, -2, 1], 'pid', Ts), PidError);              // p = 1 (polo duplo em z = 1)
  assert.throws(() => zTfCoefficients([1, 0], [0, 0], 'pi', Ts), PidError);                      // den nulo
  assert.throws(() => zTfCoefficients([1], [1, -3, 3, -1], 'pid', Ts), PidError);                // ordem 3
  assert.throws(() => zTfCoefficients([1, 0], [1, -1], 'pid', Ts), PidError);                    // ordem 1 com kind 'pid'
});

test('equivalentGainsTustin: na convenção de zTfCoefficients (kp = constante total) devolve os ganhos de tustinCoefficients', () => {
  const g = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const Ts = 0.01;
  const co = tustinCoefficients(g, Ts);
  // constante total de C(z) = kp + dd + i0; o restante é igual
  const total = {kp: co.kp + co.dd + co.i0, dd: 0, i0: 0, i1: co.i1, r2: co.r2, p: co.p};
  const r = equivalentGainsTustin(total, Ts, co.k);
  close(r.Kp, g.Kp); close(r.Ki, g.Ki); close(r.Kd, g.Kd); close(r.Tf, g.Tf);
});

test('equivalentGainsTustin: coeficientes de tustinCoefficients diretamente (kp = Kp, sem a constante total)', () => {
  // Pedido original: devolver os ganhos originais a partir de tustinCoefficients.
  // A função espera a constante total de C(z) em kp (convenção de zTfCoefficients); aqui kp = Kp.
  const g = {Kp: 2, Ki: 3, Kd: 0.1, Tf: 0.01};
  const Ts = 0.01;
  const co = tustinCoefficients(g, Ts);
  const r = equivalentGainsTustin(co, Ts, co.k);
  close(r.Ki, g.Ki); close(r.Kd, g.Kd); close(r.Tf, g.Tf); close(r.Kp, g.Kp);
});

test('equivalentGainsTustin: PI (sem derivativo) e a partir de zTfCoefficients', () => {
  const Ts = 0.01;
  const g = {Kp: 1.5, Ki: 4};
  const co = tustinCoefficients(g, Ts);
  const r = equivalentGainsTustin({kp: co.kp + co.i0, dd: 0, i0: 0, i1: co.i1, r2: 0, p: 0}, Ts, co.k);
  close(r.Kp, g.Kp); close(r.Ki, g.Ki); assert.equal(r.Kd, 0); assert.equal(r.Tf, 0);
});

// ---------- 5. ganhos padrão, pré-warp e zeros ----------
test('defaultBackCalcGain: PI = Ki/Kp; PID = √(Ki/Kd)', () => {
  close(defaultBackCalcGain({Kp: 2, Ki: 3}, 'pi'), 1.5);
  close(defaultBackCalcGain({Kp: 1, Ki: 100, Kd: 0.01}, 'pid'), 100);
  close(defaultBackCalcGain({Kp: 1, Ki: 100, Kd: 0.01}), 100);            // padrão: 'pid'
  close(defaultBackCalcGain({Kp: 4, Ki: 2, Kd: 0.5}, 'pid'), Math.sqrt(4)); // √(2/0.5)
});

test('defaultPrewarpFrequency: zeros complexos sem filtro -> √(Ki/Kd); zeros reais -> null', () => {
  close(defaultPrewarpFrequency({Kp: 1, Ki: 100, Kd: 0.01, Tf: 0}), 100);
  // zeros reais: (Kp·Tf + Kd)s² + (Kp + Ki·Tf)s + Ki = 1.01s² + 10.1s + 1 -> discriminante > 0
  assert.equal(defaultPrewarpFrequency({Kp: 10, Ki: 1, Kd: 0.01, Tf: 0.1}), null);
  assert.equal(defaultPrewarpFrequency({Kp: 2, Ki: 4}), null);            // PI
});

test('pidZeros: zeros complexos conjugados do numerador (Kp=1, Ki=100, Kd=0.01)', () => {
  const z = pidZeros({Kp: 1, Ki: 100, Kd: 0.01, Tf: 0});
  assert.equal(z.length, 2);
  const im = Math.sqrt(4 * 0.01 * 100 - 1) / (2 * 0.01);                // √3 / 0.02
  const sorted = [...z].sort((a, b) => b.im - a.im);
  close(sorted[0].re, -50); close(sorted[0].im, im);
  close(sorted[1].re, -50); close(sorted[1].im, -im);
  // os zeros anulam o numerador Kd·s² + Kp·s + Ki
  for (const r of z) cclose(cpoly([0.01, 1, 100], C(r.re, r.im)), C(0), 1e-9);
});

test('pidZeros: zeros reais (Kp=10, Ki=1, Kd=0.01, Tf=0.1) anulam (Kp·Tf+Kd)s² + (Kp+Ki·Tf)s + Ki', () => {
  const z = pidZeros({Kp: 10, Ki: 1, Kd: 0.01, Tf: 0.1});
  assert.equal(z.length, 2);
  for (const r of z) {
    assert.equal(r.im, 0);
    cclose(cpoly([1.01, 10.1, 1], C(r.re)), C(0), 1e-9);
  }
});

test('pidZeros: PI tem zero real em −Ki/Kp', () => {
  const z = pidZeros({Kp: 2, Ki: 4});
  assert.equal(z.length, 1);
  close(z[0].re, -2); assert.equal(z[0].im, 0);
});
