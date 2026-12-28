// HVDC, fatia 3 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 12.1): balanço de potência em REGIME PERMANENTE de uma estação conversora VSC (dois níveis ou MMC). Módulo puro, sem DOM,
// sem editor e sem motor: o contrato mínimo do nível "regime permanente" do plano (P e Q no lado CA, tensão e corrente CC, perdas e limites). Nada é habilitado na paleta por este módulo.
//
// Convenção de sinais (a do plano): potências positivas ENTRANDO na estação. Do lado CA, P_ca > 0 é retificação; do lado CC, P_cc > 0 é a potência que a rede CC entrega à estação (inversão).
// Balanço (regime permanente, sem variação de energia armazenada):  P_ca + P_cc = P_perdas,  com P_perdas ≥ 0.
// Perdas: P_perdas = a + b·I + c·I²  (W), com I = |S| / (√3·V_ca) a corrente de linha eficaz do conversor (A), V_ca a tensão de linha eficaz (V), S = P_ca + jQ_ca. Os coeficientes
// a (W), b (V) e c (Ω) são DADOS do equipamento, nunca inferidos. Q_ca é livre dentro do limite |S| ≤ S_max (capacidade aparente), sem mais restrições de capability.
// A corrente CC entrando na estação é I_cc = P_cc / V_cc (V_cc = tensão entre os terminais CC declarados; mesma convenção de potência: total ou por polo, como em dc-bases.js).
// Não modelado aqui (e portanto não habilitado): LCC (consumo de reativo ligado a P e ao ângulo de disparo), controle, dinâmica de energia (dE/dt), chaveamento, perdas dependentes da tensão CC.

export const STATION_TECHNOLOGIES = Object.freeze(['vsc-2l', 'mmc']);
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const positive = (x) => finite(x) && x > 0;
const SQRT3 = Math.sqrt(3);

function check({technology, Vac, Smax, loss}) {
  if (technology === 'lcc') return {ok: false, code: 'station-technology-unsupported', technology};
  if (!STATION_TECHNOLOGIES.includes(technology)) return {ok: false, code: 'station-technology-invalid', technology};
  if (!positive(Vac)) return {ok: false, code: 'station-voltage-invalid'};
  if (!positive(Smax)) return {ok: false, code: 'station-capacity-invalid'};
  const {a, b, c} = loss ?? {};
  if (![a, b, c].every((x) => finite(x) && x >= 0)) return {ok: false, code: 'station-loss-invalid'};
  return {ok: true};
}
/** Rendimento: potência que sai ÷ potência que entra, só quando há transferência entre os lados (sinais opostos); se os dois lados alimentam as perdas, ou não há potência de entrada, é `null`. */
function efficiencyOf(Pac, Pdc) {
  if (Pac > 0 && Pdc <= 0) return -Pdc / Pac + 0;
  if (Pac < 0 && Pdc > 0) return -Pac / Pdc;
  return null;
}

/** Perdas (W) e corrente de linha (A) para P_ca e Q_ca dados. */
function losses({Pac, Qac, Vac, loss}) {
  const S = Math.hypot(Pac, Qac), I = S / (SQRT3 * Vac);
  return {S, I, Ploss: loss.a + loss.b * I + loss.c * I * I};
}

/**
 * Balanço a partir do lado CA: dados P_ca e Q_ca (entrando), devolve as perdas, a potência CC que entra na estação (P_cc = P_perdas − P_ca) e a corrente CC se `Vdc` é dado.
 * `limit`: `true` se |S| > S_max (o ponto de operação excede a capacidade; o resultado continua calculado).
 * @returns {{ok:true, Pac, Qac, S, Iac, Ploss, Pdc, Idc?:number, limit:boolean, efficiency:number|null} | {ok:false, code:string}}
 */
export function stationFromAc({technology, Pac, Qac = 0, Vac, Smax, loss, Vdc} = {}) {
  const v = check({technology, Vac, Smax, loss});
  if (!v.ok) return v;
  if (!finite(Pac) || !finite(Qac)) return {ok: false, code: 'station-power-invalid'};
  if (Vdc !== undefined && !positive(Vdc)) return {ok: false, code: 'station-dc-voltage-invalid'};
  const {S, I, Ploss} = losses({Pac, Qac, Vac, loss}), Pdc = Ploss - Pac;
  const out = {ok: true, Pac, Qac, S, Iac: I, Ploss, Pdc, limit: S > Smax * (1 + 1e-12), efficiency: efficiencyOf(Pac, Pdc)};
  if (Vdc !== undefined) out.Idc = Pdc / Vdc;
  return out;
}

/**
 * Balanço a partir do lado CC: dado P_cc (entrando) e Q_ca, resolve P_ca tal que P_ca + P_cc = P_perdas(P_ca, Q_ca).
 * f(P_ca) = P_ca + P_cc − P_perdas é CÔNCAVA (as perdas são convexas em P_ca): cresce enquanto dP_perdas/dP_ca < 1, tem um máximo em P*, e decresce depois. Há então zero, uma ou duas raízes.
 * A raiz devolvida é a do ramo crescente (P_ca ≤ P*, dP_perdas/dP_ca ≤ 1: o ponto físico de operação, de menor corrente para o mesmo P_cc); a outra, se existe, fica além do máximo,
 * onde um aumento de P_ca aumenta as perdas mais do que a potência transferida. `station-balance-unsolvable` só quando f(P*) < 0, isto é, quando não existe P_ca que equilibre P_cc
 * (as perdas mínimas já excedem o que entra), e nunca por falha de intervalo.
 * @returns {{ok:true, ...} (como `stationFromAc`) | {ok:false, code:string}}
 */
export function stationFromDc({technology, Pdc, Qac = 0, Vac, Smax, loss, Vdc} = {}) {
  const v = check({technology, Vac, Smax, loss});
  if (!v.ok) return v;
  if (!finite(Pdc) || !finite(Qac)) return {ok: false, code: 'station-power-invalid'};
  if (Vdc !== undefined && !positive(Vdc)) return {ok: false, code: 'station-dc-voltage-invalid'};
  const k = 1 / (SQRT3 * Vac);
  const f = (P) => P + Pdc - losses({Pac: P, Qac, Vac, loss}).Ploss;
  // derivada de f, decrescente em P (f côncava): 1 − b·k·P/|S| − 2c·k²·P   (com |S| = 0 e P = 0, o termo de b vale 0)
  const df = (P) => { const S = Math.hypot(P, Qac); return 1 - (S > 0 ? loss.b * k * P / S : 0) - 2 * loss.c * k * k * P; };
  const scale = Math.abs(Pdc) + Math.abs(Qac) + Smax + loss.a + 1;
  // O máximo P*: df(P*) = 0, com df decrescente, sempre em forma fechada quando c = 0 (perda sem termo quadrático) ou Q = 0; por bissecção de df só com c > 0 e Q ≠ 0, onde ele é finito.
  //  Q = 0: no bico de |P| em P = 0 quando b·k ≥ 1 (também no platô c = 0, b·k = 1, onde fica o ponto de menor corrente); em (1 − b·k)/(2c·k²) quando b·k < 1 e c > 0; sem máximo com c = 0 e b·k < 1.
  //  c = 0, Q ≠ 0: com b·k > 1, P* = |Q|/√((b·k)² − 1); com b·k < 1, sem máximo finito (f sempre crescente); com b·k = 1, f = P + d − √(P² + Q²) (d = P_cc − a) cresce para d no infinito:
  //  a raiz é P = (Q² − d²)/(2d) quando d > 0, e não há raiz finita quando d ≤ 0.
  const bk = loss.b * k, unit = Math.abs(bk - 1) <= 1e-12;
  if (loss.c === 0 && Qac !== 0 && unit) {
    const d = Pdc - loss.a;
    if (!(d > 0)) return {ok: false, code: 'station-balance-unsolvable'};
    return verified(stationFromAc({technology, Pac: (Qac * Qac - d * d) / (2 * d), Qac, Vac, Smax, loss, Vdc}));
  }
  let top = Infinity;
  if (Qac === 0) { if (bk >= 1 || unit) top = 0; else if (loss.c > 0) top = (1 - bk) / (2 * loss.c * k * k); }
  else if (loss.c === 0) { if (bk > 1) top = Math.abs(Qac) / Math.sqrt(bk * bk - 1); }
  else {
    let hi = scale;
    for (let i = 0; i < 200 && df(hi) > 0; i++) hi *= 2;
    let lo = 0; for (let i = 0; i < 300; i++) { const mid = (lo + hi) / 2; (df(mid) > 0 ? (lo = mid) : (hi = mid)); if (hi - lo <= 1e-15 * Math.max(1, hi)) break; }
    top = (lo + hi) / 2;
  }
  if (Number.isFinite(top)) {
    // no máximo, a raiz é única (tangência) quando f(P*) = 0 dentro do arredondamento das potências envolvidas; abaixo disso com margem, não existe P_ca que equilibre P_cc
    const at = losses({Pac: top, Qac, Vac, loss}).Ploss, tol = 1e-9 * Math.max(1, Math.abs(Pdc), at), ftop = f(top);
    if (Math.abs(ftop) <= tol) return verified(stationFromAc({technology, Pac: top, Qac, Vac, Smax, loss, Vdc}));
    if (ftop < 0) return {ok: false, code: 'station-balance-unsolvable'};
  }
  // intervalo no ramo crescente: [lo, hi] com f(lo) < 0 ≤ f(hi), hi ≤ P*
  let hi = Number.isFinite(top) ? top : scale;
  if (!Number.isFinite(top)) for (let i = 0; i < 200 && f(hi) < 0; i++) hi *= 2;
  let lo = Math.min(hi, 0) - scale;
  for (let i = 0; i < 200 && f(lo) >= 0; i++) lo = 2 * lo - 1;   // f → −∞ quando P → −∞
  for (let i = 0; i < 300; i++) { const mid = (lo + hi) / 2; (f(mid) < 0 ? (lo = mid) : (hi = mid)); if (hi - lo <= 1e-13 * Math.max(1, Math.abs(hi))) break; }
  return verified(stationFromAc({technology, Pac: hi, Qac, Vac, Smax, loss, Vdc}));
  // todo ponto devolvido confere o P_cc pedido (nenhum atalho passa sem o resíduo)
  function verified(r) { return r.ok && Math.abs(r.Pdc - Pdc) > 1e-6 * Math.max(1, Math.abs(Pdc), r.Ploss) ? {ok: false, code: 'station-balance-unsolvable'} : r; }
}
