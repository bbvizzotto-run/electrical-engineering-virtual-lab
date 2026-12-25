// O fluxo de potência do exemplo IEEE 30 barras (cenário sem falta, com a GD padrão) contra o OpenDSS (dss-python 0.15.7, BSD-3), montado de forma independente a partir dos mesmos dados em pu
// (scripts/validacao-ieee30/ieee30-opendss.py). A saída do OpenDSS fica guardada em scripts/validacao-ieee30/dss_ieee30.json; o teste não roda o OpenDSS.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {curtoPorBarra, fluxoDoExemplo, tensoesPorBarra} from '../scripts/validacao-ieee30/ieee30-motor.mjs';
import {BUS} from '../scripts/lib/ieee30-data.mjs';

const todos = JSON.parse(readFileSync(new URL('../scripts/validacao-ieee30/dss_ieee30.json', import.meta.url), 'utf8'));

for (const [cenario, gd] of [['com_gd', true], ['sem_gd', false]]) {
  const dss = todos[cenario], rotulo = gd ? 'com a GD padrão (10 MW na barra 12 e 6 MW na 18)' : 'sem GD';
  let flow, motor;
  const carrega = async () => { if (!flow) { flow = await fluxoDoExemplo({gd}); motor = tensoesPorBarra(flow); } };

  test(`${rotulo}: as 30 barras do motor estão no OpenDSS, e a tensão e o ângulo de cada uma batem`, async () => {
    await carrega();
    assert.equal(dss.converged, true);
    assert.deepEqual(Object.keys(motor).map(Number).sort((a, b) => a - b), BUS.map((r) => r[0]), 'as 30 barras, por número');
    let dv = 0, da = 0;
    for (const [n, m] of Object.entries(motor)) {
      const o = dss.bus[n]; dv = Math.max(dv, Math.abs(m.pu - o.pu)); da = Math.max(da, Math.abs(m.angle - o.angle));
      assert.ok(Math.abs(o.pu - o.pu_b) < 1e-9 && Math.abs(o.pu - o.pu_c) < 1e-9, `barra ${n}: o OpenDSS está equilibrado`);
    }
    // o gerador PV do OpenDSS fecha a tensão com tolerância própria (1,0452 em vez de 1,045 na barra 2): daí os 3e-4 pu
    assert.ok(dv < 5e-4, `|ΔV| máx ${dv} pu`); assert.ok(da < 0.02, `|Δθ| máx ${da}°`);
  });

  test(`${rotulo}: as barras de tensão controlada ficam no valor pedido no motor e o OpenDSS chega perto`, async () => {
    await carrega();
    for (const [n, v] of [[1, 1.06], [2, 1.045], [5, 1.01], [8, 1.01], [11, 1.082], [13, 1.071]]) {
      assert.ok(Math.abs(motor[n].pu - v) < 1e-6, `barra ${n} no motor: ${motor[n].pu}`);
      assert.ok(Math.abs(dss.bus[n].pu - v) < 5e-4, `barra ${n} no OpenDSS: ${dss.bus[n].pu}`);
    }
  });

  test(`${rotulo}: a potência da fonte, as perdas e a potência reativa de cada máquina batem`, async () => {
    await carrega();
    const src = flow.elements.find((e) => e.id === 'EQ1').terminals[0], mw = (x) => Math.abs(x) / 1e6;
    assert.ok(Math.abs(mw(src.P) / (dss.slack.kW / 1e3) - 1) < 2e-3, `fonte ${mw(src.P)} MW × ${dss.slack.kW / 1e3} MW`);
    assert.ok(Math.abs(flow.totals.loss.P / 1e3 / dss.losses_kW - 1) < 5e-3, `perdas ${flow.totals.loss.P / 1e6} MW × ${dss.losses_kW / 1e3} MW`);
    for (const b of [2, 5, 8, 11, 13]) {
      const q = -flow.elements.find((e) => e.id === `GS${b}`).terminals[0].Q / 1e3, o = dss.generators[`g${b}`].kvar;
      assert.ok(Math.abs(q - o) < 0.02 * Math.abs(o) + 100, `Q de GS${b}: ${q} kvar × ${o} kvar`);   // a diferença vem do PV do OpenDSS (tensão até 3e-4 pu fora) e da Rs da máquina do exemplo
    }
  });
}

test('a corrente de curto-circuito trifásica franca de cada barra bate com o estudo de falta do OpenDSS (X\'d = 0,3 pu, GD aberta, fonte ideal)', async () => {
  const flow = await fluxoDoExemplo(), motor = curtoPorBarra(flow), dss = todos.com_gd.isc3;
  assert.deepEqual(Object.keys(motor).map(Number).sort((a, b) => a - b), BUS.map((r) => r[0]).filter((n) => n !== 1), 'as 29 barras com valor (a 1 é a fonte ideal)');
  let pior = 0;
  for (const [n, i] of Object.entries(motor)) { const e = Math.abs(i / dss[n] - 1); pior = Math.max(pior, e); assert.ok(e < 0.01, `barra ${n}: ${i} A × ${dss[n]} A do OpenDSS`); }
  // as diferenças (até 0,75 %, sempre com o motor abaixo) não tiveram a causa isolada; o tratamento da carga e da tensão pré-falta é diferente nos dois
  assert.ok(pior > 1e-4, 'as duas contas não são a mesma: a concordância é de dois cálculos independentes');
});
