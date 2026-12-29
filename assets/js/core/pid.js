/**
 * Controlador PI / PID: matemática compartilhada (bloco `pid` do FastSim, docs/FAST-SIM.md, "Controlador PI / PID").
 *
 * Forma paralela, com filtro de 1ª ordem só no derivativo:
 *   C(s) = Kp + Ki/s + Kd·s/(Tf·s + 1)            (PI: Kd = 0, sem Tf)
 *
 * Realização usada pelo motor (a mesma para o contínuo e para o discreto): com e = erro e ed = o sinal que o derivativo vê (e, ou −medida),
 *   u = kp·e + dd·ed + I + v
 *   I   = s + i0·e                  (saída do integrador; estado s)
 *   s⁺  = s + i1·e + wT·c           (c = correção anti-windup e externa: Kb·(usat − u) − aw)
 *   v⁺  = p·v + r2·ed               (estado do filtro do derivativo)
 * As correções (c) agem pelo estado, sem passagem direta: não criam laço algébrico.
 *
 * Coeficientes {kp, dd, i0, i1, wT, p, r2}:
 *   - contínuo (passo dt, o do simulador): Euler no integrador (i0 = 0, i1 = Ki·dt) e ZOH exato no filtro (p = e^(−dt/Tf));
 *   - discreto por Tustin: s = k·(z−1)/(z+1), com k = 2/Ts; com pre-warp em ωc, k = ωc/tan(ωc·Ts/2) (Tustin casa a resposta em s = jωc);
 *   - domínio discreto com ganhos (sem Ts nem Tustin): I(z) = Ki/(1 − z⁻¹), D(z) = Kd·(1 − z⁻¹)/(1 − p·z⁻¹), Ki e Kd por amostra e `p` o polo do filtro, 0 ≤ p < 1;
 *   - função de transferência em z (num/den): frações parciais de C(z) = d + A/(z−1) + B/(z−p), com a mesma realização do domínio discreto.
 * @module core/pid
 */

/** Erro de parâmetro do controlador (mensagem em português, sem prefixo; o motor acrescenta o id do bloco). */
export class PidError extends RangeError {}

const finite = (v) => Number.isFinite(v);
/** Remove zeros à esquerda (coeficientes em potências decrescentes). */
function strip(a) {
  const out = Array.from(a, Number);
  while (out.length > 1 && out[0] === 0) out.shift();
  return out;
}
const polyAt = (c, x) => c.reduce((acc, v) => acc * x + v, 0);
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * Parte comum da leitura de num/den: devolve {n, d, a} com `n` (numerador) e `d` (denominador) sem zeros à esquerda e a ordem do PI (1) ou PID (2).
 * Condições: den com exatamente um integrador (raiz em 0), ordem 1 (PI) ou 2 (PID) e numerador de grau no máximo igual ao do denominador.
 */
function checkTf(num, den, kind, domain) {
  const n = strip(num), d = strip(den);
  if (![...n, ...d].every(finite)) throw new PidError('num e den devem ser finitos');
  const order = d.length - 1;
  if (d.length === 1 && d[0] === 0) throw new PidError('den não pode ser zero');
  if (order < 1) throw new PidError('sem integrador: den precisa de uma raiz em ' + (domain === 'z' ? 'z = 1' : 's = 0') + '; para uma função sem integrador use o bloco tf');
  if (order > 2) throw new PidError(`den de ordem ${order}: o PI/PID aceita ordem 1 (PI) ou 2 (PID)`);
  if (n.length > d.length) throw new PidError('num de grau maior que o de den: o controlador não seria realizável');
  const want = kind === 'pi' ? 1 : 2;
  if (order !== want) throw new PidError(kind === 'pi' ? 'den de ordem 2 não é um PI: escolha PID' : 'den de ordem 1 não é um PID: escolha PI');
  return { n, d, order };
}

/**
 * Função de transferência em s (num, den) -> ganhos paralelos {Kp, Ki, Kd, Tf}.
 *   PI:  den = d1·s,           num = n1·s + n0                       ->  Kp = n1/d1, Ki = n0/d1
 *   PID: den = d2·s² + d1·s,   num = n2·s² + n1·s + n0              ->  Tf = d2/d1, Ki = n0/d1, Kp = n1/d1 − Ki·Tf, Kd = n2/d1 − Kp·Tf
 * Erros (PidError): sem raiz em s = 0, ordem fora de 1 / 2, num de grau maior que den, polo do filtro não negativo (instável).
 */
export function tfToGains(num, den, kind = 'pid') {
  const { n, d, order } = checkTf(num, den, kind, 's');
  if (d[order] !== 0) throw new PidError('sem integrador: den precisa de uma raiz em s = 0 (termo constante nulo); para uma função sem integrador use o bloco tf');
  const nn = [...Array(order + 1 - n.length).fill(0), ...n];   // potências decrescentes, tamanho order + 1
  const d1 = d[order - 1];
  if (!(d1 !== 0)) throw new PidError('den sem termo em s: não há integrador');
  if (order === 1) return { Kp: nn[0] / d[0], Ki: nn[1] / d[0], Kd: 0, Tf: 0 };
  const Tf = d[0] / d1;
  if (Tf < 0) throw new PidError('o segundo polo de den é instável (Tf < 0): o filtro do derivativo precisa de polo real negativo');
  const Ki = nn[2] / d1, Kp = nn[1] / d1 - Ki * Tf, Kd = nn[0] / d1 - Kp * Tf;
  if (Tf === 0 && Kd !== 0) throw new PidError('derivativo sem filtro (den sem termo em s²): num não pode ter termo em s²');
  return { Kp, Ki, Kd, Tf };
}

/** Ganhos {Kp, Ki, Kd, Tf} -> num e den de C(s) (potências decrescentes), a operação inversa de tfToGains. */
export function gainsToTf({ Kp, Ki, Kd = 0, Tf = 0 }, kind = 'pid') {
  if (kind === 'pi' || Kd === 0 && Tf === 0) return { num: [Kp, Ki], den: [1, 0] };
  return { num: [Kp * Tf + Kd, Kp + Ki * Tf, Ki], den: [Tf, 1, 0] };
}

/** Constantes de tempo padrão e conversões: Ti = Kp/Ki, Td = Kd/Kp. */
export const timeConstants = ({ Kp, Ki, Kd = 0 }) => ({ Ti: Ki !== 0 ? Kp / Ki : Infinity, Td: Kp !== 0 ? Kd / Kp : 0 });

/**
 * Ganho padrão do back-calculation, Kb = 1/Tt (1/s): Tt = Ti no PI e Tt = √(Ti·Td) no PID, ou seja Kb = Ki/Kp (PI) e √(Ki/Kd) (PID).
 * Sem Kp ou Kd úteis devolve 1.
 */
export function defaultBackCalcGain({ Kp, Ki, Kd = 0 }, kind = 'pid') {
  if (kind === 'pid' && Kd > 0 && Ki > 0) return Math.sqrt(Ki / Kd);
  if (Kp > 0 && Ki > 0) return Ki / Kp;
  return 1;
}

/**
 * Frequência padrão do pre-warp (rad/s): a natural dos zeros, ωn = √(Ki/(Kd + Kp·Tf)); sem filtro, √(Ki/Kd). Só vale quando os zeros do PID são complexos
 * conjugados ((Kp + Ki·Tf)² < 4·Ki·(Kd + Kp·Tf)); senão (e no PI) devolve null.
 */
export function defaultPrewarpFrequency({ Kp, Ki, Kd = 0, Tf = 0 }) {
  const a = Kd + Kp * Tf, b = Kp + Ki * Tf, c = Ki;
  if (!(a > 0) || !(c > 0) || !(b * b < 4 * a * c)) return null;
  return Math.sqrt(c / a);
}

/** Zeros de C(s) (os do numerador): [{re, im}]; no PI o zero real −Ki/Kp. */
export function pidZeros({ Kp, Ki, Kd = 0, Tf = 0 }) {
  const a = Kd + Kp * Tf, b = Kp + Ki * Tf, c = Ki;
  if (a === 0) return b === 0 ? [] : [{ re: -c / b, im: 0 }];
  const disc = b * b - 4 * a * c;
  return disc >= 0 ? [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)].map((re) => ({ re, im: 0 }))
    : [{ re: -b / (2 * a), im: Math.sqrt(-disc) / (2 * a) }, { re: -b / (2 * a), im: -Math.sqrt(-disc) / (2 * a) }];
}

/** Coeficientes do passo contínuo (dt do simulador) a partir dos ganhos. Tf = 0 com Kd ≠ 0 é erro. */
export function continuousCoefficients({ Kp, Ki, Kd = 0, Tf = 0 }, dt) {
  const D = Kd !== 0;
  if (D && !(Tf > 0)) throw new PidError('Tf deve ser > 0 quando Kd ≠ 0 (o derivativo puro não é realizável)');
  const p = D ? Math.exp(-dt / Tf) : 0;
  return { kp: Kp, dd: D ? Kd / Tf : 0, i0: 0, i1: Ki * dt, wT: dt, p, r2: D ? -(Kd / Tf) * (1 - p) : 0 };
}

/**
 * Coeficientes do controlador discretizado por Tustin a partir dos ganhos (método 'tustin' ou 'prewarp' com `wc`, rad/s).
 * Integrador I(z) = Ki·Teff/2·(z+1)/(z−1) com Teff = 2/k; derivativo Kd·s/(Tf·s+1) -> g·(z−1)/(z−p), g = Kd·k/(Tf·k+1), p = (Tf·k−1)/(Tf·k+1).
 */
export function tustinCoefficients({ Kp, Ki, Kd = 0, Tf = 0 }, Ts, method = 'tustin', wc) {
  if (!(Ts > 0) || !finite(Ts)) throw new PidError('Ts deve ser finito e > 0');
  let k = 2 / Ts;
  if (method === 'prewarp') {
    if (!(wc > 0) || !finite(wc) || !(wc * Ts < Math.PI)) throw new PidError(`ωc do pre-warp deve estar em (0, π/Ts) = (0, ${Number((Math.PI / Ts).toPrecision(6))}) rad/s`);
    k = wc / Math.tan(wc * Ts / 2);
  } else if (method !== 'tustin') throw new PidError(`método de discretização inválido: ${method} (use tustin ou prewarp)`);
  const Teff = 2 / k, D = Kd !== 0;
  if (D && !(Tf > 0)) throw new PidError('Tf deve ser > 0 quando Kd ≠ 0 (o derivativo puro não é realizável)');
  const g = D ? Kd * k / (Tf * k + 1) : 0, p = D ? (Tf * k - 1) / (Tf * k + 1) : 0;
  return { kp: Kp, dd: g, i0: Ki * Teff / 2, i1: Ki * Teff, wT: Teff, p, r2: g * (p - 1), k };
}

/**
 * Coeficientes do domínio discreto com ganhos (por amostra, sem Ts): I(z) = Ki/(1 − z⁻¹) = Ki + Ki/(z−1) (acumula e soma na mesma amostra), D(z) = Kd·(1 − z⁻¹)/(1 − p·z⁻¹) = Kd + Kd(p−1)/(z−p).
 * `p` (−1 < p < 1; o usual é 0 ≤ p < 1) é o polo do filtro do derivativo; o back-calculation e `aw` também entram por amostra (wT = 1).
 */
export function discreteCoefficients({ Kp, Ki, Kd = 0, p = 0 }) {
  const D = Kd !== 0;
  if (D && !(p > -1 && p < 1)) throw new PidError(`o polo p do filtro do derivativo deve estar em (−1, 1) (recebido ${p})`);
  return { kp: Kp, dd: D ? Kd : 0, i0: Ki, i1: Ki, wT: 1, p: D ? p : 0, r2: D ? Kd * (p - 1) : 0 };
}

/**
 * Função de transferência em z (num, den; potências decrescentes de z) -> coeficientes, por frações parciais
 *   C(z) = d + A/(z−1) + B/(z−p).
 * PI: den = a·(z−1); PID: den = a·(z−1)(z−p), com p real em (−1, 1) (o polo do filtro do derivativo). Realização igual à de discreteCoefficients, então o clamp e os demais
 * anti-windup agem como nos ganhos quando a FT é a do próprio domínio discreto: o integrador Ki/(1 − z⁻¹) leva A de passagem direta (i0 = A) e o filtro g·(z−1)/(z−p), g = B/(p−1),
 * leva g (dd); o resto da constante vai em kp. A soma kp + i0 + dd é a constante d de C(z): se d = 0 (FT estritamente própria) não há passagem direta enquanto nada limita o integrador; com clamp finito a parcela i0·e passa pelo limite e cada parcela conta (BLOCKS.pid.feedthrough).
 * Erros: sem raiz em z = 1 (tolerância relativa: invariante à escala), ordem fora de 1 / 2, num de grau maior que den, p fora de (−1, 1).
 */
export function zTfCoefficients(num, den, kind) {
  const { n, d, order } = checkTf(num, den, kind, 'z');
  const a = d[0];
  if (Math.abs(polyAt(d, 1)) > 1e-9 * d.reduce((s, v) => s + Math.abs(v), 0)) throw new PidError('sem integrador: den precisa de uma raiz em z = 1; para uma função sem integrador use o bloco tf');
  const nn = [...Array(order + 1 - n.length).fill(0), ...n];
  if (order === 1) {
    const d0 = nn[0] / a, A = polyAt(nn, 1) / a;
    return { kp: d0 - A, dd: 0, i0: A, i1: A, wT: 1, p: 0, r2: 0 };
  }
  // den = a (z−1)(z−p)  ->  a z² + (−a(1+p)) z + a p
  const p = d[2] / a;   // termo constante / a = p
  if (!(p > -1 && p < 1)) throw new PidError(`o segundo polo de den (z = ${Number(p.toPrecision(6))}) deve ser real em (−1, 1): é o polo do filtro do derivativo`);
  if (!near(d[1] / a, -(1 + p))) throw new PidError('den deve ter a forma (z − 1)(z − p)');
  const d0 = nn[0] / a, A = polyAt(nn, 1) / (a * (1 - p)), B = polyAt(nn, p) / (a * (p - 1)), g = B / (p - 1);
  return { kp: d0 - A - g, dd: g, i0: A, i1: A, wT: 1, p, r2: B };
}

/** Ganhos equivalentes (Kp, Ki, Kd, p) de uma realização do domínio discreto (discreteCoefficients, zTfCoefficients): só para mostrar na interface. */
export function discreteGains(co) {
  const Kd = co.r2 === 0 ? 0 : co.r2 / (co.p - 1);
  return { Kp: co.kp + co.i0 + co.dd - co.i1 - Kd, Ki: co.i1, Kd, p: co.p };
}
