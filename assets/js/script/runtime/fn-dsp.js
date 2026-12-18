// Function Registry do EEVL Scripts: sinais e espectro básicos (mag2db, db2mag, pow2db, db2pow, sinc, rectpuls, tripuls,
// square, sawtooth, chirp, upsample, downsample, hilbert, periodogram, pwelch, bandpower, qfunc, qfuncinv). Adaptadores sobre os
// núcleos compartilhados core/waveforms.js, core/psd.js e core/special.js.
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Decisões (seguimos o MATLAB; referências numéricas do SciPy, casos do Octave marcados em tests/script-studio/octave/cases.mjs):
//  1. mag2db(y) = 20·log10(y) e pow2db(y) = 10·log10(y), elemento a elemento; 0 dá -Inf e valor negativo dá NaN (como o mag2db do
//     MATLAB; o pow2db do MATLAB recusa negativos). db2mag(d) = 10^(d/20), db2pow(d) = 10^(d/10). Só reais.
//  2. sinc(x) = sin(πx)/(πx), sinc(0) = 1. Só real.
//  3. rectpuls(t, w = 1): 1 em -w/2 ≤ t < w/2. tripuls(t, w = 1, s = 0): pico 1 em t = s·w/2, zero fora de (-w/2, w/2), regra por
//     trechos do MATLAB. w escalar finito e positivo; s em [-1, 1]. NaN em t dá NaN.
//  4. square(t, duty = 50) e sawtooth(t, width = 1): período 2π (como o MATLAB); duty em porcentagem [0, 100]; width em [0, 1]
//     (0,5 é a onda triangular). t não finito dá NaN.
//  5. chirp(t, f0 = 0, t1 = 1, f1 = 100, método = 'linear', phi = 0): 'linear', 'quadratic' (f = f0 + β·t², sem o argumento de forma
//     'concave'/'convex' do MATLAB) e 'logarithmic' (f = f0·β^t, f0 e f1 > 0); phi em GRAUS. Argumentos [] usam o padrão.
//  6. upsample(x, n, fase = 0) intercala n-1 zeros (x(k) vai para (k-1)·n + fase + 1); downsample(x, n, fase = 0) = x(fase+1:n:end).
//     Vetor mantém a orientação; matriz opera por coluna. Complexo preservado. n inteiro ≥ 1; fase inteira em [0, n-1].
//  7. hilbert(x, n = length): sinal analítico por FFT (como o MATLAB), por coluna (vetor mantém a orientação); sempre complexo.
//     Entrada complexa é erro (o MATLAB descarta a parte imaginária com aviso).
//  8. [pxx, f] = periodogram(x, janela, nfft, fs) e [pxx, f] = pwelch(x, janela, noverlap, nfft, fs): só vetores reais; PSD de um lado,
//     normalizada por fs·Σw² (sem fs: 2π·Σw² e f em rad/amostra); nfft padrão max(256, 2^nextpow2(L)); nfft < L dobra os dados
//     (datawrap). periodogram: janela retangular por padrão ou vetor do comprimento de x. pwelch: janela padrão Hamming com
//     L = floor(N/4.5) (8 segmentos, 50 % de sobreposição); inteiro L dá hamming(L); noverlap padrão floor(L/2). pxx e f são colunas.
//     Sem 'twosided'/'centered', 'power', intervalos de confiança, matrizes multicanal ou gráfico sem saída.
//  9. bandpower(x) = mean(|x|²) por coluna (vetor dá escalar), real também para x complexo. Só esta forma nesta versão.
// 10. qfunc(x) = ½·erfc(x/√2); qfuncinv(y) = √2·erfcinv(2y), NaN fora de [0, 1]. Só reais.

import { isComplex, toRealScalar, limits } from './value.js';
import { fail } from './errors.js';
import { numeric, build, bad, unary, entry, isEmptyArg } from './fnlib.js';
import * as WF from '../../core/waveforms.js';
import * as PSD from '../../core/psd.js';
import { qfunc as coreQfunc, erfcinv as coreErfcinv } from '../../core/special.js';

export const ENTRIES = [];

const isStr = (v) => typeof v === 'string';

function core(fname, f) {
  try { return f(); } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return bad(fname, e.message);
    throw e;
  }
}

/** Elemento a elemento só para reais. */
const realUnary = (fname, f) => (args) => {
  if (isComplex(args[0])) return bad(fname, 'não é definida para argumentos complexos.');
  return [unary(fname, args[0], { real: f })];
};

/** Escalar real opcional: ausente ou [] dá o padrão. */
function optScalar(args, k, fname, what, def) {
  if (args.length <= k) return def;
  if (isComplex(args[k])) return bad(fname, `${what} complexo não é suportado.`);
  if (isEmptyArg(args[k])) return def;
  if (isStr(args[k])) return bad(fname, `${what} deve ser numérico.`);
  const M = numeric(args[k], fname);
  if (M.rows * M.cols !== 1) return bad(fname, `${what} deve ser um escalar.`);
  return toRealScalar(args[k], what);
}

/** Limite de tamanho do resultado (como as outras funções do registro). */
function checkSize(count) {
  if (count > limits.maxElements) fail('matrixTooLarge', { n: count, mb: Math.round((count * 8) / 1e6), limit: limits.maxElements });
}

function intArg(v, fname, what, min) {
  const x = typeof v === 'number' ? v : optScalar([v], 0, fname, what, NaN);
  if (!Number.isInteger(x) || x < min) bad(fname, `${what} deve ser um inteiro maior ou igual a ${min}.`);
  return x;
}

/** Aplica f(t) elemento a elemento em t real (forma preservada). */
function waveform(fname, kernelOf) {
  return (args) => {
    if (isComplex(args[0])) return bad(fname, 't complexo não é suportado.');
    const kernel = core(fname, () => kernelOf(args));
    return [unary(fname, args[0], { real: (t) => kernel(t) })];
  };
}

// ---- dB -------------------------------------------------------------------------------------------

const toDb = (factor) => (y) => (y !== y ? NaN : y < 0 ? NaN : factor * Math.log10(y));
const fromDb = (factor) => (d) => 10 ** (d / factor);

// ---- formas de onda -------------------------------------------------------------------------------

function rectKernel(args) {
  const w = optScalar(args, 1, 'rectpuls', 'w', 1);
  WF.rectpuls(0, w);
  return (t) => WF.rectpuls(t, w);
}
function triKernel(args) {
  const w = optScalar(args, 1, 'tripuls', 'w', 1);
  const s = optScalar(args, 2, 'tripuls', 's', 0);
  WF.tripuls(0, w, s);
  return (t) => WF.tripuls(t, w, s);
}
function squareKernel(args) {
  const duty = optScalar(args, 1, 'square', 'duty', 50);
  WF.square(0, duty);
  return (t) => WF.square(t, duty);
}
function sawKernel(args) {
  const width = optScalar(args, 1, 'sawtooth', 'width', 1);
  WF.sawtooth(0, width);
  return (t) => WF.sawtooth(t, width);
}
function chirpKernel(args) {
  const f0 = optScalar(args, 1, 'chirp', 'f0', 0);
  const t1 = optScalar(args, 2, 'chirp', 't1', 1);
  const f1 = optScalar(args, 3, 'chirp', 'f1', 100);
  let method = 'linear';
  if (args.length > 4 && !isEmptyArg(args[4])) {
    if (!isStr(args[4])) bad('chirp', "o método deve ser 'linear', 'quadratic' ou 'logarithmic'.");
    method = args[4].toLowerCase();
  }
  const phi = optScalar(args, 5, 'chirp', 'phi', 0);
  const p = WF.chirpParams(f0, t1, f1, method, phi);
  return (t) => WF.chirp(t, p);
}

// ---- reamostragem inteira -------------------------------------------------------------------------

function resampleFn(fname, up) {
  return (args) => {
    const M = numeric(args[0], fname);
    const n = intArg(args[1], fname, 'n', 1);
    const phase = args.length > 2 ? intArg(args[2], fname, 'a fase', 0) : 0;
    if (phase > n - 1) bad(fname, 'a fase deve estar entre 0 e n-1.');
    const isVec = M.rows === 1 || M.cols === 1;
    const isRow = M.rows === 1 && M.cols !== 1;
    const len = isVec ? M.rows * M.cols : M.rows;
    const channels = isVec ? 1 : M.cols;
    const outLen = up ? len * n : Math.max(0, Math.ceil((len - phase) / n));
    checkSize(outLen * channels);
    const [rows, cols] = isRow ? [1, outLen] : [outLen, channels];
    const re = new Float64Array(rows * cols);
    const im = M.im ? new Float64Array(rows * cols) : null;
    for (let c = 0; c < channels; c++) {
      for (let k = 0; k < outLen; k++) {
        const src = up ? (k - phase) / n : phase + k * n;
        if (!Number.isInteger(src) || src < 0 || src >= len) continue;
        re[c * outLen + k] = M.re[c * len + src];
        if (im) im[c * outLen + k] = M.im[c * len + src];
      }
    }
    return [build(rows, cols, re, im)];
  };
}

// ---- hilbert --------------------------------------------------------------------------------------

function hilbertFn(args) {
  const M = numeric(args[0], 'hilbert');
  if (M.im) return bad('hilbert', 'x complexo não é suportado (o sinal deve ser real).');
  const n = args.length > 1 && !isEmptyArg(args[1]) ? intArg(args[1], 'hilbert', 'n', 1) : null;
  const isVec = M.rows === 1 || M.cols === 1;
  const isRow = M.rows === 1 && M.cols !== 1;
  const len = isVec ? M.rows * M.cols : M.rows;
  const channels = isVec ? 1 : M.cols;
  const N = n ?? len;
  if (len === 0) return bad('hilbert', 'x não pode ser vazio.');
  checkSize(N * channels);
  const [rows, cols] = isRow ? [1, N] : [N, channels];
  const re = new Float64Array(rows * cols), im = new Float64Array(rows * cols);
  for (let c = 0; c < channels; c++) {
    const z = core('hilbert', () => PSD.hilbert(Array.from(M.re.subarray(c * len, (c + 1) * len)), N));
    for (let k = 0; k < N; k++) { re[c * N + k] = z[k].re; im[c * N + k] = z[k].im; }
  }
  return [build(rows, cols, re, im)];
}

// ---- espectro -------------------------------------------------------------------------------------

function realSignal(v, fname) {
  const M = numeric(v, fname);
  if (M.im) bad(fname, 'x complexo não é suportado nesta versão (só o espectro de um lado de sinais reais).');
  if (!(M.rows === 1 || M.cols === 1) || M.rows * M.cols === 0) bad(fname, 'x deve ser um vetor não vazio (matrizes multicanal não são suportadas).');
  for (let k = 0; k < M.re.length; k++) if (!Number.isFinite(M.re[k])) bad(fname, 'x deve conter valores finitos.');
  return Array.from(M.re);
}

function windowArg(v, fname, allowLength) {
  if (v === undefined) return null;
  if (isComplex(v)) return bad(fname, 'a janela deve ser real.');
  if (isEmptyArg(v)) return null;
  if (isStr(v)) return bad(fname, 'a janela deve ser um vetor numérico (use, por exemplo, hamming(L)).');
  const M = numeric(v, fname);
  if (M.im) return bad(fname, 'a janela deve ser real.');
  if (M.rows * M.cols === 1 && allowLength) return M.re[0];
  if (!(M.rows === 1 || M.cols === 1)) return bad(fname, 'a janela deve ser um vetor.');
  return Array.from(M.re);
}

function psdOutput(r, nargout) {
  const out = [build(r.pxx.length, 1, Float64Array.from(r.pxx))];
  if (nargout > 1) out.push(build(r.f.length, 1, Float64Array.from(r.f)));
  return out;
}

function periodogramFn(args, nargout) {
  const x = realSignal(args[0], 'periodogram');
  const window = windowArg(args[1], 'periodogram', false);
  const nfft = optScalar(args, 2, 'periodogram', 'nfft', undefined);
  if (nfft !== undefined) checkSize(nfft);
  const fs = optScalar(args, 3, 'periodogram', 'fs', undefined);
  return psdOutput(core('periodogram', () => PSD.periodogram(x, { window: window ?? undefined, nfft, fs })), nargout);
}

function pwelchFn(args, nargout) {
  const x = realSignal(args[0], 'pwelch');
  const window = windowArg(args[1], 'pwelch', true);
  if (typeof window === 'number') checkSize(window);
  const noverlap = optScalar(args, 2, 'pwelch', 'noverlap', undefined);
  const nfft = optScalar(args, 3, 'pwelch', 'nfft', undefined);
  if (nfft !== undefined) checkSize(nfft);
  const fs = optScalar(args, 4, 'pwelch', 'fs', undefined);
  return psdOutput(core('pwelch', () => PSD.welch(x, { window: window ?? undefined, noverlap, nfft, fs })), nargout);
}

function bandpowerFn(args) {
  const M = numeric(args[0], 'bandpower');
  const n = M.rows * M.cols;
  if (n === 0) return [NaN];
  const sq = (k) => M.re[k] * M.re[k] + (M.im ? M.im[k] * M.im[k] : 0);
  if (M.rows === 1 || M.cols === 1) {
    let s = 0;
    for (let k = 0; k < n; k++) s += sq(k);
    return [s / n];
  }
  const re = new Float64Array(M.cols);
  for (let c = 0; c < M.cols; c++) {
    let s = 0;
    for (let r = 0; r < M.rows; r++) s += sq(c * M.rows + r);
    re[c] = s / M.rows;
  }
  return [build(1, M.cols, re)];
}

// ---- função Q -------------------------------------------------------------------------------------

const qfuncKernel = (x) => (x !== x ? NaN : coreQfunc(x));
const qfuncinvKernel = (y) => (y >= 0 && y <= 1 ? Math.SQRT2 * coreErfcinv(2 * y) : NaN);


ENTRIES.push(
  entry({
    name: 'mag2db', fn: realUnary('mag2db', toDb(20)), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Magnitude em decibéis: 20·log10(y), elemento a elemento. 0 dá -Inf; valor negativo dá NaN.',
    example: 'mag2db([1 10 0.5])',
  }),
  entry({
    name: 'db2mag', fn: realUnary('db2mag', fromDb(20)), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Magnitude a partir de decibéis: 10^(ydb/20), elemento a elemento.',
    example: 'db2mag([0 20 -6])',
  }),
  entry({
    name: 'pow2db', fn: realUnary('pow2db', toDb(10)), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Potência em decibéis: 10·log10(y), elemento a elemento. 0 dá -Inf; valor negativo dá NaN.',
    example: 'pow2db([1 100 0.5])',
  }),
  entry({
    name: 'db2pow', fn: realUnary('db2pow', fromDb(10)), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Potência a partir de decibéis: 10^(ydb/10), elemento a elemento.',
    example: 'db2pow([0 10 -3])',
  }),
  entry({
    name: 'sinc', fn: realUnary('sinc', (x) => (x !== x ? NaN : WF.sinc(x))), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Seno cardinal normalizado sin(πx)/(πx), com sinc(0) = 1, elemento a elemento.',
    example: 'sinc([-1 -0.5 0 0.5 1])',
  }),
  entry({
    name: 'rectpuls', fn: waveform('rectpuls', rectKernel), minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Pulso retangular de largura w (padrão 1) centrado em 0: 1 para -w/2 ≤ t < w/2 e 0 fora.',
    example: 'rectpuls(-1:0.25:1, 1)',
  }),
  entry({
    name: 'tripuls', fn: waveform('tripuls', triKernel), minIn: 1, maxIn: 3, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Pulso triangular de largura w (padrão 1) e inclinação s em [-1, 1] (padrão 0): pico 1 em t = s·w/2 e zero fora de (-w/2, w/2).',
    example: 'tripuls(-1:0.25:1, 1)',
  }),
  entry({
    name: 'square', fn: waveform('square', squareKernel), minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Onda quadrada de período 2π e amplitude 1: +1 durante duty % do período (padrão 50) e -1 no restante.',
    example: 'square(0:pi/2:2*pi)',
  }),
  entry({
    name: 'sawtooth', fn: waveform('sawtooth', sawKernel), minIn: 1, maxIn: 2, retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Dente de serra de período 2π: sobe de -1 a 1 na fração width do período (padrão 1) e volta a -1 no restante; width = 0,5 dá a onda triangular.',
    example: 'sawtooth(0:pi/2:2*pi, 0.5)',
  }),
  entry({
    name: 'chirp', fn: waveform('chirp', chirpKernel), minIn: 1, maxIn: 6, retClass: 'alwaysReal', onComplex: 'error',
    doc: "Cosseno de frequência variável que vai de f0 em t = 0 a f1 em t = t1: chirp(t, f0, t1, f1, método, phi), com método 'linear' (padrão), 'quadratic' ou 'logarithmic' e fase inicial phi em graus. Padrões f0 = 0, t1 = 1, f1 = 100.",
    example: 'chirp(0:0.25:1, 0, 1, 4)',
  }),
  entry({
    name: 'upsample', fn: resampleFn('upsample', true), minIn: 2, maxIn: 3, retClass: 'realToReal',
    doc: 'Aumenta a taxa por um fator inteiro n intercalando n-1 zeros entre amostras; upsample(x, n, fase) desloca as amostras. Matriz: por coluna.',
    example: 'upsample([1 2 3], 3)',
  }),
  entry({
    name: 'downsample', fn: resampleFn('downsample', false), minIn: 2, maxIn: 3, retClass: 'realToReal',
    doc: 'Reduz a taxa por um fator inteiro n mantendo uma amostra a cada n: x(fase+1:n:end). Matriz: por coluna. Não filtra antes (use filter para evitar aliasing).',
    example: 'downsample(1:10, 3)',
  }),
  entry({
    name: 'hilbert', fn: hilbertFn, minIn: 1, maxIn: 2, retClass: 'alwaysComplex', onComplex: 'error',
    doc: 'Sinal analítico x + j·H{x} pela FFT (por coluna): a parte imaginária é a transformada de Hilbert; abs dá a envoltória e angle a fase instantânea. hilbert(x, n) usa n pontos.',
    example: 'abs(hilbert(cos(0:pi/4:2*pi)))',
  }),
  entry({
    name: 'periodogram', fn: periodogramFn, minIn: 1, maxIn: 4, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'error' }],
    doc: 'Densidade espectral de potência de um lado: [pxx, f] = periodogram(x, janela, nfft, fs). Janela retangular por padrão (ou vetor do tamanho de x), nfft padrão max(256, 2^nextpow2(N)); sem fs, f em rad/amostra. Use [] para manter um padrão.',
    example: '[pxx, f] = periodogram(cos(0:15), [], 16)',
  }),
  entry({
    name: 'pwelch', fn: pwelchFn, minIn: 1, maxIn: 5, maxOut: 2, retClass: 'alwaysReal', onComplex: 'error',
    outputs: [null, { retClass: 'alwaysReal', onComplex: 'error' }],
    doc: 'Densidade espectral de potência pelo método de Welch (média de periodogramas janelados e sobrepostos): [pxx, f] = pwelch(x, janela, noverlap, nfft, fs). Padrão: 8 segmentos com janela de Hamming e 50 % de sobreposição.',
    example: '[pxx, f] = pwelch(randn(1, 200), 32, 16, 64, 1)',
  }),
  entry({
    name: 'bandpower', fn: bandpowerFn, retClass: 'alwaysReal', onComplex: 'real',
    doc: 'Potência média mean(|x|²) de um sinal (por coluna em matrizes).',
    example: 'bandpower(sin(2*pi*(0:99)/10))',
  }),
  entry({
    name: 'qfunc', fn: realUnary('qfunc', qfuncKernel), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Função Q da normal padrão: Q(x) = ½·erfc(x/√2), probabilidade de uma normal padrão exceder x.',
    example: 'qfunc([0 1 3])',
  }),
  entry({
    name: 'qfuncinv', fn: realUnary('qfuncinv', qfuncinvKernel), retClass: 'alwaysReal', onComplex: 'error',
    doc: 'Inversa da função Q: x tal que Q(x) = y, para y em [0, 1] (NaN fora).',
    example: 'qfuncinv([0.5 1e-3])',
  }),
);

const rowV = (...x) => build(1, x.length, Float64Array.from(x));

/** Argumentos de exemplo para o teste de fumaça do registro (tests/script-runtime-registry.test.mjs), por nome. */
export const SAMPLES = {
  mag2db: [rowV(1, 10)], db2mag: [rowV(0, 20)], pow2db: [rowV(1, 100)], db2pow: [rowV(0, 10)], sinc: [rowV(0, 0.5)],
  rectpuls: [rowV(-1, 0, 1)], tripuls: [rowV(-1, 0, 1)], square: [rowV(0, 1, 4)], sawtooth: [rowV(0, 1, 4)], chirp: [rowV(0, 0.5, 1)],
  upsample: [rowV(1, 2), 2], downsample: [rowV(1, 2, 3, 4), 2], hilbert: [rowV(1, 0, -1, 0)],
  periodogram: [rowV(1, 2, 3, 4)], pwelch: [rowV(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)], bandpower: [rowV(1, 2)],
  qfunc: [rowV(0, 1)], qfuncinv: [rowV(0.5, 0.1)],
};
