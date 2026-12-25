// Dados do IEEE 30 barras como o exemplo os usa (MATPOWER, despacho do artigo, GD nas barras 12 e 18), em JSON na saída padrão, para o script do OpenDSS (ieee30-opendss.py).
// Os dados das barras, geradores e ramos vêm de scripts/lib/ieee30-data.mjs (case_ieee30 do MATPOWER); o despacho e a GD, de scripts/lib/ieee30-example.mjs. Nada é convertido aqui: o OpenDSS monta a rede a partir destes números em pu.
import {BUS, GEN, BR, SBASE} from '../lib/ieee30-data.mjs';
import {DISPATCH, VBUS} from '../lib/ieee30-example.mjs';
const GD = {12: 10, 18: 6};   // MW, os padrões P_gd12 e P_gd18 do exemplo
console.log(JSON.stringify({sbaseMVA: SBASE / 1e6, kv: Object.fromEntries(BUS.map((r) => [r[0], VBUS(r[0]) / 1e3])), bus: BUS, gen: GEN.map((r) => [r[0], DISPATCH[r[0]] ?? r[1], r[2], r[3], r[4], r[5]]), branch: BR, gd: GD}));
