// Afundamento de tensão com carga ZIP no barramento de uma máquina síncrona (3 MW, rede de 500 MVA, duas linhas): EMT trifásica × RMS fasorial (3ª ordem), mesmo circuito, sem ajuste.
// A carga é o `cpl_ac3` com loadModel zip nos dois modos. ZIP=mistura (zp,ip,zq,iq) ou ZIP=pot (potência constante) para ver o quanto o ZIP pesa.
// Uso: ZIP=0.4,0.3,0.4,0.3 RF=0.5 TON=0.3 TDUR=0.2 node scripts/emt-vs-rms/zip-afundamento.mjs   (OUT=arquivo.json grava as curvas)
import {writeFileSync, mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {resolveComponents, runModel} from '../../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../../assets/js/editor/regions.js';
import {C, makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'md-')));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const W = 2 * Math.PI * 60, TON = +process.env.TON || 0.3, TDUR = +process.env.TDUR || 0.2, TSTOP = +process.env.TSTOP || 3, ZIPS = (process.env.ZIP || '0.4,0.3,0.4,0.3').split(',').map(Number), CASO = 'zip', DEG = 0, TDEG = 1e9, DT = +process.env.DT || 5e-5;
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: +process.env.B || 0};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const base = (exc) => [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), C('L', 'line', {...abc('s'), ...abc('x', '2')}, LINE),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, {...WF, ...exc}),
  C('L2', 'line', {...abc('x'), ...abc('y', '2')}, {...LINE, len: 3}),
  C('LD', 'cpl_ac3', abc('y'), {pqmode: 'pq', P: 1.5e6, Q: 0.6e6, Imax: 1e5, Vmin: 100, angle: 'int', Vn: 13800, loadModel: 'zip', V0: 13800 * Math.sqrt(2 / 3), zp: ZIPS[0], ip: ZIPS[1], zq: ZIPS[2], iq: ZIPS[3]}),
  C('F', 'fault', abc('y'), {control: 'time', faultType: 'abc', grounding: 'solid', Rf: +process.env.RF || 0.5, Rg: 0.01, t_on: TON, t_off: TON + TDUR})];
const model = (parts, simulation = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation, netlist: {components: parts}});
// atuadores: valor de regime (constante) + degrau relativo `rel` em TDEG, no campo (V) ou no eixo (N·m)
const act = (vf0, t0, rel) => [C('K1', 'constant', {y: 'vf0'}, {value: vf0}), C('K2', 'constant', {y: 'tq0'}, {value: t0}),
  C('D1', 'step', {y: 'dvf'}, {t0: TDEG, before: 0, after: CASO === 'campo' ? rel * vf0 : 0}), C('D2', 'step', {y: 'dtq'}, {t0: TDEG, before: 0, after: CASO === 'torque' ? rel * t0 : 0}),
  C('S1', 'sum', {u1: 'vf0', u2: 'dvf', y: 'vf'}, {signs: '++'}), C('S2', 'sum', {u1: 'tq0', u2: 'dtq', y: 'tq'}, {signs: '++'}),
  C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1}), C('SH', 'shaft_torque', {p: 'sh', u: 'tq'}, {gain: 1})];
const regionOf = (parts) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: ['EQ', 'L', 'G', 'L2', 'LD', 'F'], Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
const rmsRun = async (vf0, t0) => { const parts = [...base({flowPm: -3e6, flowExc: 'voltage', flowV: 13800}), ...act(vf0, t0, DEG)]; return solveRegionRms(await resolveComponents(model(parts), {}, {loader}), regionOf(parts), {tStop: TSTOP, step: 0.002, ...(process.env.ZVMIN ? {zipVmin: +process.env.ZVMIN} : {})}); };
let v = [1, 1], rms;   // o diagnóstico `rms-control-init-command` traz o valor de regime que o fluxo exige, um atuador por vez
for (let i = 0; i < 4; i++) { rms = await rmsRun(...v); const d = rms.diagnostics.find((q) => q.code === 'rms-control-init-command'); if (!d) break; v[d.component.includes('VC') || d.unit === 'V' ? 0 : 1] = d.expected; }
if (!rms.ok) { console.log('RMS falhou', JSON.stringify(rms.diagnostics).slice(0, 500)); process.exit(1); }
console.log(`RMS ok: Vf0 = ${v[0].toFixed(3)} V, T0 = ${v[1].toFixed(2)} N·m, caso ${CASO}, degrau relativo ${DEG}`);
const emtParts = [...base({}), ...act(v[0], v[1], DEG), ...PH.flatMap((k) => [C('V' + k, 'voltmeter', {p: 'x' + k, n: '0', v: 'v' + k}), C('P' + k, 'probe', {u: 'v' + k}, {name: 'v' + k}), C('W' + k, 'voltmeter', {p: 'y' + k, n: '0', v: 'w' + k}), C('Q' + k, 'probe', {u: 'w' + k}, {name: 'w' + k})])];
const emt = await runModel(model(emtParts, {tStop: TSTOP, dt: DT, decimation: 20, steadyStart: true}), {}, {loader});
console.log('EMT steadyStart', JSON.stringify(emt.stats?.steadyStart), 'sinais', Object.keys(emt.signals).filter((k) => k.startsWith('G.')).join(' '));
const wmS = W / WF.p, et = Array.from(emt.t), ew = Array.from(emt.signals['G.w']).map((w) => w / wmS - 1);
let acc = 0; const ed = et.map((t, i) => (i ? (acc += 0.5 * W * (ew[i] + ew[i - 1]) * (et[i] - et[i - 1])) : 0));   // ∫ ω₀·(ω/ωs − 1) dt (rad), como no `d_delta` da RMS
const rt = Array.from(rms.time), rs = Array.from(rms.signals['G.speed']);
let ar = 0; const rd = rt.map((t, i) => (i ? (ar += 0.5 * W * (rs[i] + rs[i - 1]) * (rt[i] - rt[i - 1])) : 0));
const T1 = 1 / 60, va = Array.from(emt.signals.va ?? []), vmag = et.map((t, i) => { let s = 0, n = 0; for (let j = i; j >= 0 && et[j] > t - T1; j--) { s += va[j] * va[j]; n++; } return n ? Math.sqrt(s / n) * Math.sqrt(3) : 0; });   // V de linha, valor eficaz de um ciclo
writeFileSync(process.env.OUT || 'degrau.json', JSON.stringify({caso: CASO, deg: DEG, rms: {t: rt, speed: rs, d_delta: rd, Vt: Array.from(rms.signals['G.Vt']), Pe: Array.from(rms.signals['G.Pe'])}, emt: {t: et, speed: ew, d_delta: ed, Vt: vmag, Te: Array.from(emt.signals['G.Te'])}}));
const at = (t, a, tt) => a[t.findIndex((x) => x >= tt)], pk = (t, a, t0, t1) => Math.max(...a.filter((_, i) => t[i] >= t0 && t[i] <= t1).map((x) => Math.abs(x)));
const wa = Array.from(emt.signals.wa ?? []), wmag = et.map((t, i) => { let s = 0, n = 0; for (let j = i; j >= 0 && et[j] > t - T1; j--) { s += wa[j] * wa[j]; n++; } return n ? Math.sqrt(s / n) * Math.sqrt(3) : 0; });
const keys = Object.keys(rms.signals), vk = keys.find((k) => /^L2\.a2\.V$|^L2\.a2$/.test(k)) ?? keys.find((k) => k.includes('L2') && k.endsWith('.V'));
console.log('chaves RMS', keys.filter((k) => /V$|Pload|Qload/.test(k)).join(' '));
const rV = Array.from(rms.signals[vk] ?? []), rVt = Array.from(rms.signals['G.Vt']), tf = TON + TDUR - 0.03, tp = TSTOP - 0.1, nom = 13800;
const row = (n, a, b) => console.log(`${n.padEnd(34)} RMS ${a.toFixed(4)}  EMT ${b.toFixed(4)}  dif ${(100 * (b - a) / Math.max(1e-9, Math.abs(a))).toFixed(2)} %`);
row('Vt máquina na falta (pu)', at(rt, rVt, tf) / nom, at(et, vmag, tf) / nom); row('V na carga na falta (pu)', at(rt, rV, tf) / nom, at(et, wmag, tf) / nom);
row('Vt máquina depois (pu)', at(rt, rVt, tp) / nom, at(et, vmag, tp) / nom); row('V na carga depois (pu)', at(rt, rV, tp) / nom, at(et, wmag, tp) / nom);
row('Δω máximo (pu × 1e-3)', 1e3 * pk(rt, rs, TON, TSTOP), 1e3 * pk(et, ew, TON, TSTOP)); row('Δδ máximo (rad)', pk(rt, rd, TON, TSTOP), pk(et, ed, TON, TSTOP));
