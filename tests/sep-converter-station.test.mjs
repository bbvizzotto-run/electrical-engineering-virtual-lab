// HVDC, fatia 3: balanço em regime permanente da estação VSC. Referências analíticas independentes (fórmula fechada das perdas e solução da equação quadrática do caso Q = 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import {stationFromAc, stationFromDc, STATION_TECHNOLOGIES} from '../assets/js/power-systems/converter-station.js';

const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-12), `${msg}: ${a} vs ${b}`);
const ST = {technology: 'mmc', Vac: 400e3, Smax: 1.2e9, loss: {a: 2e6, b: 800, c: 0.05}};   // a em W, b em V, c em ohm

test('retificação: P_ca + P_cc = P_perdas com a fórmula fechada das perdas, e a corrente CC entra negativa (a estação entrega à rede CC)', () => {
  const r = stationFromAc({...ST, Pac: 1e9, Qac: 3e8, Vdc: 640e3});
  const S = Math.hypot(1e9, 3e8), I = S / (Math.sqrt(3) * 400e3), Ploss = 2e6 + 800 * I + 0.05 * I * I;
  near(r.S, S, 1e-14); near(r.Iac, I, 1e-14); near(r.Ploss, Ploss, 1e-14);
  near(r.Pac + r.Pdc, r.Ploss, 1e-14, 'balanço');
  assert.ok(r.Pdc < 0 && r.Idc < 0 && r.Ploss > 0);
  near(r.Idc, r.Pdc / 640e3, 1e-14);
  near(r.efficiency, (1e9 - Ploss) / 1e9, 1e-14);
  assert.equal(r.limit, false);
});
test('inversão: P_ca < 0 e P_cc > 0; a eficiência é a razão entre a potência entregue ao CA e a recebida do CC', () => {
  const r = stationFromAc({...ST, Pac: -9.5e8, Qac: 0});
  assert.ok(r.Pdc > 0 && r.Pdc > 9.5e8, 'a rede CC entrega mais do que sai no CA');
  near(r.Pac + r.Pdc, r.Ploss, 1e-14);
  near(r.efficiency, 9.5e8 / r.Pdc, 1e-14);
});
test('do lado CC: a solução devolve o P_ca que fecha o balanço e a ida e volta CA→CC→CA reproduz o ponto', () => {
  for (const [Pac, Qac] of [[1e9, 0], [1e9, 4e8], [-8e8, -2e8], [0, 5e8], [1e8, 0]]) {
    const fwd = stationFromAc({...ST, Pac, Qac}), back = stationFromDc({...ST, Pdc: fwd.Pdc, Qac});
    assert.equal(back.ok, true, `${Pac},${Qac}`);
    assert.ok(Math.abs(back.Pac - Pac) <= 1e-9 * 1e9, `Pac ${Pac},${Qac}: ${back.Pac}`);   // tolerância absoluta de 1e-9 da potência de referência (1 GW)
    near(back.Pac + back.Pdc, back.Ploss, 1e-12, 'balanço');
  }
});
test('caso Q = 0 com solução quadrática fechada: P_ca = (−B + √(B² − 4AC))/(2A) em função de P_cc', () => {
  const Pdc = -9.9e8, k = 1 / (Math.sqrt(3) * ST.Vac), {a, b, c} = ST.loss;
  // P + Pdc = a + b·k·P + c·k²·P² (P > 0): c k² P² + (b k − 1) P + (a − Pdc) = 0
  const A = c * k * k, B = b * k - 1, Cc = a - Pdc, P = (-B - Math.sqrt(B * B - 4 * A * Cc)) / (2 * A);
  near(stationFromDc({...ST, Pdc}).Pac, P, 1e-9);
});
test('limite de capacidade: |S| > S_max marca `limit` sem esconder o resultado; Q puro paga perdas e exige P_cc', () => {
  assert.equal(stationFromAc({...ST, Pac: 1.1e9, Qac: 6e8}).limit, true);
  const q = stationFromAc({...ST, Pac: 0, Qac: 5e8});
  assert.ok(q.Ploss > 0 && q.Pdc > 0, 'compensação reativa pura toma as perdas da rede CC');
  assert.equal(q.efficiency, null);
});
test('LCC não é suportado e as entradas inválidas são recusadas com código; nada é inferido', () => {
  assert.deepEqual(STATION_TECHNOLOGIES, ['vsc-2l', 'mmc']);
  const code = (o) => stationFromAc({...ST, Pac: 1e8, ...o}).code;
  assert.equal(code({technology: 'lcc'}), 'station-technology-unsupported');
  assert.equal(code({technology: 'x'}), 'station-technology-invalid');
  assert.equal(code({Vac: 0}), 'station-voltage-invalid');
  assert.equal(code({Smax: -1}), 'station-capacity-invalid');
  assert.equal(code({loss: {a: 0, b: 0}}), 'station-loss-invalid');
  assert.equal(code({loss: {a: -1, b: 0, c: 0}}), 'station-loss-invalid');
  assert.equal(code({Pac: NaN}), 'station-power-invalid');
  assert.equal(code({Vdc: 0}), 'station-dc-voltage-invalid');
  assert.equal(stationFromDc({...ST, Pdc: 'x'}).code, 'station-power-invalid');
  assert.equal(stationFromDc({...ST, technology: 'lcc', Pdc: 1}).code, 'station-technology-unsupported');
});
test('sem perdas, o balanço é P_ca = −P_cc exato e a eficiência é 1', () => {
  const r = stationFromAc({...ST, loss: {a: 0, b: 0, c: 0}, Pac: 7e8, Qac: 1e8, Vdc: 320e3});
  assert.deepEqual([r.Ploss, r.Pdc, r.efficiency], [0, -7e8, 1]);
  near(stationFromDc({...ST, loss: {a: 0, b: 0, c: 0}, Pdc: -7e8, Qac: 1e8}).Pac, 7e8, 1e-9);
});

test('rendimento só existe com transferência entre lados de sinais opostos; os dois lados alimentando as perdas dão null (nos dois sentidos da API)', () => {
  const a = stationFromAc({...ST, Pac: 1e6, Qac: 0});
  assert.ok(a.Pdc > 0 && a.Pac > 0);   // os dois lados alimentam as perdas
  assert.equal(a.efficiency, null);
  const b = stationFromDc({...ST, Pdc: a.Pdc, Qac: 0});
  assert.equal(b.ok, true); near(b.Pac, 1e6, 1e-6); assert.equal(b.efficiency, null);
  // potência útil nula: Pac = Ploss(0) + ... → Pdc = 0 (toda a entrada CA vira perda): rendimento 0, não negativo
  const z = stationFromDc({...ST, Pdc: 0, Qac: 0});
  assert.equal(z.ok, true);
  assert.ok(Math.abs(z.Pdc) < 1e-3 && z.Pac > 0);
  assert.ok(z.efficiency === null || (z.efficiency >= 0 && z.efficiency < 1e-9), `ef=${z.efficiency}`);
});

test('inverso no ramo crescente: com V_ca baixa, o P_cc do cálculo direto volta ao mesmo P_ca (CA→CC→CA), e sem raiz real o erro é o de balanço', () => {
  // o caso da revisão: os coeficientes dos outros testes com V_ca = 4 kV; dP_perdas/dP_ca = 0,136 no ponto, abaixo de 1
  const base = {technology: 'vsc-2l', Vac: 4e3, Smax: 1.2e9, loss: {a: 2e6, b: 800, c: 0.05}};
  const ac = stationFromAc({...base, Pac: 10e6, Qac: 0});
  assert.equal(ac.ok, true);
  assert.ok(Math.abs(ac.Ploss - 3.258867e6) < 1, `${ac.Ploss}`);
  const dc = stationFromDc({...base, Pdc: ac.Pdc, Qac: 0});
  assert.equal(dc.ok, true, JSON.stringify(dc));
  assert.ok(Math.abs(dc.Pac - 10e6) < 1e-3 * 10e6 * 1e-3, `${dc.Pac}`);
  // a outra raiz (além do máximo de f) dá o mesmo P_cc, com perdas muito maiores; o inverso fica com a de menor corrente
  const k = 1 / (Math.sqrt(3) * base.Vac), c = base.loss.c * k * k, b = base.loss.b * k;
  const other = (1 - b + Math.sqrt((1 - b) ** 2 - 4 * c * (base.loss.a - ac.Pdc))) / (2 * c);   // c·k²·P² − (1 − b·k)·P + (a − P_cc) = 0, para P > 0 e Q = 0
  const far = stationFromAc({...base, Pac: other, Qac: 0});
  assert.ok(Math.abs(far.Pdc - ac.Pdc) < 1e-6 * Math.abs(far.Ploss), 'two roots with the same Pdc');
  assert.ok(far.Iac > dc.Iac * 10);
  // ausência real de solução: o que entra não cobre as perdas mínimas
  const none = stationFromDc({...base, Pdc: -2e9, Qac: 0});
  assert.deepEqual(none, {ok: false, code: 'station-balance-unsolvable'});
  // com Q grande e V_ca baixa também: ida e volta em vários pontos do ramo crescente
  for (const Pac of [-50e6, -5e6, 0, 5e6, 50e6]) {
    const d = stationFromAc({...base, Pac, Qac: 20e6});
    const back = stationFromDc({...base, Pdc: d.Pdc, Qac: 20e6});
    assert.equal(back.ok, true, `${Pac}`);
    assert.ok(Math.abs(back.Pac - Pac) <= 1e-6 * Math.max(1, Math.abs(Pac)), `${Pac} → ${back.Pac}`);
  }
});

test('raiz única no máximo de f: bico de |P| (Q = 0, b·k ≥ 1), platô (c = 0, b·k = 1) e tangência suave; ausência com margem continua recusada', () => {
  // bico: a raiz exata é P_ca = 0, I = 0, perdas = a
  const kink = stationFromDc({technology: 'vsc-2l', Vac: 400, Smax: 1e6, loss: {a: 100, b: 800, c: 0}, Pdc: 100, Qac: 0});
  assert.equal(kink.ok, true, JSON.stringify(kink));
  assert.equal(kink.Pac, 0); assert.equal(kink.Iac, 0); assert.equal(kink.Ploss, 100);
  // platô: c = 0 e b·k = 1 (b = √3·V_ca); para P_ca ≥ 0, f = P_cc − a: com P_cc = a, todo P_ca ≥ 0 equilibra, e o de menor corrente é 0
  const Vp = 1000, plateau = stationFromDc({technology: 'vsc-2l', Vac: Vp, Smax: 1e6, loss: {a: 50, b: Math.sqrt(3) * Vp, c: 0}, Pdc: 50, Qac: 0});
  assert.equal(plateau.ok, true, JSON.stringify(plateau));
  assert.equal(plateau.Pac, 0);
  // tangência suave: com os coeficientes dos testes e V_ca = 1 kV, P* = (1 − b·k)/(2c·k²); o P_cc do cálculo direto em P* volta a P*
  const loss = {a: 2e6, b: 800, c: 0.05}, base = {technology: 'vsc-2l', Smax: 1.2e9, loss};
  const tangent = (Vac) => { const k = 1 / (Math.sqrt(3) * Vac); return (1 - loss.b * k) / (2 * loss.c * k * k); };
  const P1 = tangent(1000), d1 = stationFromAc({...base, Vac: 1000, Pac: P1, Qac: 0});
  assert.ok(Math.abs(P1 - 16.143593539448977e6) < 1e-3);
  const r1 = stationFromDc({...base, Vac: 1000, Pdc: d1.Pdc, Qac: 0});
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.ok(Math.abs(r1.Pac - P1) <= 1e-9 * P1, `${r1.Pac}`);
  // a varredura da revisão: 91 tensões de 1 a 10 kV, cada tangência gerada pelo cálculo direto volta
  for (let i = 0; i <= 90; i++) {
    const Vac = 1000 + 100 * i, P = tangent(Vac), d = stationFromAc({...base, Vac, Pac: P, Qac: 0});
    const r = stationFromDc({...base, Vac, Pdc: d.Pdc, Qac: 0});
    assert.equal(r.ok, true, `${Vac} V`);
    assert.ok(Math.abs(r.Pac - P) <= 1e-6 * P, `${Vac} V: ${r.Pac} vs ${P}`);
  }
  // ausência real: um pouco abaixo da tangência (1e-6 relativo), recusa; e no bico com P_cc menor que a
  assert.deepEqual(stationFromDc({...base, Vac: 1000, Pdc: d1.Pdc - 1e-6 * Math.abs(d1.Ploss), Qac: 0}), {ok: false, code: 'station-balance-unsolvable'});
  assert.deepEqual(stationFromDc({technology: 'vsc-2l', Vac: 400, Smax: 1e6, loss: {a: 100, b: 800, c: 0}, Pdc: 99, Qac: 0}), {ok: false, code: 'station-balance-unsolvable'});
  // com Q ≠ 0 o máximo é achado por bissecção: a tangência também volta
  const Q = 5e6, Ps = (() => { let lo = 0, hi = 1e9; const k = 1 / (Math.sqrt(3) * 1000), df = (P) => 1 - loss.b * k * P / Math.hypot(P, Q) - 2 * loss.c * k * k * P; for (let i = 0; i < 300; i++) { const m = (lo + hi) / 2; (df(m) > 0 ? (lo = m) : (hi = m)); } return (lo + hi) / 2; })();
  const dq = stationFromAc({...base, Vac: 1000, Pac: Ps, Qac: Q}), rq = stationFromDc({...base, Vac: 1000, Pdc: dq.Pdc, Qac: Q});
  assert.equal(rq.ok, true, JSON.stringify(rq));
  assert.ok(Math.abs(rq.Pac - Ps) <= 1e-4 * Ps, `${rq.Pac} vs ${Ps}`);
});

test('perda só linear (c = 0) com Q ≠ 0: b·k = 1 em forma fechada, sem raiz finita quando P_cc ≤ a; b·k > 1 com máximo |Q|/√((b·k)² − 1); b·k < 1 sem máximo', () => {
  const Vac = 1000, Qac = 1e4, a = 50, b1 = Math.sqrt(3) * Vac, base = {technology: 'vsc-2l', Vac, Smax: 1e6, Qac};
  // o caso da revisão: d = P_cc − a = 100 W e √(P² + Q²) − P = d, logo P = (Q² − d²)/(2d) = 499950 W, dentro da capacidade
  const r = stationFromDc({...base, loss: {a, b: b1, c: 0}, Pdc: 150});
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(Math.abs(r.Pac - 499950) <= 1e-6 * 499950, `${r.Pac}`);
  assert.ok(Math.abs(r.Pdc - 150) <= 1e-6, `${r.Pdc}`);
  assert.equal(r.limit, false);
  // P_cc = a ou P_cc < a: a raiz estaria no infinito ou não existe
  for (const Pdc of [50, 40]) assert.deepEqual(stationFromDc({...base, loss: {a, b: b1, c: 0}, Pdc}), {ok: false, code: 'station-balance-unsolvable'}, `${Pdc}`);
  // vizinhança do limite: b·k um pouco acima e um pouco abaixo de 1, com ida e volta a partir do cálculo direto
  // (com b·k > 1 o ponto fica no ramo crescente, antes do máximo |Q|/√((b·k)² − 1): além dele o inverso devolve, de propósito, a raiz de menor corrente)
  for (const s of [1 - 1e-6, 1 + 1e-6, 1 - 1e-3, 1 + 1e-3]) {
    const loss = {a, b: b1 * s, c: 0}, Pac = s > 1 ? Math.min(4e5, 0.5 * Qac / Math.sqrt(s * s - 1)) : 4e5, d = stationFromAc({...base, loss, Pac});
    const back = stationFromDc({...base, loss, Pdc: d.Pdc});
    assert.equal(back.ok, true, `b·k = ${s}`);
    assert.ok(Math.abs(back.Pac - Pac) <= 1e-4 * Pac, `b·k = ${s}: ${back.Pac}`);
    assert.ok(Math.abs(back.Pdc - d.Pdc) <= 1e-6 * Math.max(1, Math.abs(d.Pdc), back.Ploss), `b·k = ${s}: Pdc`);
  }
  // b·k > 1: o máximo é |Q|/√((b·k)² − 1); a tangência volta a ele, e um pouco abaixo dela não há raiz
  const loss2 = {a, b: 2 * b1, c: 0}, top = Qac / Math.sqrt(3), dt = stationFromAc({...base, loss: loss2, Pac: top});
  const rt = stationFromDc({...base, loss: loss2, Pdc: dt.Pdc});
  assert.equal(rt.ok, true, JSON.stringify(rt));
  assert.ok(Math.abs(rt.Pac - top) <= 1e-6 * top, `${rt.Pac} vs ${top}`);
  assert.deepEqual(stationFromDc({...base, loss: loss2, Pdc: dt.Pdc - 1e-3 * Math.abs(dt.Ploss)}), {ok: false, code: 'station-balance-unsolvable'});
  // b·k < 1: f sempre crescente, sempre uma raiz
  const loss3 = {a, b: 0.5 * b1, c: 0}, d3 = stationFromAc({...base, loss: loss3, Pac: 7e5}), r3 = stationFromDc({...base, loss: loss3, Pdc: d3.Pdc});
  assert.equal(r3.ok, true);
  assert.ok(Math.abs(r3.Pac - 7e5) <= 1e-6 * 7e5, `${r3.Pac}`);
});
