/**
 * Scalar kernels of classic test waveforms, following the MATLAB Signal Processing Toolbox definitions:
 * sinc, rectpuls, tripuls, square, sawtooth and chirp. Pure ESM without DOM; callers apply the kernels
 * element by element. NaN in t gives NaN (except where noted). Invalid parameters throw RangeError.
 * See docs/SCRIPT-RUNTIME.md (Sinais e espectro) for the conventions.
 */

const TWO_PI = 2 * Math.PI;

/** Normalized sinc: sin(πx)/(πx), with sinc(0) = 1. */
export function sinc(x) {
  if (x === 0) return 1;
  const y = Math.PI * x;
  return Math.sin(y) / y;
}

function checkPositive(w, name) {
  if (!(typeof w === 'number' && Number.isFinite(w) && w > 0)) throw new RangeError(`${name} deve ser finito e positivo.`);
}

/** Rectangular pulse of width w centred at 0: 1 for −w/2 ≤ t < w/2, else 0. */
export function rectpuls(t, w = 1) {
  checkPositive(w, 'w');
  if (t !== t) return NaN;
  return t >= -w / 2 && t < w / 2 ? 1 : 0;
}

/**
 * Triangular pulse of width w and skew s ∈ [−1, 1], with peak 1 at t = s·w/2 and zero outside (−w/2, w/2)
 * (same piecewise rule as MATLAB tripuls).
 */
export function tripuls(t, w = 1, s = 0) {
  checkPositive(w, 'w');
  if (!(s >= -1 && s <= 1)) throw new RangeError('s deve estar em [-1, 1].');
  if (t !== t) return NaN;
  const peak = (s * w) / 2;
  if (t === peak) return 1;
  if (t > -w / 2 && t < peak) return (t + w / 2) / (peak + w / 2);
  if (t > peak && t < w / 2) return (t - w / 2) / (peak - w / 2);
  return 0;
}

/** Square wave of period 2π: +1 while mod(t, 2π) < 2π·duty/100, −1 otherwise (duty in percent, 0 to 100). */
export function square(t, duty = 50) {
  if (!(duty >= 0 && duty <= 100)) throw new RangeError('duty deve estar entre 0 e 100.');
  if (!Number.isFinite(t)) return NaN;
  const phase = ((t % TWO_PI) + TWO_PI) % TWO_PI;
  return phase < (TWO_PI * duty) / 100 ? 1 : -1;
}

/**
 * Sawtooth/triangle wave of period 2π: rises linearly from −1 to 1 over the fraction `width` ∈ [0, 1] of the
 * period and falls back to −1 over the rest (width = 1: sawtooth; 0.5: symmetric triangle).
 */
export function sawtooth(t, width = 1) {
  if (!(width >= 0 && width <= 1)) throw new RangeError('width deve estar entre 0 e 1.');
  if (!Number.isFinite(t)) return NaN;
  const u = (((t % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI;
  if (u < width) return -1 + (2 * u) / width;
  if (width === 1) return 1;
  return 1 - (2 * (u - width)) / (1 - width);
}

export const CHIRP_METHODS = Object.freeze(['linear', 'quadratic', 'logarithmic']);

/**
 * Swept-frequency cosine cos(2π·Φ(t) + φ), with instantaneous frequency f(t) = dΦ/dt reaching f1 at t1:
 *  - linear:      f(t) = f0 + β·t,   β = (f1 − f0)/t1,    Φ = f0·t + β·t²/2;
 *  - quadratic:   f(t) = f0 + β·t²,  β = (f1 − f0)/t1²,   Φ = f0·t + β·t³/3;
 *  - logarithmic: f(t) = f0·β^t,     β = (f1/f0)^(1/t1),  Φ = f0·(β^t − 1)/ln β (f0, f1 > 0; f0 = f1 gives f0·t).
 * phiDeg is the initial phase in degrees (MATLAB convention).
 */
export function chirpParams(f0 = 0, t1 = 1, f1 = 100, method = 'linear', phiDeg = 0) {
  for (const [v, n] of [[f0, 'f0'], [t1, 't1'], [f1, 'f1'], [phiDeg, 'phi']]) {
    if (!(typeof v === 'number' && Number.isFinite(v))) throw new RangeError(`${n} deve ser finito.`);
  }
  if (!(t1 > 0)) throw new RangeError('t1 deve ser positivo.');
  if (!CHIRP_METHODS.includes(method)) throw new RangeError(`método deve ser ${CHIRP_METHODS.join(', ')}.`);
  if (method === 'logarithmic' && !(f0 > 0 && f1 > 0)) throw new RangeError('o método logarithmic exige f0 > 0 e f1 > 0.');
  return {f0, t1, f1, method, phi: (phiDeg * Math.PI) / 180};
}

export function chirp(t, params) {
  if (t !== t) return NaN;
  const {f0, t1, f1, method, phi} = params;
  let cycles;
  if (method === 'linear') cycles = f0 * t + ((f1 - f0) / t1) * t * t / 2;
  else if (method === 'quadratic') cycles = f0 * t + ((f1 - f0) / (t1 * t1)) * t * t * t / 3;
  else if (f0 === f1) cycles = f0 * t;
  else {
    const lnBeta = Math.log(f1 / f0) / t1;
    cycles = (f0 * Math.expm1(lnBeta * t)) / lnBeta;
  }
  return Math.cos(TWO_PI * cycles + phi);
}

/** Instantaneous frequency of the chirp at t (for documentation and tests). */
export function chirpFrequency(t, params) {
  const {f0, t1, f1, method} = params;
  if (method === 'linear') return f0 + ((f1 - f0) / t1) * t;
  if (method === 'quadratic') return f0 + ((f1 - f0) / (t1 * t1)) * t * t;
  return f0 * (f1 / f0) ** (t / t1);
}
