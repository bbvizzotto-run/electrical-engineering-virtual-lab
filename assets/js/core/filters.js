// Filtros lineares de 1ª e 2ª ordem (passa-baixas, passa-altas, passa-faixa, rejeita-faixa/notch): projeto contínuo, espaço de estados,
// discretização e resposta em frequência. Módulo puro, sem DOM. Usado pelo bloco Filtros do FastSim (docs/FAST-SIM.md, "Filtros").
//
// Frequências em Hz (fc, f0, f1, f2); o projeto trabalha em rad/s (ω = 2πf). Ganho 1 na banda passante (LPF: DC; HPF: alta frequência;
// BPF: no pico; BSF: DC e alta frequência), sem campo de ganho.
//
//   LPF 1ª  H = ωc/(s + ωc)                       LPF 2ª  H = ωc²/(s² + 2ζωc s + ωc²)
//   HPF 1ª  H = s/(s + ωc)                        HPF 2ª  H = s²/(s² + 2ζωc s + ωc²)
//   BPF complexo  H = 2ζω0 s/(s² + 2ζω0 s + ω0²)  (ganho 1 em f0)
//   BPF real      H = (ω1+ω2) s/((s+ω1)(s+ω2))    (ganho 1 em f0 = √(f1 f2), que é o pico)
//   BSF complexo  H = (s² + ω0²)/(s² + 2ζω0 s + ω0²)
//   BSF real      H = (s² + ω1ω2)/((s+ω1)(s+ω2)) (zeros em ±j√(ω1ω2))
//   BSF notch     H = (s² + 2ζz ω0 s + ω0²)/(s² + 2ζp ω0 s + ω0²)   (ζz = 0: zero exato em f0; ζz < ζp: atenuação; profundidade em f0 = ζz/ζp)
//
// No LPF a saída é um estado (y = x1), o que torna exatos o limite de saída com estado preso e a pausa do bloco.
import { c2dModel } from './discretization.js';
import { tf, ss } from './models.js';
import { freqresp } from './analysis.js';

export const FILTER_KINDS = Object.freeze(['lpf', 'hpf', 'bpf', 'bsf']);
export const FILTER_POLES = Object.freeze(['real', 'complex', 'notch']);
const TWO_PI = 2 * Math.PI;

const pos = (v, name) => { if (!(typeof v === 'number' && Number.isFinite(v) && v > 0)) throw new RangeError(`filtro: ${name} deve ser positivo e finito`); return v; };
const nonneg = (v, name) => { if (!(typeof v === 'number' && Number.isFinite(v) && v >= 0)) throw new RangeError(`filtro: ${name} deve ser finito e ≥ 0`); return v; };

/**
 * Normaliza e valida a especificação. Campos usados por tipo:
 *  lpf, hpf: `order` (1 | 2), `fc`, `zeta` (só ordem 2);
 *  bpf, bsf: `poles` ('real' | 'complex'; bsf também 'notch'); real: `f1` < `f2`; complex: `f0`, `zeta`; notch: `f0`, `zetaP`, `zetaZ`.
 * Devolve {kind, order, poles, w: ω característica (rad/s), ...campos em rad/s}. Lança RangeError.
 */
export function normalizeFilter(spec = {}) {
  const kind = String(spec.kind ?? 'lpf').toLowerCase();
  if (!FILTER_KINDS.includes(kind)) throw new RangeError(`filtro: tipo inválido '${spec.kind}' (lpf, hpf, bpf, bsf)`);
  if (kind === 'lpf' || kind === 'hpf') {
    const order = Number(spec.order ?? 1);
    if (order !== 1 && order !== 2) throw new RangeError('filtro: order deve ser 1 ou 2');
    const w = TWO_PI * pos(Number(spec.fc), 'fc');
    return { kind, order, poles: null, w, zeta: order === 2 ? nonneg(Number(spec.zeta ?? Math.SQRT1_2), 'zeta') : null };
  }
  const poles = String(spec.poles ?? 'complex').toLowerCase();
  if (!FILTER_POLES.includes(poles) || (poles === 'notch' && kind !== 'bsf')) throw new RangeError(`filtro: poles inválido '${spec.poles}' para ${kind}`);
  if (poles === 'real') {
    const f1 = pos(Number(spec.f1), 'f1'), f2 = pos(Number(spec.f2), 'f2');
    if (!(f1 < f2)) throw new RangeError('filtro: exige f1 < f2');
    return { kind, order: 2, poles, w: TWO_PI * Math.sqrt(f1 * f2), w1: TWO_PI * f1, w2: TWO_PI * f2 };
  }
  const w = TWO_PI * pos(Number(spec.f0), 'f0');
  if (poles === 'complex') {
    const zeta = Number(spec.zeta ?? 0.1);
    pos(zeta, 'zeta');
    return { kind, order: 2, poles, w, zeta };
  }
  const zetaP = pos(Number(spec.zetaP ?? 0.5), 'zetaP'), zetaZ = nonneg(Number(spec.zetaZ ?? 0), 'zetaZ');
  return { kind, order: 2, poles, w, zetaP, zetaZ };
}

/** Frequência crítica (rad/s) onde o `prewarp` mantém a resposta: fc nos passa-baixas/altas, f0 (ou √(f1 f2)) nos de faixa. */
export const filterCriticalW = (spec) => normalizeFilter(spec).w;

/** Coeficientes de s (potência decrescente) {num, den}; 1ª ordem tem 2 coeficientes, 2ª ordem 3. */
export function filterTF(spec) {
  const f = normalizeFilter(spec), w = f.w;
  if (f.kind === 'lpf') return f.order === 1 ? { num: [w], den: [1, w] } : { num: [0, 0, w * w], den: [1, 2 * f.zeta * w, w * w] };
  if (f.kind === 'hpf') return f.order === 1 ? { num: [1, 0], den: [1, w] } : { num: [1, 0, 0], den: [1, 2 * f.zeta * w, w * w] };
  if (f.poles === 'real') {
    const a1 = f.w1 + f.w2, a0 = f.w1 * f.w2, den = [1, a1, a0];
    return f.kind === 'bpf' ? { num: [0, a1, 0], den } : { num: [1, 0, a0], den };
  }
  if (f.kind === 'bpf') return { num: [0, 2 * f.zeta * w, 0], den: [1, 2 * f.zeta * w, w * w] };
  const zp = f.poles === 'notch' ? f.zetaP : f.zeta, zz = f.poles === 'notch' ? f.zetaZ : 0;
  return { num: [1, 2 * zz * w, w * w], den: [1, 2 * zp * w, w * w] };
}

/**
 * Espaço de estados contínuo {A, B, C, D} (matrizes de arrays), SISO, bem condicionado (forma controlável das seções de 1ª/2ª ordem).
 * LPF: y = x1 (x1 é a saída; no 2º grau, x2 = x1'). `stateIsOutput` diz se a saída é exatamente o estado 1.
 */
export function filterSS(spec) {
  const f = normalizeFilter(spec), w = f.w, { num, den } = filterTF(spec);
  if (f.kind === 'lpf') {
    if (f.order === 1) return { A: [[-w]], B: [[w]], C: [[1]], D: [[0]], stateIsOutput: true };
    return { A: [[0, 1], [-w * w, -2 * f.zeta * w]], B: [[0], [w * w]], C: [[1, 0]], D: [[0]], stateIsOutput: true };
  }
  if (den.length === 2) return { A: [[-den[1]]], B: [[1]], C: [[num[1] - num[0] * den[1]]], D: [[num[0]]], stateIsOutput: false };   // HPF 1ª: y = u − ωc x
  const [b2, b1, b0] = num, [, a1, a0] = den;
  return { A: [[0, 1], [-a0, -a1]], B: [[0], [1]], C: [[b0 - b2 * a0, b1 - b2 * a1]], D: [[b2]], stateIsOutput: false };
}

/** Valida a discretização (Ts > 0; prewarp usa a frequência crítica do filtro; fc, f0 ou, nos de polos reais, f2 abaixo de Nyquist). Devolve {method, wc}. */
export function discretizationOf(spec, Ts, method = 'tustin') {
  const f = normalizeFilter(spec), m = String(method).toLowerCase() === 'bilinear' ? 'tustin' : String(method).toLowerCase();
  pos(Ts, 'Ts');
  // critério: cada frequência do filtro abaixo de Nyquist; nos de polos reais isso é f2 (a maior), não só a média geométrica
  const top = f.w2 ?? f.w;
  if (top >= Math.PI / Ts) throw new RangeError(`filtro: ${f.w2 ? 'f2' : 'a frequência característica'} (${(top / TWO_PI).toPrecision(4)} Hz) deve ficar abaixo de Nyquist (${(0.5 / Ts).toPrecision(4)} Hz)`);
  return { method: m, wc: m === 'prewarp' ? f.w : undefined };
}

/** Espaço de estados discreto {A, B, C, D} do filtro com período Ts e método (tustin | zoh | euler | prewarp | matched; core/discretization.js). */
export function filterSSDiscrete(spec, Ts, method = 'tustin') {
  const { A, B, C, D } = filterSS(spec), { method: m, wc } = discretizationOf(spec, Ts, method);
  const d = c2dModel(ss(A, B, C, D, 0), Ts, m, wc);
  return { A: d.A, B: d.B, C: d.C, D: d.D };
}

/** Coeficientes {b, a} em z (potência decrescente, a[0] = 1) do filtro discretizado; é o que o inspetor mostra e o que vai para um código C. */
export function filterCoefficients(spec, Ts, method = 'tustin') {
  const { num, den } = filterTF(spec), { method: m, wc } = discretizationOf(spec, Ts, method);
  const d = c2dModel(tf(num, den, 0), Ts, m, wc);
  const a0 = d.den[0], pad = (v, n) => [...new Array(Math.max(0, n - v.length)).fill(0), ...v];
  const n = d.den.length;
  return { b: pad(Array.from(d.num), n).map((v) => v / a0), a: Array.from(d.den).map((v) => v / a0) };
}

/**
 * Resposta em frequência para o Bode. `freq` em Hz. Contínuo: H(jω); com `Ts` (e `method`): H(e^{jωTs}) do filtro discretizado.
 * @returns {{freq:number[], magDb:number[], phaseDeg:number[]}} fase desembrulhada.
 */
export function filterResponse(spec, freq, { Ts, method = 'tustin' } = {}) {
  const f = Array.from(freq, Number), w = f.map((x) => TWO_PI * x);
  let sys;
  if (Ts) { const c = filterCoefficients(spec, Ts, method); sys = tf(c.b, c.a, Ts); } else { const t = filterTF(spec); sys = tf(t.num, t.den, 0); }
  const r = freqresp(sys, w, Ts || 0), ph = [];
  let off = 0;
  r.phase.forEach((p, i) => {   // desembrulha: saltos maiores que π entre pontos vizinhos são voltas de 2π
    if (i) { const d = p + off - ph[i - 1]; off -= TWO_PI * Math.round(d / TWO_PI); }
    ph.push(p + off);
  });
  return { freq: f, magDb: r.mag.map((m) => 20 * Math.log10(Math.max(m, 1e-300))), phaseDeg: ph.map((p) => (p * 180) / Math.PI) };
}

/** Frequências (Hz) logarítmicas para o Bode: de fc/100 a 100·fc (contínuo) ou até Nyquist (amostrado). */
export function filterBodeGrid(spec, { Ts, points = 500 } = {}) {
  const fc = normalizeFilter(spec).w / TWO_PI, lo = fc / 100, hi = Ts ? 0.5 / Ts * 0.999 : fc * 100;
  const a = Math.log10(Math.min(lo, hi / 10)), b = Math.log10(hi);
  return Array.from({ length: points }, (_, i) => 10 ** (a + ((b - a) * i) / (points - 1)));
}
