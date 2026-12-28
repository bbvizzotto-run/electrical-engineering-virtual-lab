// HVDC, entrega 3 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 12.1): fluxo de potência HÍBRIDO CA/CC em regime permanente, com elos ponto a ponto e redes CC multiterminais.
// Módulo puro, sem DOM, sem editor e sem motor EMT. Documentação: docs/SEP-HYBRID-FLOW.md.
//
// A rede CA é a de solveLoadFlow (sequência positiva, pu). A rede CC é resolvida com grandezas REAIS (V, A, W, Ω), em equivalente monopolar: cada barra CC tem UMA tensão (a do par
// de terminais da zona CC, por exemplo polo–polo num bipolo PN) e cada ramo CC uma resistência de LAÇO (a soma das resistências dos condutores percorridos, por exemplo polo P + polo N).
// Em regime permanente a indutância da linha CC é curto e a capacitância, aberta. As estações acoplam as duas redes pelo balanço de converter-station.js (P_ca + P_cc = P_perdas,
// potências positivas ENTRANDO na estação; perdas a + b·I + c·I², com I pela tensão CA da barra da estação).
//
// Controle de cada estação (o plano: «definir por ilha CC a regulação de tensão, as referências de potência das demais e o tratamento dos limites»):
//   - 'p':     P_ca = Pref (entrando) e Q_ca = Qref; a potência CC sai do balanço.
//   - 'vdc':   fixa a tensão da sua barra CC em Vdcref (a barra de referência da ilha); P_cc sai da rede CC e P_ca do balanço.
//   - 'droop': injeção na rede CC  P_inj = P_inj0 + k·(Vdcref − V), com P_inj0 a injeção de uma estação 'p' com Pref; k (W/V) > 0 reparte o desequilíbrio entre as estações.
// Cada ilha CC precisa de referência: uma estação 'vdc' (e no máximo uma) ou ao menos uma 'droop'. Os limites |S| ≤ Smax são VERIFICADOS e informados (`limit`), não impostos.
//
// Solução sequencial: com as tensões CA (início 1 pu), as estações 'p' e 'droop' dão as suas injeções CC; o fluxo CC (Newton) dá as tensões CC e a potência das 'vdc' (e das 'droop');
// o balanço dá P_ca das 'vdc' e 'droop'; as estações entram no fluxo CA como cargas (P_ca, Q_ca) nas suas barras; repete até P_ca e |V_ca| pararem de mudar.
//
//   solveHybridFlow({ac, Sbase, acBases, dc: {buses, branches}, stations}, options) -> resultado; lança RangeError/TypeError para entrada malformada.
//   dcIslands(dc, stations) -> [{buses, stations, reference}] e os diagnósticos de referência (sem resolver).
import { solveLoadFlow } from './load-flow.js';
import { stationFromAc, stationFromDc } from './converter-station.js';
import { fsolve } from '../core/solvers.js';

export const STATION_CONTROLS = Object.freeze(['p', 'vdc', 'droop']);
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const positive = (x) => finite(x) && x > 0;
const abs = (v) => Math.hypot(v.re, v.im);

/** Confere a rede CC e as estações; devolve as listas normalizadas. */
function normalize(dc, stations, acIds) {
  if (!dc || !Array.isArray(dc.buses) || !Array.isArray(dc.branches)) throw new TypeError('dc: {buses, branches}');
  if (!Array.isArray(stations)) throw new TypeError('stations: lista');
  const buses = dc.buses.map((b) => { if (!b || typeof b.id !== 'string' || !b.id) throw new TypeError('Barra CC sem id'); return b.id; });
  if (new Set(buses).size !== buses.length) throw new RangeError('Barra CC repetida');
  const at = new Map(buses.map((id, i) => [id, i]));
  const branches = dc.branches.map((r) => {
    if (!r || typeof r.id !== 'string') throw new TypeError('Ramo CC sem id');
    if (!at.has(r.from) || !at.has(r.to) || r.from === r.to) throw new RangeError('Ramo CC com barras inválidas: ' + r.id);
    if (!positive(r.R)) throw new RangeError('Resistência de laço inválida (Ω > 0): ' + r.id);
    return { id: r.id, f: at.get(r.from), t: at.get(r.to), R: r.R, enabled: r.enabled !== false };
  });
  if (new Set(branches.map((r) => r.id)).size !== branches.length) throw new RangeError('Ramo CC repetido');
  const st = stations.map((s) => {
    if (!s || typeof s.id !== 'string' || !s.id) throw new TypeError('Estação sem id');
    if (!acIds.has(s.acBus)) throw new RangeError('Estação ' + s.id + ': barra CA inexistente (' + s.acBus + ')');
    if (!at.has(s.dcBus)) throw new RangeError('Estação ' + s.id + ': barra CC inexistente (' + s.dcBus + ')');
    if (!STATION_CONTROLS.includes(s.control)) throw new RangeError('Estação ' + s.id + ': controle inválido (' + s.control + ')');
    const Qref = s.Qref ?? 0;
    if (!finite(Qref)) throw new RangeError('Estação ' + s.id + ': Qref inválido');
    if (s.control !== 'vdc' && !finite(s.Pref)) throw new RangeError('Estação ' + s.id + ': Pref inválido');
    if (s.control !== 'p' && !positive(s.Vdcref)) throw new RangeError('Estação ' + s.id + ': Vdcref inválido (V > 0)');
    if (s.control === 'droop' && !positive(s.k)) throw new RangeError('Estação ' + s.id + ': k do droop inválido (W/V > 0)');
    return { ...s, Qref, bus: at.get(s.dcBus) };
  });
  if (new Set(st.map((s) => s.id)).size !== st.length) throw new RangeError('Estação repetida');
  return { buses, at, branches, stations: st };
}

/** Ilhas da rede CC (ramos ligados) e a referência de cada uma: diagnósticos `dc-island-no-reference`, `dc-island-several-vdc`, `dc-island-no-station`. */
function islands(buses, branches, stations) {
  const parent = buses.map((_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const r of branches) if (r.enabled) parent[find(r.f)] = find(r.t);
  const groups = new Map();
  buses.forEach((_, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  const out = [], diagnostics = [];
  for (const members of groups.values()) {
    const set = new Set(members), here = stations.filter((s) => set.has(s.bus)), ids = members.map((i) => buses[i]);
    const vdc = here.filter((s) => s.control === 'vdc'), droop = here.filter((s) => s.control === 'droop');
    if (!here.length) diagnostics.push({ code: 'dc-island-no-station', buses: ids });
    else if (vdc.length > 1) diagnostics.push({ code: 'dc-island-several-vdc', buses: ids, stations: vdc.map((s) => s.id) });
    else if (!vdc.length && !droop.length) diagnostics.push({ code: 'dc-island-no-reference', buses: ids, stations: here.map((s) => s.id) });
    out.push({ members, stations: here, reference: vdc[0]?.id ?? (droop.length ? 'droop' : null) });
  }
  return { islands: out, diagnostics };
}

/** As ilhas CC e os diagnósticos de referência, sem resolver (para a interface avisar antes de rodar). */
export function dcIslands(dc, stations) {
  const n = normalize(dc, stations, new Set(stations.map((s) => s?.acBus)));
  const r = islands(n.buses, n.branches, n.stations);
  return { islands: r.islands.map((x) => ({ buses: x.members.map((i) => n.buses[i]), stations: x.stations.map((s) => s.id), reference: x.reference })), diagnostics: r.diagnostics };
}

/**
 * Fluxo CC de uma ilha, em grandezas reais: incógnitas as tensões das barras sem estação 'vdc'; em cada uma, P_inj(V) − V·Σ G·V = 0. `inj(i, V)` dá a injeção fixa e a de droop da barra i
 * e a sua derivada. Escala: V em unidades de `Vb` e P em unidades de `Sb`, para a tolerância valer em pu.
 */
function solveDcIsland(members, G, fixed, inj, Vb, Sb, tol, maxIter) {
  const free = members.filter((i) => !fixed.has(i)), V = new Map(members.map((i) => [i, fixed.get(i) ?? Vb]));
  if (!free.length) return { V, converged: true, iterations: 0, residual: 0 };
  const volt = (x) => { const W = new Map(V); free.forEach((i, k) => W.set(i, x[k] * Vb)); return W; };
  const current = (W, i) => members.reduce((s, j) => s + G[i][j] * W.get(j), 0);
  const F = (x) => { const W = volt(x); return free.map((i) => (inj(i, W.get(i)).p - W.get(i) * current(W, i)) / Sb); };
  const J = (x) => {
    const W = volt(x);
    return free.map((i) => free.map((j) => {
      const d = i === j ? inj(i, W.get(i)).dp - current(W, i) - W.get(i) * G[i][i] : -W.get(i) * G[i][j];
      return d * Vb / Sb;
    }));
  };
  const r = fsolve(F, free.map((i) => V.get(i) / Vb), { jacobian: J, tolFun: tol, maxIter, lineSearch: true });
  const W = volt(r.x);
  return { V: W, converged: r.exitflag === 1 && free.every((i) => W.get(i) > 0), iterations: r.output.history.length - 1, residual: r.output.history.at(-1) };
}

/**
 * Fluxo híbrido CA/CC. `ac`: a rede de solveLoadFlow (pu, base `Sbase`, VA); `acBases`: tensão-base de LINHA (V) de cada barra CA com estação ({id: V} ou Map);
 * `dc`: {buses: [{id}], branches: [{id, from, to, R}]} com R a resistência de laço (Ω); `stations`: [{id, acBus, dcBus, control, Pref?, Qref?, Vdcref?, k?, technology, Smax, loss}].
 * Opções: `tolerance` (1e-9, em pu de Sbase e de tensão), `maxIter` (50 iterações CA/CC), `dcMaxIter` (50), e as de solveLoadFlow em `acOptions`.
 * @returns {{converged, reason, iterations, diagnostics, ac, dc: {buses, branches}, stations, balance}}
 */
export function solveHybridFlow({ ac, Sbase, acBases, dc, stations }, options = {}) {
  if (!positive(Sbase)) throw new RangeError('Sbase inválido (VA > 0)');
  if (!ac || !Array.isArray(ac.buses)) throw new TypeError('ac: a rede de solveLoadFlow');
  const acIds = new Set(ac.buses.map((b) => b.id)), base = acBases instanceof Map ? acBases : new Map(Object.entries(acBases ?? {}));
  const n = normalize(dc, stations, acIds);
  for (const s of n.stations) if (!positive(base.get(s.acBus))) throw new RangeError('Estação ' + s.id + ': falta a tensão-base de linha (V) da barra CA ' + s.acBus);
  const tol = options.tolerance ?? 1e-9, maxIter = options.maxIter ?? 50, dcMaxIter = options.dcMaxIter ?? 50;
  if (!positive(tol) || !Number.isInteger(maxIter) || maxIter < 1 || !Number.isInteger(dcMaxIter) || dcMaxIter < 1) throw new RangeError('Opções inválidas');
  // os dados de cada estação (tecnologia, capacidade, perdas) são conferidos antes, com o balanço em vazio: um erro aqui é de entrada; um balanço que não fecha
  // num ponto de operação é física (station-balance-unsolvable) e volta como diagnóstico, sem exceção
  for (const s of n.stations) { const r = stationFromAc({ technology: s.technology, Smax: s.Smax, loss: s.loss, Pac: 0, Qac: s.Qref, Vac: base.get(s.acBus) }); if (!r.ok) throw Object.assign(new RangeError('Estação ' + s.id + ': ' + r.code), { code: r.code, station: s.id }); }
  const { islands: isl, diagnostics } = islands(n.buses, n.branches, n.stations);
  const blocking = diagnostics.filter((d) => d.code !== 'dc-island-no-station');
  if (blocking.length) return { converged: false, reason: 'dc-reference', diagnostics, iterations: 0 };

  // condutâncias da rede CC
  const N = n.buses.length, G = Array.from({ length: N }, () => new Array(N).fill(0));
  for (const r of n.branches) if (r.enabled) { const g = 1 / r.R; G[r.f][r.f] += g; G[r.t][r.t] += g; G[r.f][r.t] -= g; G[r.t][r.f] -= g; }

  const tech = (s) => ({ technology: s.technology, Smax: s.Smax, loss: s.loss });
  // ponto de partida de |V_ca|: um fluxo CA preliminar com as estimativas das estações (as 'p' com Pref e Qref; as outras só com Qref), que parte da referência de cada
  // ilha CA como solveLoadFlow e respeita um `initial` explícito; se ele não converge, a tensão conhecida da barra (slack: o fasor; PV: vm; PQ: o `initial`), senão 1 pu
  const acBus = new Map(ac.buses.map((b) => [b.id, b]));
  const known = (id) => { const b = acBus.get(id); return b.type === 'slack' && b.voltage ? abs(b.voltage) : b.type === 'pv' && positive(b.vm) ? b.vm : b.initial ? abs(b.initial) : 1; };
  const withStations = (power) => {
    const loads = new Map();
    for (const s of n.stations) { if (!loads.has(s.acBus)) loads.set(s.acBus, []); loads.get(s.acBus).push({ id: 'station:' + s.id, p: power(s) / Sbase, q: s.Qref / Sbase }); }
    return { ...ac, buses: ac.buses.map((b) => (loads.has(b.id) ? { ...b, loads: [...(b.loads ?? []), ...loads.get(b.id)] } : b)) };
  };
  let first = null;
  try { const r = solveLoadFlow(withStations((s) => (s.control === 'p' ? s.Pref : 0)), options.acOptions ?? {}); if (r.converged) first = new Map(r.buses.map((b) => [b.id, abs(b.voltage)])); } catch { first = null; }
  let vac = new Map(n.stations.map((s) => [s.id, (first?.get(s.acBus) ?? known(s.acBus)) * base.get(s.acBus)]));   // |V_ca| de linha (V)
  /**
   * Um iterado em que o balanço da estação não fecha: NÃO convergência, e não prova de inviabilidade (o ponto depende das tensões da iteração). O resultado diz a estação,
   * a iteração, a tensão CA e a potência pedida.
   */
  const unsolvable = (s, r, extra) => ({ converged: false, reason: 'station-balance', diagnostics: [...diagnostics, { code: r.code, station: s.id, iteration: it, Vac: vac.get(s.id), ...extra }], iterations: it });
  let pac = new Map(), qac = new Map(n.stations.map((s) => [s.id, s.Qref]));
  let acResult = null, dcState = null, converged = false, reason = 'Número máximo de iterações CA/CC atingido', it = 0;
  const history = [];
  for (it = 1; it <= maxIter; it++) {
    // 1) injeções CC das estações 'p' e o ponto de partida das 'droop'
    const scheduled = new Map();
    for (const s of n.stations) if (s.control !== 'vdc') {
      const r = stationFromAc({ ...tech(s), Pac: s.Pref, Qac: s.Qref, Vac: vac.get(s.id) });
      if (!r.ok) return unsolvable(s, r, { Pac: s.Pref });
      scheduled.set(s.id, -r.Pdc);   // injeção na rede CC = − potência CC entrando na estação
    }
    const injAt = (i, V) => {
      let p = 0, dp = 0;
      for (const s of n.stations) if (s.bus === i && s.control !== 'vdc') {
        p += scheduled.get(s.id);
        if (s.control === 'droop') { p += s.k * (s.Vdcref - V); dp -= s.k; }
      }
      return { p, dp };
    };
    // 2) fluxo CC por ilha
    const V = new Map(), dcInfo = [];
    for (const island of isl) {
      if (!island.stations.length) { for (const i of island.members) V.set(i, 0); continue; }   // ilha sem estação: sem tensão (desenergizada)
      const fixed = new Map(island.stations.filter((s) => s.control === 'vdc').map((s) => [s.bus, s.Vdcref]));
      // escala e partida da própria ilha: a tensão da sua estação 'vdc', ou a maior Vdcref das suas 'droop'
      const Vb = island.stations.find((s) => s.control === 'vdc')?.Vdcref ?? Math.max(...island.stations.filter((s) => s.control === 'droop').map((s) => s.Vdcref));
      const r = solveDcIsland(island.members, G, fixed, injAt, Vb, Sbase, tol, dcMaxIter);
      if (!r.converged) return { converged: false, reason: 'dc-flow', diagnostics: [...diagnostics, { code: 'dc-flow-diverged', buses: island.members.map((i) => n.buses[i]) }], iterations: it };
      for (const [i, v] of r.V) V.set(i, v);
      dcInfo.push({ buses: island.members.map((i) => n.buses[i]), iterations: r.iterations, residual: r.residual });
    }
    // 3) potência CC entrando em cada estação e P_ca pelo balanço
    const netInj = (i) => V.get(i) * G[i].reduce((sum, g, j) => sum + g * V.get(j), 0);   // potência que a barra injeta na rede CC
    const pdc = new Map(), next = new Map();
    for (const s of n.stations) {
      let Pdc;
      if (s.control === 'p') Pdc = -scheduled.get(s.id);
      else if (s.control === 'droop') Pdc = -(scheduled.get(s.id) + s.k * (s.Vdcref - V.get(s.bus)));
      else Pdc = -(netInj(s.bus) - n.stations.filter((o) => o.bus === s.bus && o.control !== 'vdc').reduce((sum, o) => sum - pdcOf(o), 0));
      pdc.set(s.id, Pdc);
      const r = s.control === 'p' ? stationFromAc({ ...tech(s), Pac: s.Pref, Qac: s.Qref, Vac: vac.get(s.id) }) : stationFromDc({ ...tech(s), Pdc, Qac: s.Qref, Vac: vac.get(s.id) });
      if (!r.ok) return unsolvable(s, r, { Pdc });
      next.set(s.id, r.Pac);
    }
    function pdcOf(o) { return o.control === 'p' ? -scheduled.get(o.id) : -(scheduled.get(o.id) + o.k * (o.Vdcref - V.get(o.bus))); }
    // 4) fluxo CA com as estações como cargas
    acResult = solveLoadFlow(withStations((s) => next.get(s.id)), options.acOptions ?? {});
    if (!acResult.converged) return { converged: false, reason: 'ac-flow: ' + acResult.reason, diagnostics, iterations: it, ac: acResult };
    const vm = new Map(acResult.buses.map((b) => [b.id, abs(b.voltage)]));
    const nextVac = new Map(n.stations.map((s) => [s.id, vm.get(s.acBus) * base.get(s.acBus)]));
    const dP = Math.max(0, ...n.stations.map((s) => Math.abs((next.get(s.id) - (pac.get(s.id) ?? Infinity)) / Sbase)));
    const dV = Math.max(0, ...n.stations.map((s) => Math.abs(nextVac.get(s.id) - vac.get(s.id)) / base.get(s.acBus)));
    history.push(Math.max(dP, dV));
    pac = next; vac = nextVac; dcState = { V, pdc, dcInfo };
    if (dP <= tol && dV <= tol) { converged = true; reason = ''; break; }
  }
  if (!dcState) return { converged: false, reason, diagnostics, iterations: it - 1 };
  // resultado, com as grandezas finais
  const { V, pdc } = dcState;
  const branches = n.branches.map((r) => {
    if (!r.enabled) return { id: r.id, from: n.buses[r.f], to: n.buses[r.t], enabled: false, I: 0, Pfrom: 0, Pto: 0, loss: 0 };
    const I = (V.get(r.f) - V.get(r.t)) / r.R;
    return { id: r.id, from: n.buses[r.f], to: n.buses[r.t], I, Pfrom: V.get(r.f) * I, Pto: -V.get(r.t) * I, loss: r.R * I * I };
  });
  const st = n.stations.map((s) => {
    const r = stationFromAc({ ...tech(s), Pac: pac.get(s.id), Qac: s.Qref, Vac: vac.get(s.id), Vdc: V.get(s.bus) > 0 ? V.get(s.bus) : undefined });
    return { id: s.id, control: s.control, acBus: s.acBus, dcBus: s.dcBus, Pac: r.Pac, Qac: r.Qac, Pdc: pdc.get(s.id), Vac: vac.get(s.id), Vdc: V.get(s.bus), Idc: V.get(s.bus) > 0 ? pdc.get(s.id) / V.get(s.bus) : null,
      Ploss: r.Ploss, S: r.S, limit: r.limit, efficiency: r.efficiency };
  });
  const lineLoss = branches.reduce((sum, r) => sum + r.loss, 0);
  const balance = {
    stations: Math.max(0, ...st.map((s) => Math.abs(s.Pac + s.Pdc - s.Ploss))),       // W: o balanço de cada estação (P_ca + P_cc − P_perdas)
    dc: st.reduce((sum, s) => sum - s.Pdc, 0) - lineLoss,                             // W: o que as estações injetam na rede CC menos as perdas nos ramos CC
    dcLoss: lineLoss, stationLoss: st.reduce((sum, s) => sum + s.Ploss, 0),
  };
  const limits = st.filter((s) => s.limit).map((s) => ({ code: 'station-limit', station: s.id, S: s.S }));
  return { converged, reason, iterations: it > maxIter ? maxIter : it, history, diagnostics: [...diagnostics, ...limits], ac: acResult,
    dc: { buses: n.buses.map((id, i) => ({ id, V: V.get(i) })), branches, islands: dcState.dcInfo }, stations: st, balance };
}
