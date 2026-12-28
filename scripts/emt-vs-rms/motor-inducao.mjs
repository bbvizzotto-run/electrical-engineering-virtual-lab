// Motor de indução (380 V, 5 kW) ligado a uma rede de 2 MVA, com um afundamento de tensão por falta trifásica: EMT trifásica × RMS fasorial (3ª ordem), mesmo circuito, sem ajuste.
// A RMS parte do ponto do fluxo de potência e a EMT parte do regime (steadyStart); a carga mecânica é o torque da potência de referência na velocidade do ponto de partida.
// Uso: RF=0.05 TOFF=0.2 TDUR=0.1 node scripts/emt-vs-rms/motor-inducao.mjs   (OUT=arquivo.json grava as curvas)
import {writeFileSync, mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {resolveComponents, runModel} from '../../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../../assets/js/editor/regions.js';
import {C, makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'im-')));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const W = 2 * Math.PI * 60, TON = +process.env.TON || 0.2, TDUR = +process.env.TDUR || 0.1, TSTOP = +process.env.TSTOP || 2, DT = +process.env.DT || 5e-5, PM = +process.env.PM || 5000;
const IM = {Rs: 0.5, Rr: 0.4, Ls: 2e-3, Lr: 2e-3, Lm: 60e-3, p: 2, J: +process.env.J || 1, B: 0};
const net = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 380, Scc: 2e6, xr: 5, z0z1: 2}), C('L', 'line', {...abc('g'), ...abc('m', '2')}, {lineModel: 'series', len: 1, R1: 0.05, L1: 0.3e-3, R0: 0.15, L0: 1e-3}),
  C('F', 'fault', abc('m'), {control: 'time', faultType: 'abc', grounding: 'solid', Rf: +process.env.RF || 0.2, Rg: 0.01, t_on: TON, t_off: TON + TDUR})];
const model = (parts, simulation = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation, netlist: {components: parts}});
const rmsParts = [...net, C('M', 'induction_motor', {...abc('m'), shaft: 'sh'}, {...IM, flowPm: PM})];
const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: rmsParts.map((p) => p.id), Sbase: 1e5, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
const rms = solveRegionRms(await resolveComponents(model(rmsParts), {}, {loader}), region, {tStop: TSTOP, step: 0.001});
if (!rms.ok) { console.log('RMS falhou', JSON.stringify(rms.diagnostics).slice(0, 500)); process.exit(1); }
const wm0 = (W / IM.p) * (1 + rms.signals['M.speed'][0]), T = PM / wm0;   // torque de carga que o fluxo pede (a RMS segura Pm constante em potência)
const emtParts = [...net, C('M', 'induction_motor', {...abc('m'), shaft: 'sh'}, IM), C('TQ', 'constant', {y: 'tq'}, {value: -T}), C('SH', 'shaft_torque', {p: 'sh', u: 'tq'}, {gain: 1}),
  ...PH.map((k) => C('V' + k, 'voltmeter', {p: 'm' + k, n: '0', v: 'v' + k}))];
const emt = await runModel(model(emtParts, {tStop: TSTOP, dt: DT, decimation: 10, steadyStart: true}), {}, {loader});
console.log('RMS: velocidade inicial (pu−1)', rms.signals['M.speed'][0].toExponential(3), 'T de carga', T.toFixed(3), 'N·m | EMT sinais', Object.keys(emt.signals).filter((k) => k.startsWith('M.')).join(' '), 'steadyStart', JSON.stringify(emt.stats?.steadyStart));
const wmS = W / IM.p, ws = emt.signals['M.w'] ? Array.from(emt.signals['M.w']).map((w) => w / wmS - 1) : null;
const out = {rms: {t: Array.from(rms.time), speed: Array.from(rms.signals['M.speed']), Pe: Array.from(rms.signals['M.Pe']), Vt: Array.from(rms.signals['M.Vt'])}, emt: {t: Array.from(emt.t), speed: ws, Te: Array.from(emt.signals['M.Te'] ?? [])}};
writeFileSync(process.env.OUT || 'motor.json', JSON.stringify(out));
const at = (t, a, tt) => a[t.findIndex((x) => x >= tt)];
for (const tt of [0.1, TON + TDUR, TON + TDUR + 0.2, TON + TDUR + 0.6, TSTOP - 0.05]) console.log(`t=${tt.toFixed(2)}: velocidade (pu−1) RMS ${at(out.rms.t, out.rms.speed, tt).toExponential(3)} EMT ${at(out.emt.t, out.emt.speed, tt).toExponential(3)}`);
