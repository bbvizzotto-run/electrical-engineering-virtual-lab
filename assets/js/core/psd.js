/**
 * Analytic signal and power spectral density estimates (periodogram and Welch), following the MATLAB Signal
 * Processing Toolbox conventions for real signals: one-sided spectrum (non-DC/non-Nyquist bins doubled), PSD
 * normalized by fs·Σw² (or 2π·Σw² with frequencies in rad/sample), nfft defaulting to max(256, 2^nextpow2(L)).
 * Pure ESM without DOM; plain arrays in, plain arrays out. Invalid input throws TypeError/RangeError.
 * See docs/SCRIPT-RUNTIME.md (Sinais e espectro).
 */
import { fft, ifft, hamming } from './signal.js';

function realVector(x, name) {
  if (!Array.isArray(x) && !ArrayBuffer.isView(x)) throw new TypeError(`${name} deve ser um vetor.`);
  for (let i = 0; i < x.length; i++) if (typeof x[i] !== 'number' || !Number.isFinite(x[i])) throw new TypeError(`${name}(${i + 1}) deve ser real e finito.`);
  return Array.from(x);
}

/** Smallest p with 2^p ≥ |n| (nextpow2(0) = 0). */
export function nextPow2(n) {
  const a = Math.abs(n);
  if (a <= 1) return 0;
  return Math.ceil(Math.log2(a) - 1e-12);
}

/**
 * Analytic signal x + j·H{x} by the FFT method: X = fft(x, n), keep DC (and Nyquist for even n), double the
 * positive frequencies, zero the negative ones, ifft. n defaults to length(x) (zero-padding or truncation).
 * Returns an array of {re, im}.
 */
export function hilbert(x, n) {
  const data = realVector(x, 'x');
  const N = n ?? data.length;
  if (!Number.isInteger(N) || N < 1) throw new RangeError('n deve ser um inteiro positivo.');
  const padded = Array.from({length: N}, (_, i) => (i < data.length ? data[i] : 0));
  const X = fft(padded);
  const h = new Array(N).fill(0);
  h[0] = 1;
  if (N % 2 === 0) {
    h[N / 2] = 1;
    for (let k = 1; k < N / 2; k++) h[k] = 2;
  } else for (let k = 1; k < (N + 1) / 2; k++) h[k] = 2;
  return ifft(X.map((z, k) => ({re: z.re * h[k], im: z.im * h[k]})));
}

/** Fold a vector longer than nfft into nfft samples (sum of consecutive blocks, like MATLAB datawrap). */
export function dataWrap(x, nfft) {
  const out = new Array(nfft).fill(0);
  for (let i = 0; i < x.length; i++) out[i % nfft] += x[i];
  return out;
}

function oneSided(power, nfft) {
  const half = Math.floor(nfft / 2) + 1;
  const out = power.slice(0, half);
  const last = nfft % 2 === 0 ? half - 1 : half; // the Nyquist bin (even nfft) is not doubled
  for (let k = 1; k < last; k++) out[k] *= 2;
  return out;
}

function frequencies(count, nfft, fs) {
  const scale = fs == null ? (2 * Math.PI) / nfft : fs / nfft;
  return Array.from({length: count}, (_, k) => k * scale);
}

function checkNfft(nfft) {
  if (!Number.isInteger(nfft) || nfft < 1) throw new RangeError('nfft deve ser um inteiro positivo.');
}
function checkFs(fs) {
  if (fs != null && !(typeof fs === 'number' && Number.isFinite(fs) && fs > 0)) throw new RangeError('fs deve ser finito e positivo.');
}

/** |FFT|² of one windowed segment (wrapped if longer than nfft). */
function segmentPower(segment, w, nfft) {
  let y = segment.map((v, i) => v * w[i]);
  if (y.length > nfft) y = dataWrap(y, nfft);
  while (y.length < nfft) y.push(0);
  return fft(y).map(z => z.re * z.re + z.im * z.im);
}

/**
 * One-sided periodogram of a real vector. Options: window (array of length(x); default rectangular), nfft
 * (default max(256, 2^nextpow2(N))), fs (Hz; omitted → rad/sample). Returns {pxx, f, nfft}.
 * pxx(k) = c_k·|Σ x(n)w(n)e^{−j2πkn/nfft}|²/(K·Σw²) with K = fs (or 2π) and c_k = 2 except at DC and Nyquist.
 */
export function periodogram(x, {window, nfft, fs} = {}) {
  const data = realVector(x, 'x');
  const N = data.length;
  if (N < 1) throw new RangeError('x deve ter ao menos uma amostra.');
  const w = window == null ? new Array(N).fill(1) : realVector(window, 'window');
  if (w.length !== N) throw new RangeError('a janela deve ter o mesmo comprimento de x.');
  const U = w.reduce((s, v) => s + v * v, 0);
  if (!(U > 0)) throw new RangeError('a janela não pode ser toda nula.');
  const n = nfft ?? Math.max(256, 2 ** nextPow2(N));
  checkNfft(n);
  checkFs(fs);
  const K = fs == null ? 2 * Math.PI : fs;
  const pxx = oneSided(segmentPower(data, w, n).map(p => p / (K * U)), n);
  return {pxx, f: frequencies(pxx.length, n, fs), nfft: n};
}

/**
 * Welch PSD: average of modified periodograms of overlapping segments. Options:
 *  - window: integer L (Hamming of length L) or array; default Hamming with L = floor(N/4.5) (8 segments, 50 % overlap);
 *  - noverlap: samples of overlap (default floor(L/2)), 0 ≤ noverlap < L;
 *  - nfft: default max(256, 2^nextpow2(L)); fs as in periodogram.
 * K = floor((N − noverlap)/(L − noverlap)) segments starting at k·(L − noverlap). Returns {pxx, f, nfft, segments, L, noverlap}.
 */
export function welch(x, {window, noverlap, nfft, fs} = {}) {
  const data = realVector(x, 'x');
  const N = data.length;
  let w;
  if (window == null) {
    const L = Math.floor(N / 4.5);
    if (L < 1) throw new RangeError('x é curto demais para a janela padrão (são precisas ao menos 5 amostras).');
    w = hamming(L);
  } else if (typeof window === 'number') {
    if (!Number.isInteger(window) || window < 1) throw new RangeError('o comprimento da janela deve ser um inteiro positivo.');
    w = hamming(window);
  } else w = realVector(window, 'window');
  const L = w.length;
  if (L < 1 || L > N) throw new RangeError('a janela deve ter entre 1 e length(x) amostras.');
  const ov = noverlap ?? Math.floor(L / 2);
  if (!Number.isInteger(ov) || ov < 0 || ov >= L) throw new RangeError('noverlap deve ser um inteiro em [0, L).');
  const n = nfft ?? Math.max(256, 2 ** nextPow2(L));
  checkNfft(n);
  checkFs(fs);
  const U = w.reduce((s, v) => s + v * v, 0);
  if (!(U > 0)) throw new RangeError('a janela não pode ser toda nula.');
  const step = L - ov, segments = Math.floor((N - ov) / step);
  const acc = new Array(n).fill(0);
  for (let s = 0; s < segments; s++) {
    const p = segmentPower(data.slice(s * step, s * step + L), w, n);
    for (let k = 0; k < n; k++) acc[k] += p[k];
  }
  const K = fs == null ? 2 * Math.PI : fs;
  const pxx = oneSided(acc.map(p => p / (segments * K * U)), n);
  return {pxx, f: frequencies(pxx.length, n, fs), nfft: n, segments, L, noverlap: ov};
}
