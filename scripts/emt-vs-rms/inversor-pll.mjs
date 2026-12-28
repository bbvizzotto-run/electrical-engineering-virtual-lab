// Inversor com PLL e controle de P e Q em malha fechada (exemplo do menu `inverter-pll-pq`, PR #809) contra a EMT trifásica no mesmo circuito, SEM ajuste de parâmetros.
// Os blocos de controle (PLL, malhas de P e Q, limite de corrente, comando) são OS MESMOS submodelos do exemplo, nos dois modos; o que muda é a planta:
//   RMS: `sep_shunt_current` + `sep_phasor_meter` (fasor da tensão em pu, referencial da rede);
//   EMT: três fontes de corrente comandadas com amperímetros, e Park a 60 Hz no lugar do medidor de fasor (vre = −vq/Vpk, vim = vd/Vpk; ire = −iq/Ipk, iim = id/Ipk).
// A síncrona do exemplo fica, com inércia enorme (a RMS exige uma máquina na região; assim ela não balança e a comparação é da planta elétrica e do controle).
// A EMT não parte em regime (o steadyStart recusa fonte comandada por controle): tensão de campo e ângulo inicial do rotor (a EMT aquece TOFF = 2 s antes dos eventos) são o ÚNICO ajuste, só da condição
// inicial (tensão da barra de 13,8 kV e o ângulo que o fluxo de potência da RMS dá), nunca de parâmetro do circuito ou do controle; as medidas só valem depois de a partida assentar.
// Uso: OUT=inv-pll.json node scripts/emt-vs-rms/inversor-pll.mjs   (EXEMPLO=arquivo.evlm para outro arquivo de submodelos)
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {createEvlmDocument} from '../../assets/js/evlm/edit.js';
import {resolveComponents, runModel} from '../../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../../assets/js/fastsim/sep-flow.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../../assets/js/editor/regions.js';
import {C, makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'ip-')));
const SRC = process.env.EXEMPLO || new URL('../../experiments/fast-sim/examples/inverter-pll-pq.evlm', import.meta.url);
const submodels = createEvlmDocument(readFileSync(SRC, 'utf8')).view.model.submodels;
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const W = 2 * Math.PI * 60, Sb = 10e6, Vb = 13800, TSTOP = (+process.env.TSTOP || 3) + (+process.env.TOFF || 4), DT = +process.env.DT || 5e-5, TOFF = +process.env.TOFF || 4, TF = 1.0 + TOFF + (+process.env.FSHIFT || 0);   // TOFF: aquecimento da EMT (o campo leva ~1 s para chegar ao regime); os eventos se deslocam igual nos dois modos
const Vpk = Math.sqrt(2 / 3) * Vb, Ipk = Math.sqrt(2) * Sb / (Math.sqrt(3) * Vb);   // bases de pico por fase
const CTRL = {Kppll: 60, Kipll: 1200, Kpp: 0.5, Kip: 8, Ilim: 1.2, Pref: 0.15, Qref0: 0.03, Qref1: +process.env.QREF1 || 0.06};
const model = (parts, simulation = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 'ip', simulation, submodels, netlist: {components: parts}});
const LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const MP = {Rs: 0.01, Ls: 0.012, Maf: 0.08, Rf: 4, Lf: 1, p: 2, Ld: 0.012, Lq: 0.010, J: +process.env.J || 1e8, B: 0};
const net = [C('F', 'fault', abc('m'), {control: 'time', faultType: 'abc', grounding: 'solid', Rf: +process.env.RF || 2, Rg: 0.01, Lf: 0, Lg: 0, t_on: TF, t_off: TF + 0.1}),
  C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: Vb, Scc: 300e6, xr: 8}), C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: 8}), C('L2', 'line', {...abc('m'), ...abc('q', '2')}, {...LINE, len: 5}),
  // capacitância da barra do inversor (20 µF, 14 % da base, nos dois modos; CB=0 tira): sem ela a fonte de corrente ideal fecha um corte só de indutâncias e o motor EMT dá a tensão errada
  // (scripts/emt-vs-rms/repro-fonte-corrente-indutor.mjs); com 5 µF a malha da EMT ainda não assenta
  ...(+(process.env.CB ?? 20e-6) > 0 ? [C('CB', 'capacitor3ph', abc('m'), {C: +(process.env.CB ?? 20e-6)})] : [])];
// controle: as mesmas redes nos dois modos (OPEN='ire,iim': malha aberta, comando constante em pu, para isolar a planta do controle)
const OPEN = process.env.OPEN?.split(',').map(Number);
const ctrl = (th0) => OPEN ? [C('K1', 'constant', {y: 'cire'}, {value: OPEN[0]}), C('K2', 'constant', {y: 'ciim'}, {value: OPEN[1]}), C('PRV', 'probe', {u: 'vmag'}, {name: 'V (pu)'}), C('PRP', 'probe', {u: 'pm'}, {name: 'P (pu)'}), C('PRQ', 'probe', {u: 'qm'}, {name: 'Q (pu)'})] : [C('PLLU', 'sub.pll_dq', {vre: 'vre', vim: 'vim', vmag: 'vmag', th: 'th', sinth: 'sinth', costh: 'costh'}, {Kp: CTRL.Kppll, Ki: CTRL.Kipll, th0}),
  C('PLOOP', 'sub.p_loop', {pm: 'pm', vmag: 'vmag', pref: 'pref', ip: 'ip'}, {Kp: CTRL.Kpp, Ki: CTRL.Kip, Ilim: CTRL.Ilim}),
  C('QLOOP', 'sub.q_loop', {qm: 'qm', vmag: 'vmag', qref: 'qref', iq: 'iq'}, {Kp: CTRL.Kpp, Ki: CTRL.Kip, Ilim: CTRL.Ilim}),
  C('LIM', 'sub.current_limit', {ip: 'ip', iq: 'iq', ips: 'ips', iqs: 'iqs'}, {Ilim: CTRL.Ilim}),
  C('CMD', 'sub.current_command', {cire: 'cire', ciim: 'ciim', sinth: 'sinth', costh: 'costh', ip: 'ips', iq: 'iqs'}),
  C('PREF', 'constant', {y: 'pref'}, {value: CTRL.Pref}), C('QREF', 'step', {y: 'qref'}, {t0: 0.4 + TOFF, before: CTRL.Qref0, after: CTRL.Qref1}),
  C('PRV', 'probe', {u: 'vmag'}, {name: 'V (pu)'}), C('PRP', 'probe', {u: 'pm'}, {name: 'P (pu)'}), C('PRQ', 'probe', {u: 'qm'}, {name: 'Q (pu)'}), C('PRT', 'probe', {u: 'th'}, {name: 'th'})];
// ---- RMS
const inv = [C('INV1', 'sep_shunt_current', {...abc('m'), ire: 'cire', iim: 'ciim', P: 'pm', Q: 'qm'}, {P0: +(process.env.P0 ?? 1.5e6), Q0: +(process.env.Q0 ?? 0.3e6)}), C('FM1', 'sep_phasor_meter', {...abc('m'), vre: 'vre', vim: 'vim', vmag: 'vmag', vang: 'vang'})];
const GR = C('G', 'wfsm', {...abc('q'), shaft: 'sh', f: 'fd', fn: '0'}, {...MP, flowPm: -3.2e6, flowExc: 'voltage', flowV: Vb});
const closers = [C('JG', 'inertia', {p: 'sh'}, {J: 0.001}), C('IF1', 'idc', {p: '0', n: 'fd'}, {I: 100})];   // só fecham os pinos da máquina na RMS
const rmsRun = async (th0) => solveRegionRms(await resolveComponents(model([...net, GR, ...inv, ...closers, ...ctrl(th0)]), {}, {loader}), regionOf(), {});
const regionOf = () => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: [...net, GR, ...inv, ...closers].map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: TSTOP, step: 0.001}}).region;
const flow = solveRegionFlow(await resolveComponents(model([...net, GR, ...inv, ...closers, ...ctrl(0)]), {}, {loader}), {...regionOf(), analysis: 'power-flow'});
const th0 = flow.buses.find((b) => b.id === 'F.a').angle * Math.PI / 180;   // th0 = ângulo da barra no fluxo de potência, como no exemplo
const rms = await rmsRun(th0);
if (!rms.ok) { console.log('RMS falhou', JSON.stringify(rms.diagnostics).slice(0, 900)); process.exit(1); }
const V0 = {re: rms.signals['FM1.vre'][0], im: rms.signals['FM1.vim'][0]};
console.log(`RMS ok: th0 = ${th0.toFixed(5)} rad, V = ${Math.hypot(V0.re, V0.im).toFixed(4)} pu, P = ${(rms.signals['INV1.P'][0] / 1e6).toFixed(3)} MW`);
// ---- EMT
const vabc = [...PH.flatMap((k) => ['g', 'q'].map((n) => C(`VM${n}${k}`, 'voltmeter', {p: n + k, n: '0', v: `v${n}${k}`}))), ...PH.map((k) => C('VM' + k, 'voltmeter', {p: 'm' + k, n: '0', v: 'v' + k}))];
// MF=1: o fasor medido na EMT passa por média de um ciclo (estimador de fasor); sem MF, Park instantâneo
const MF = process.env.MF === '1', RAW = MF ? 'raw_' : '';
const emtPlant = (If, theta0) => [...net, C('G', 'wfsm', {...abc('q'), shaft: 'sh', f: 'fd', fn: '0'}, {...MP, theta0, w0: W / MP.p}), C('VF1', 'vdc', {p: 'fd', n: '0'}, {V: If}),
  C('TQ', 'constant', {y: 'tq'}, {value: 3.2e6 / (W / MP.p)}), C('SH', 'shaft_torque', {p: 'sh', u: 'tq'}, {gain: 1}), ...vabc,
  ...PH.flatMap((k) => [C('IS' + k, 'icontrolled', {p: '0', n: 'x' + k, u: 'i' + k}, {gain: 1}), C('AM' + k, 'ammeter', {p: 'x' + k, n: 'm' + k, i: 'im' + k})]),
  // fasor da tensão em pu: Park a 60 Hz (θ = ωt) de va, vb, vc
  C('WT', 'ramp', {y: 'wt'}, {slope: W}), C('MV', 'mux', {u1: 'va', u2: 'vb', u3: 'vc', y: 'vabc'}, {n: 3}), C('PV', 'abc2dq', {abc: 'vabc', theta: 'wt', dq: 'vdq'}), C('DV', 'demux', {u: 'vdq', y1: 'vd', y2: 'vq'}, {n: 2}),
  C('GVR', 'gain', {u: 'vq', y: RAW + 'vre'}, {K: -1 / Vpk}), C('GVI', 'gain', {u: 'vd', y: RAW + 'vim'}, {K: 1 / Vpk}),
  C('M1', 'product', {u1: 'vre', u2: 'vre', y: 'vre2'}), C('M2', 'product', {u1: 'vim', u2: 'vim', y: 'vim2'}), C('S1', 'sum', {u1: 'vre2', u2: 'vim2', y: 'v2'}, {signs: '++'}), C('SQ', 'mathfn', {u: 'v2', y: 'vmag0'}, {fn: 'sqrt'}), C('SV', 'saturation', {u: 'vmag0', y: 'vmag'}, {lower: 0.05, upper: 10}),   // piso: o sensor vale 0 na primeira amostra e a PLL divide por |V|
 
  // corrente medida (amperímetros) em pu, mesma conta inversa; P e Q = V·conj(I)
  C('MI', 'mux', {u1: 'ima', u2: 'imb', u3: 'imc', y: 'iabc'}, {n: 3}), C('PI', 'abc2dq', {abc: 'iabc', theta: 'wt', dq: 'idq'}), C('DI', 'demux', {u: 'idq', y1: 'id', y2: 'iq_'}, {n: 2}),
  C('GIR', 'gain', {u: 'iq_', y: RAW + 'ire'}, {K: -1 / Ipk}), C('GII', 'gain', {u: 'id', y: RAW + 'iim'}, {K: 1 / Ipk}),
  ...(MF ? ['vre', 'vim', 'ire', 'iim'].map((k) => C('MF_' + k, 'rms_mean', {u: 'raw_' + k, mean: k}, {outputs: 'mean', method: 'fullcycle', f1: 60})) : []),
  C('P1', 'product', {u1: 'vre', u2: 'ire', y: 'p1'}), C('P2', 'product', {u1: 'vim', u2: 'iim', y: 'p2'}), C('PS', 'sum', {u1: 'p1', u2: 'p2', y: 'pm'}, {signs: '++'}),
  C('Q1', 'product', {u1: 'vim', u2: 'ire', y: 'q1'}), C('Q2', 'product', {u1: 'vre', u2: 'iim', y: 'q2'}), C('QS', 'sum', {u1: 'q1', u2: 'q2', y: 'qm'}, {signs: '+-'}),
  // comando (cire, ciim em pu) -> correntes de fase
  C('GCQ', 'gain', {u: 'cire', y: 'cq'}, {K: -Ipk}), C('GCD', 'gain', {u: 'ciim', y: 'cd'}, {K: Ipk}), C('MC', 'mux', {u1: 'cd', u2: 'cq', y: 'cdq'}, {n: 2}), C('IC', 'dq2abc', {dq: 'cdq', theta: 'wt', abc: 'cabc'}), C('DC', 'demux', {u: 'cabc', y1: 'ia', y2: 'ib', y3: 'ic'}, {n: 3}),
  ...['vre', 'vim', 'ire', 'iim', 'cire', 'ciim'].map((k) => C('PB_' + k, 'probe', {u: k}, {name: k})), ...ctrl(th0)];
const emtRun = (If, theta0, tStop, extra = {}) => runModel(model(emtPlant(If, theta0), {tStop, dt: DT, decimation: +process.env.DEC || 20, ...extra}), {}, {loader});
const tail = (r, k, t0) => { const i = r.t.findIndex((t) => t >= t0), n = r.t.length - i; return r.signals[k].slice(i).reduce((a, b) => a + b, 0) / n; };
const ph = (r) => ({re: tail(r, 'vre', 0.25), im: tail(r, 'vim', 0.25)});
// condição inicial da EMT: Newton (2×2, diferenças finitas) em (corrente de campo, ângulo inicial do rotor) até a tensão da barra coincidir com a do fluxo da RMS (vre, vim em pu)
const T0 = TOFF - 0.1, meas = async (x) => { const r = await emtRun(x[0], x[1], T0); return [tail(r, 'vre', T0 - 0.1), tail(r, 'vim', T0 - 0.1)]; };
let x = [+process.env.VF0 || 1491, +process.env.TH0 || -164.55], fx = await meas(x);
const errOf = (f) => Math.hypot(f[0] - V0.re, f[1] - V0.im);
if (process.env.FIX) { x = process.env.FIX.split(',').map(Number); fx = await meas(x); }
for (let it = 0; it < 14 && !process.env.FIX && errOf(fx) > 2e-4; it++) {
  console.log(`  partida ${it}: Vf = ${x[0].toFixed(2)} V, theta0 = ${x[1].toFixed(4)} rad, V = (${fx[0].toFixed(4)}, ${fx[1].toFixed(4)}), erro ${errOf(fx).toExponential(2)}`);
  const h = [2, 0.01], J = [];
  for (let k = 0; k < 2; k++) { const y = [...x]; y[k] += h[k]; const fy = await meas(y); J.push([(fy[0] - fx[0]) / h[k], (fy[1] - fx[1]) / h[k]]); }   // J[k] = coluna k
  const d = [V0.re - fx[0], V0.im - fx[1]], det = J[0][0] * J[1][1] - J[1][0] * J[0][1];
  const step = [(d[0] * J[1][1] - d[1] * J[1][0]) / det, (J[0][0] * d[1] - J[0][1] * d[0]) / det];
  for (let a = 1; a > 1e-3; a /= 2) { const y = [x[0] + a * step[0], x[1] + a * step[1]], fy = await meas(y); if (errOf(fy) < errOf(fx)) { x = y; fx = fy; break; } }   // passo amortecido
}
console.log(`  partida final: Vf = ${x[0].toFixed(2)} V, theta0 = ${x[1].toFixed(4)} rad, erro ${errOf(fx).toExponential(2)}`);
const r = await emtRun(x[0], x[1], TSTOP);
writeFileSync(process.env.OUT || 'inv-pll.json', JSON.stringify({th0, Vf: x[0], theta0: x[1], rms: {time: Array.from(rms.time), signals: Object.fromEntries(Object.entries(rms.signals).map(([k, v]) => [k, Array.from(v)]))}, emt: {t: Array.from(r.t), signals: Object.fromEntries(Object.entries(r.signals).filter(([k]) => process.env.ALL || !/^(VM[abc]|AM[abc])$/.test(k)).map(([k, v]) => [k, Array.from(v)]))}}));
