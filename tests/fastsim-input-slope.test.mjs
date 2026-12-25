import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { c2dSlope, c2d } from '../assets/js/core/control.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-slope-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const W = 2 * Math.PI * 60;
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 'slope', netlist: { components }, simulation: { tStop: 0.12, decimation: 1, ...simulation } });
/** Amplitude and phase (rad, relative to sin) of the signal over the last 3 cycles, by least squares. */
function phasor(t, x, f = 60) {
  let a = 0, b = 0, n = 0;
  for (let k = 0; k < t.length; k++) { if (t[k] < 0.12 - 3 / f) continue; a += x[k] * Math.sin(2 * Math.PI * f * t[k]); b += x[k] * Math.cos(2 * Math.PI * f * t[k]); n++; }
  return { amp: 2 / n * Math.hypot(a, b), ph: Math.atan2(b, a) };
}

test('c2dSlope: Bs and Bq of a scalar system against numerical quadrature, including the stiff limit', () => {
  for (const [a, h] of [[10, 0.01], [1e5, 50e-6], [1e9, 1e-5], [0, 0.3]]) {
    // ∫₀ʰ a·e^{−a(h−s)}·f(s) ds by composite Simpson with a fine grid (the kernel is sharp when a·h is large: refine around s = h)
    const q = (f) => { const n = 200000; let acc = 0; for (let i = 0; i <= n; i++) { const s = h * (i / n), w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2; acc += w * a * Math.exp(-a * (h - s)) * f(s); } return acc * (h / n) / 3; };
    const bs = q((s) => s / h - 0.5), bq = q((s) => ((s - h / 2) / h) ** 2);
    const got = c2dSlope([[-a]], [[a]], h);
    assert.ok(Math.abs(got.Bs[0][0] - bs) < 1e-6 * (1 + Math.abs(bs)), `Bs ${a}: ${got.Bs[0][0]} vs ${bs}`);
    assert.ok(Math.abs(got.Bq[0][0] - bq) < 1e-6 * (1 + Math.abs(bq)), `Bq ${a}: ${got.Bq[0][0]} vs ${bq}`);
  }
  const stiff = c2dSlope([[-1e9]], [[1e9]], 1e-5);
  assert.ok(Math.abs(stiff.Bs[0][0] - 0.5) < 1e-4 && Math.abs(stiff.Bq[0][0] - 0.25) < 1e-4);   // the state follows the input to its end value
  assert.deepEqual(c2dSlope([[-1]], [[0]], 1), { Bs: [[0]], Bq: [[0]] });
  assert.ok(Math.abs(c2d([[-3]], [[3]], 0.2).Bd[0][0] - (1 - Math.exp(-0.6))) < 1e-12);   // c2d itself is untouched
});

// L ∥ R at the node of a sinusoidal current source: v = L·di/dt, |Z| = |jωL ∥ R|. A staircase source gives R·Δi/2 (955 V) or ~0 (icontrolled), depending on R and dt.
for (const switchingEvents of [false, true]) for (const [dt, R] of [[50e-6, 10], [50e-6, 100], [50e-6, 1e3], [50e-6, 1e4], [10e-6, 1e3]]) for (const type of ['isine', 'icontrolled']) {
  test(`${type} into L = 10 mH ∥ R = ${R} Ω, dt = ${dt * 1e6} µs, switchingEvents=${switchingEvents}: voltage of the analytic steady state`, async () => {
    const src = type === 'isine'
      ? [C('I', 'isine', { p: '0', n: 'a' }, { Ipk: 100, f: 60, phase: 0, offset: 0 })]
      : [C('S', 'sine', { y: 'u' }, { amp: 100, f: 60, phase: 0, offset: 0 }), C('I', 'icontrolled', { p: '0', n: 'a', u: 'u' }, { gain: 1 })];
    const r = await runModel(model([...src, C('L', 'inductor', { p: 'a', n: '0' }, { L: 10e-3 }), C('R', 'resistor', { p: 'a', n: '0' }, { R }), C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' })], { dt, switchingEvents }), {}, { loader });
    const y = 1 / R, b = 1 / (W * 10e-3);   // Y = G − jB
    const zmag = 1 / Math.hypot(y, b), zph = Math.atan2(b, y);   // v = I·Z∠φ, with I = 100 sin(ωt): φ = atan(R/(ωL)) lead
    const got = phasor(r.t, r.signals.VM);
    assert.ok(Math.abs(got.amp / (100 * zmag) - 1) < 0.005, `amplitude ${got.amp} vs ${100 * zmag}`);
    assert.ok(Math.abs(got.ph - zph) < 0.002, `phase ${got.ph} vs ${zph}`);
  });
}

test('dual: sinusoidal voltage through 1 mΩ into 100 µF, dt = 50 µs: i = C·dv/dt', async () => {
  const r = await runModel(model([
    C('V', 'vsine', { p: 'a', n: '0' }, { Vpk: 100, f: 60, phase: 0, offset: 0 }), C('AM', 'ammeter', { p: 'a', n: 'm', i: 'i' }), C('R', 'resistor', { p: 'm', n: 'b' }, { R: 1e-3 }),
    C('C', 'capacitor', { p: 'b', n: '0' }, { C: 100e-6, v0: 0 }),
  ], { dt: 50e-6 }), {}, { loader });
  const got = phasor(r.t, r.signals.AM);
  assert.ok(Math.abs(got.amp / (100 * W * 100e-6) - 1) < 0.01, `${got.amp} vs ${100 * W * 100e-6}`);
});

test('a source onset inside the step keeps the staircase (no ramp is invented across the jump)', async () => {
  const r = await runModel(model([
    C('S', 'step', { y: 'u' }, { before: 0, after: 5, t0: 7e-6 }), C('I', 'icontrolled', { p: '0', n: 'a', u: 'u' }, { gain: 1 }),
    C('L', 'inductor', { p: 'a', n: '0' }, { L: 1e-3 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }), C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' }),
  ], { dt: 10e-6, tStop: 40e-6, switchingEvents: false }), {}, { loader });
  assert.ok(r.signals.VM.every(Number.isFinite) && Math.max(...r.signals.VM.map(Math.abs)) <= 5 * 1.0001);   // v = R·(i − iL) never exceeds R·5 A
});

test('a staircase current (sampled signal) into a node with only R and L is flagged; a known time path or a capacitor at the node is not', async () => {
  const run = async (blocks, extra = []) => {
    const logs = [];
    await runModel(model([C('S', 'sine', { y: 'u0' }, { amp: 100, f: 60, phase: 0, offset: 0 }), ...blocks, C('I', 'icontrolled', { p: '0', n: 'a', u: 'u' }, { gain: 1 }),
      C('L', 'inductor', { p: 'a', n: '0' }, { L: 10e-3 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1e3 }), ...extra], { dt: 50e-6, tStop: 0.002 }), {}, { loader, onLog: (s) => logs.push(s) });
    return logs.filter((s) => s.startsWith('aviso: fonte de corrente'));
  };
  const sampled = await run([C('Z', 'zoh', { u: 'u0', y: 'u' }, { Ts: 50e-6 })]);
  assert.equal(sampled.length, 1); assert.match(sampled[0], /I \(nó a\)/); assert.match(sampled[0], /capacitor/);
  assert.deepEqual(await run([C('G', 'gain', { u: 'u0', y: 'u' }, { K: 1 })]), []);
  assert.deepEqual(await run([C('Z', 'zoh', { u: 'u0', y: 'u' }, { Ts: 50e-6 })], [C('CC', 'capacitor', { p: 'a', n: '0' }, { C: 1e-6, v0: 0 })]), []);
});

// Sub-steps (a diode that crosses inside the step splits it): the shape of the source must follow into every piece, also in the one-state scalar path of the precise localization.
// L ∥ R at the node of a 100 A source, clamped by a diode to 300 V; dt = 50 µs against the same circuit at 2 µs (converged: the 2 µs run is the reference on both sides of every crossing).
// Before the fix: 88 V of difference with `precise` (the scalar path dropped the slope); on the unmodified main, 577 V with `fast` and no convergence with `precise`.
for (const diodeLocalization of ['fast', 'precise']) for (const type of ['isine', 'icontrolled']) {
  test(`${type} into L ∥ R clamped by a diode, ${diodeLocalization} localization: dt = 50 µs follows dt = 2 µs on both sides of the crossings`, async () => {
    const run = (dt) => runModel(model([
      ...(type === 'isine' ? [C('I', 'isine', { p: '0', n: 'a' }, { Ipk: 100, f: 60, phase: 0, offset: 0 })] : [C('S', 'sine', { y: 'u' }, { amp: 100, f: 60, phase: 0, offset: 0 }), C('I', 'icontrolled', { p: '0', n: 'a', u: 'u' }, { gain: 1 })]),
      C('L', 'inductor', { p: 'a', n: '0' }, { L: 10e-3 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1e3 }), C('D', 'diode', { a: 'a', k: 'k' }, {}), C('VC', 'vdc', { p: 'k', n: '0' }, { V: 300 }),
      C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' })], { dt, tStop: 0.1, decimation: Math.round(50e-6 / dt), switchingEvents: true, diodeLocalization }), {}, { loader });
    const ref = await run(2e-6), r = await run(50e-6);
    let worst = 0, clipped = 0;
    for (let k = 0; k < r.t.length; k++) { if (r.t[k] < 0.05) continue; worst = Math.max(worst, Math.abs(r.signals.VM[k] - ref.signals.VM[k])); if (ref.signals.VM[k] > 299) clipped++; }
    assert.ok(clipped > 50, 'the diode conducts part of the cycle');
    assert.ok(worst < (diodeLocalization === 'precise' ? 0.05 : 1), `max |Δv| ${worst} V`);   // precise: the crossing instant is the converged one
  });
}

// The stepper used directly, without `sample` (the caller gives the value at the middle of the step and its shape in `du`, `dk`): the diode crossing is localized by `refineCrossing`,
// whose trial propagations must follow the same parabola as the accepted step. L ∥ R, 100 A sine, diode clamp at 300 V; dt = 50 µs against 2 µs, both sides of the crossings.
import { createNetwork } from '../assets/js/fastsim/network.js';
for (const precise of [true, false]) test(`stepper without sample, ${precise ? 'precise' : 'fast'} localization: clamp crossing of the shaped source follows the fine step`, () => {
  const run = (dt, every) => {
    const net = createNetwork({ elements: [{ id: 'I', kind: 'I', a: '0', b: 'a', input: 0 }, { id: 'L', kind: 'L', a: 'a', b: '0', value: 10e-3 }, { id: 'R', kind: 'R', a: 'a', b: '0', value: 1e3 },
      { id: 'D', kind: 'D', a: 'a', b: '0', ron: 0.01, roff: 1e12, vf: 300 }], probes: [{ id: 'v', type: 'v', a: 'a', b: '0' }] });
    const st = net.stepper(dt, { locateDiodes: true, preciseDiodes: precise }), x = net.x0(), u = [0], y = new Float64Array(net.ny), out = [], iv = net.outputIndex('v');
    st.setSlopeInputs([0]);
    const f = (t) => 100 * Math.sin(W * t);
    for (let k = 0; k * dt < 0.1 - 1e-12; k++) {
      const t0 = k * dt, a = f(t0), b = f(t0 + dt), m = f(t0 + dt / 2);
      u[0] = m; st.du[0] = b - a; st.dk[0] = 2 * (a + b) - 4 * m;
      st.step(x, u, [], y);
      // recorded value: the end of the step with the end input, as the engine does
      if ((k + 1) % every === 0 && t0 + dt >= 0.05) { u[0] = b; out.push(st.project(x, u, new Float64Array(net.ny))[iv]); }
    }
    return out;
  };
  const fine = run(2e-6, 25), coarse = run(50e-6, 1);
  assert.equal(fine.length, coarse.length);
  let worst = 0, clipped = 0;
  coarse.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - fine[i])); if (fine[i] > 299) clipped++; });
  assert.ok(clipped > 50, 'the diode conducts part of the cycle');
  assert.ok(worst < 1.5, `max |Δv| ${worst} V`);
});

// Mixed inputs: the sine current has a shape, the clamp level (a step through a controlled voltage source, an input without one) jumps inside a step and decides the diode guard.
// The trial guard of the localization must see the end value of every input, not only of the shaped one.
for (const diodeLocalization of ['fast', 'precise']) test(`current with a shape and a clamp that steps inside the step, ${diodeLocalization} localization: dt = 50 µs follows dt = 2 µs`, async () => {
  const run = (dt) => runModel(model([
    C('I', 'isine', { p: '0', n: 'a' }, { Ipk: 100, f: 60, phase: 0, offset: 0 }), C('L', 'inductor', { p: 'a', n: '0' }, { L: 10e-3 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1e3 }),
    C('D', 'diode', { a: 'a', k: 'k' }, {}), C('ST', 'step', { y: 'lv' }, { before: 300, after: 200, t0: 0.069135 }), C('VC', 'vcontrolled', { p: 'k', n: '0', u: 'lv' }, { gain: 1 }),
    C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' })], { dt, tStop: 0.1, decimation: Math.round(50e-6 / dt), switchingEvents: true, diodeLocalization }), {}, { loader });
  const ref = await run(2e-6), r = await run(50e-6);
  let worst = 0, afterStep = 0;
  for (let k = 0; k < r.t.length; k++) { if (r.t[k] < 0.06) continue; worst = Math.max(worst, Math.abs(r.signals.VM[k] - ref.signals.VM[k])); if (r.t[k] > 0.06914 && ref.signals.VM[k] > 199 && ref.signals.VM[k] < 201) afterStep++; }
  assert.ok(afterStep > 20, 'the clamp at 200 V conducts after the step');
  assert.ok(worst < 1.5, `max |Δv| ${worst} V`);
});

// Review points: balancing in c2dSlope (stiff MIMO with very different state scales), the integrator, and what smoothInput accepts or rejects.
test('c2dSlope: integrator A = 0, B = 1 gives Bs = 0 and Bq = h/12', () => {
  for (const h of [1e-5, 0.3, 7]) {
    const { Bs, Bq } = c2dSlope([[0]], [[1]], h);
    assert.ok(Math.abs(Bs[0][0]) < 1e-12 * h && Math.abs(Bq[0][0] - h / 12) < 1e-12 * h, `${h}: ${Bs[0][0]} ${Bq[0][0]}`);
  }
});

test('c2dSlope: stiff MIMO with states of very different scales equals the decoupled solution, back-transformed (balancing as in c2d)', () => {
  const a = [1e8, 1e5, 10], h = 50e-6, th = Math.PI / 6, cs = Math.cos(th), sn = Math.sin(th), S = [1e4, 1, 1e-3];
  // x' = −a⊙x + a⊙u (diagonal); y = S·R·x with a rotation between the two first states: A' = T A T⁻¹, B' = T B, T = S·R
  const R = [[cs, -sn, 0], [sn, cs, 0], [0, 0, 1]], T = R.map((r, i) => r.map((v) => v * S[i]));
  const Tinv = R.map((_, i) => R.map((__, j) => R[j][i] / S[j]));   // (S·R)⁻¹ = Rᵀ·S⁻¹
  const mul = (P, Q) => P.map((r) => Q[0].map((_, j) => r.reduce((s, v, k) => s + v * Q[k][j], 0)));
  const A0 = a.map((v, i) => a.map((_, j) => (i === j ? -v : 0))), B0 = a.map((v, i) => a.map((_, j) => (i === j ? v : 0)));
  const A = mul(mul(T, A0), Tinv), B = mul(T, B0), got = c2dSlope(A, B, h), ref = a.map((v) => c2dSlope([[-v]], [[v]], h));
  const want = (key) => mul(T, ref.map((r, i) => a.map((_, j) => (i === j ? r[key][0][0] : 0))));
  for (const key of ['Bs', 'Bq']) { const w = want(key); got[key].forEach((row, i) => row.forEach((g, j) => assert.ok(Math.abs(g - w[i][j]) <= 1e-6 * (1e-3 + Math.abs(w[i][j])) + 1e-9 * S[i], `${key}[${i}][${j}] ${g} vs ${w[i][j]}`))); }
});

test('smoothInput: accepts a 60 Hz sine at every phase, including the extremes, and rejects a jump inside the step', () => {
  const net = createNetwork({ elements: [{ id: 'I', kind: 'I', a: '0', b: 'a', input: 0 }, { id: 'R', kind: 'R', a: 'a', b: '0', value: 1 }], probes: [] }).stepper(50e-6), dt = 50e-6, f = (t) => 100 * Math.sin(W * t);
  for (let k = 0; k < 400; k++) {   // 400 phases over one period, including the peaks (k = 100, 300)
    const t = k / 400 / 60, u0 = f(t), u1 = f(t + dt), um = f(t + dt / 2);
    assert.ok(net.smoothInput(u0, u1 - u0, 2 * (u0 + u1) - 4 * um, um), `phase ${k}`);
  }
  for (const [u0, u1, um] of [[0, 5, 5], [0, 5, 0], [0, 5, 2.5 + 2], [1, -1, 1]]) assert.ok(!net.smoothInput(u0, u1 - u0, 2 * (u0 + u1) - 4 * um, um), `jump ${u0} ${u1} ${um}`);   // step: no ramp is invented
});

// Review (P2): the fast route of `step` (no states, no event localization, no recovery) checked diodes and returned outputs with the middle value of a shaped input.
// A 0 → 2 A ramp into R = 1 Ω ∥ diode (vf = 1.5 V): at the middle the node is at 1 V (diode off), at the end the diode must conduct and clamp near 1.5 V; without the diode the end value is 2 V.
test('step without states or event localization evaluates diodes and outputs at the end of the step for a shaped input', () => {
  const run = (withDiode) => {
    const net = createNetwork({ elements: [{ id: 'I', kind: 'I', a: '0', b: 'a', input: 0 }, { id: 'R', kind: 'R', a: 'a', b: '0', value: 1 }, ...(withDiode ? [{ id: 'D', kind: 'D', a: 'a', b: '0', ron: 0.01, roff: 1e12, vf: 1.5 }] : [])], probes: [{ id: 'v', type: 'v', a: 'a', b: '0' }] });
    const st = net.stepper(1e-3), x = net.x0(), u = [1], y = new Float64Array(net.ny);
    st.setSlopeInputs([0]); st.du[0] = 2; st.dk[0] = 0;
    st.step(x, u, [], y);
    assert.equal(u[0], 1, 'u is restored to the middle value');
    return y[net.outputIndex('v')];
  };
  assert.ok(Math.abs(run(false) - 2) < 1e-9, `without diode ${run(false)}`);
  const v = run(true);
  assert.ok(v > 1.49 && v < 1.6, `with diode ${v}`);
});

// Review: changing the selection of shaped inputs (same count, other index) of a reused precise stepper must not reuse the Bs/Bq of the old selection in the crossing trials.
test('setSlopeInputs with another input of the same count: a reused precise stepper equals a fresh one in diode crossings', () => {
  const mk = () => createNetwork({ elements: [{ id: 'I0', kind: 'I', a: '0', b: 'a', input: 0 }, { id: 'I1', kind: 'I', a: 'a', b: '0', input: 1 }, { id: 'L', kind: 'L', a: 'a', b: '0', value: 10e-3 }, { id: 'R', kind: 'R', a: 'a', b: '0', value: 1e3 },
    { id: 'D', kind: 'D', a: 'a', b: '0', ron: 0.01, roff: 1e12, vf: 300 }], probes: [{ id: 'v', type: 'v', a: 'a', b: '0' }] });
  const dt = 250e-6, f = (t) => 100 * Math.sin(W * t);
  const run = (net, st, sel, sgn) => {   // input `sel` carries ±f; the other is zero
    st.setSlopeInputs([sel]);
    const x = net.x0(), u = [0, 0], y = new Float64Array(net.ny), out = [], iv = net.outputIndex('v');
    for (let k = 0; k * dt < 0.04; k++) {
      const t0 = k * dt, a = sgn * f(t0), b = sgn * f(t0 + dt), m = sgn * f(t0 + dt / 2);
      u[sel] = m; u[1 - sel] = 0; st.du[sel] = b - a; st.dk[sel] = 2 * (a + b) - 4 * m; st.du[1 - sel] = 0; st.dk[1 - sel] = 0;
      st.step(x, u, [], y); u[sel] = b; out.push(st.project(x, u, new Float64Array(net.ny))[iv]);
    }
    return out;
  };
  const n1 = mk(), reused = n1.stepper(dt, { locateDiodes: true, preciseDiodes: true }); run(n1, reused, 0, 1);
  const got = run(n1, reused, 1, -1), n2 = mk(), want = run(n2, n2.stepper(dt, { locateDiodes: true, preciseDiodes: true }), 1, -1);
  assert.ok(want.some((v) => v > 299), 'the diode conducts'); 
  got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-9, `${i}: ${v} vs ${want[i]}`));
});
