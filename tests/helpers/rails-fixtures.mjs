// Fixtures of the busbar / rail / common-return plan (docs/BARRAMENTOS-PLANO.md, stage B0). Data only: no recognition code exists yet (stage B1).
// POSITIVE: circuits whose drawing is measured by tests/editor-rails-baseline.test.mjs. NEGATIVE: circuits whose rails the recognition of stage B1 must NOT
// classify wrongly; each declares what it must report, by net name, in `expect`:
//   rails       nets that are rails (B1: refined from the first draft of B0, a source gives evidence for its two terminals) (a local rail needs no reference to ground: the two rails of a floating H bridge are both recognized);
//   unknown     nets whose function is ambiguous: reported as `unknown`, never guessed from names;
//   notGroupable  groups of nets that must NOT be merged into one common return/reference (independent networks, islands, isolated sides).
import {readFileSync} from 'node:fs';
import {evlmView} from '../../assets/js/evlm/fastsim-view.js';
import {exampleText} from './fastsim-examples.mjs';
import {FIX, comp, modelOf} from './dcdc-fixtures.mjs';

const fromExample = (file) => () => (file.endsWith('.json') ? JSON.parse(readFileSync(new URL(`../../experiments/fast-sim/examples/${file}`, import.meta.url), 'utf8')) : evlmView(exampleText(file), {lang: 'en'}).model);

/** One PWM per gate net, all fed by one knob: a drive that leaves no gate dangling. */
const drive = (...gates) => [...gates.map((g, i) => comp(`PW${i}`, 'pwm', {m: 'duty', g}, {carrier: 'triangle', f: 50000})), comp('K9', 'cmd_knob', {y: 'duty'}, {caption: 'D', min: 0.1, max: 0.9, step: 0.01, initial: 0.5})];
const leg = (k, top, bottom, mid) => [comp(`S${k}h`, 'mosfet', {d: top, s: mid, g: `g${k}h`}), comp(`S${k}l`, 'mosfet', {d: mid, s: bottom, g: `g${k}l`})];
/** Three-phase two-level inverter from discrete switches (the library `inverter_2l` expands to the same bridge), RL star load; the DC rails are `dcp` and `0`. */
const inverter2L = () => [comp('Vs', 'vdc', {p: 'dcp', n: '0'}, {V: 400}), ...['a', 'b', 'c'].flatMap((ph, i) => [...leg(i, 'dcp', '0', ph), comp(`R${ph}`, 'resistor', {p: ph, n: 'star'}, {R: 5}), comp(`L${ph}`, 'inductor', {p: ph, n: ph}, {L: 1e-3})]).filter((c) => c.type !== 'inductor'), ...drive(...[0, 1, 2].flatMap((k) => [`g${k}h`, `g${k}l`]))];
/** Three-level NPC from discrete parts: two sources in series give the midpoint `o`; each leg has four switches and two clamping diodes to `o`. */
const inverterNPC = () => [comp('V1', 'vdc', {p: 'dcp', n: 'o'}, {V: 200}), comp('V2', 'vdc', {p: 'o', n: 'dcn'}, {V: 200}),
  ...['a', 'b', 'c'].flatMap((ph, i) => [comp(`S${i}1`, 'mosfet', {d: 'dcp', s: `n${i}u`, g: `g${i}1`}), comp(`S${i}2`, 'mosfet', {d: `n${i}u`, s: ph, g: `g${i}2`}),
    comp(`S${i}3`, 'mosfet', {d: ph, s: `n${i}d`, g: `g${i}3`}), comp(`S${i}4`, 'mosfet', {d: `n${i}d`, s: 'dcn', g: `g${i}4`}),
    comp(`Du${i}`, 'diode', {a: 'o', k: `n${i}u`}), comp(`Dd${i}`, 'diode', {a: `n${i}d`, k: 'o'}), comp(`R${ph}`, 'resistor', {p: ph, n: 'star'}, {R: 5})]),
  ...drive(...[0, 1, 2].flatMap((k) => [1, 2, 3, 4].map((j) => `g${k}${j}`)))];
const roles = {  // role expected from B1 (`supply`, `return`, `reference`, `unknown`; `/negative` polarity), by net; `pending` is what a later stage will add
  buck: {in: 'supply/positive', 0: 'reference', out: 'supply/positive', sw: 'unknown'}, buckSync: {in: 'supply/positive', 0: 'reference', out: 'supply/positive', sw: 'unknown'},
  boost: {in: 'supply/positive', 0: 'reference', out: 'supply/positive', sw: 'unknown'}, boostSync: {in: 'supply/positive', 0: 'reference', out: 'supply/positive', sw: 'unknown'},
  buckBoost: {in: 'supply/positive', 0: 'reference', out: 'supply/negative', sw: 'unknown'}, buckBoostNI: {in: 'supply/positive', 0: 'reference', out: 'supply/positive'},
};
/** Positive FastSim fixtures: `build()` returns a model (netlist-only for the converters, with a stored drawing for the examples). `roles`: what B1 must report by net. */
export const POSITIVE = [
  ...Object.entries({buck: FIX.buck, buckSync: FIX.buckSync, boost: FIX.boost, boostSync: FIX.boostSync, buckBoost: FIX.buckBoost, buckBoostNI: FIX.buckBoostNI}).map(([id, f]) => ({id: `dcdc-${id}`, kind: 'dc-dc', build: () => modelOf(f()), roles: roles[id]})),
  {id: 'inverter-2l', kind: 'three-phase', build: () => modelOf(inverter2L()), roles: {dcp: 'supply/positive', 0: 'reference', a: 'unknown', b: 'unknown', c: 'unknown'}, pending: {a: 'phase (B3)', b: 'phase (B3)', c: 'phase (B3)', star: 'neutral (B3)'}},
  {id: 'inverter-npc', kind: 'three-phase', build: () => modelOf(inverterNPC()), roles: {dcp: 'supply/positive', dcn: 'return', o: 'unknown'}, pending: {o: 'midpoint (B3): two sources in series give conflicting evidence today'}},
  {id: 'buck-live', kind: 'dc-dc', build: fromExample('buck-live.evlm')},
  {id: 'dab-battery', kind: 'bridge', build: fromExample('dab-battery.json')},
  {id: 'inverter-motor', kind: 'three-phase', build: fromExample('inverter-motor.json')},
  {id: 'rectifier-12-pulse', kind: 'three-phase', build: fromExample('rectifier-12-pulse.json')},
  {id: 'distribution-feeder', kind: 'sep', build: fromExample('distribution-feeder.evlm')},
];
/** Spice examples (the sharing of the heuristic between the editors is an explicit goal); text from experiments/circuit-editor/examples.js. */
export const SPICE_POSITIVE = ['rectifier', 'zener-regulator', 'switch', 'transformer'];
/** PENDING (B1 adapter): the Spice netlist uses other terminal names and types (`V`, `R`, `D`...); role expectations for Spice rails come with that adapter. */
export const SPICE_ROLES_PENDING = 'B1 adapter for the Spice terminals';

const load = (extra = []) => [comp('Cx', 'capacitor', {p: 'out', n: '0'}, {C: 1e-4}), comp('Rx', 'resistor', {p: 'out', n: '0'}, {R: 20}), ...extra];
/** Negative and ambiguous fixtures (netlists of the FastSim text model). */
export const NEGATIVE = [
  {id: 'floating-h-bridge', why: 'floating source: the two DC rails are local rails and need no ground', build: () => [
    comp('Vs', 'vdc', {p: 'dcp', n: 'dcn'}, {V: 48}),
    comp('S1', 'mosfet', {d: 'dcp', s: 'a', g: 'g1'}), comp('S2', 'mosfet', {d: 'a', s: 'dcn', g: 'g2'}),
    comp('S3', 'mosfet', {d: 'dcp', s: 'b', g: 'g3'}), comp('S4', 'mosfet', {d: 'b', s: 'dcn', g: 'g4'}),
    comp('Rl', 'resistor', {p: 'a', n: 'b'}, {R: 5}), ...drive('g1', 'g2', 'g3', 'g4')],
   expect: {rails: ['dcp', 'dcn'], unknown: ['a', 'b'], notGroupable: []}},
  {id: 'isolated-converter', why: 'a transformer separates two networks: neither side gives a common return to the other', build: () => [
    comp('Vs', 'vdc', {p: 'in', n: '0'}, {V: 48}),
    comp('Sx', 'mosfet', {d: 'in', s: 'sw', g: 'gx'}), comp('Dx', 'diode', {a: '0', k: 'sw'}),
    comp('T1', 'transformer', {p1: 'sw', n1: '0', p2: 'sec', n2: 'secg'}),
    comp('Do', 'diode', {a: 'sec', k: 'out'}), comp('Cx', 'capacitor', {p: 'out', n: 'secg'}, {C: 1e-4}), comp('Rx', 'resistor', {p: 'out', n: 'secg'}, {R: 20}), ...drive('gx')],
   expect: {rails: ['in', '0'], unknown: ['sw', 'sec', 'out', 'secg'], notGroupable: [['0', 'secg']]}},
  {id: 'dual-supply', why: 'two sources feed one load through diodes (OR-ing): the sources do not share a rail identity', build: () => [
    comp('V1', 'vdc', {p: 'in1', n: '0'}, {V: 12}), comp('V2', 'vdc', {p: 'in2', n: '0'}, {V: 12}),
    comp('D1', 'diode', {a: 'in1', k: 'out'}), comp('D2', 'diode', {a: 'in2', k: 'out'}), ...load()],
   expect: {rails: ['0', 'in1', 'in2'], unknown: ['out'], notGroupable: [['in1', 'in2']]}},
  {id: 'switched-node', why: 'a high-degree node (three power pins) that is a switched node, not a DC rail', build: () => [
    comp('Vs', 'vdc', {p: 'in', n: '0'}, {V: 48}),
    comp('Sh', 'mosfet', {d: 'in', s: 'sw', g: 'gh'}), comp('Sl', 'mosfet', {d: 'sw', s: '0', g: 'gl'}),
    comp('Lx', 'inductor', {p: 'sw', n: 'out'}, {L: 1e-4}), ...load(drive('gh', 'gl'))],
   expect: {rails: ['in', '0', 'out'], unknown: ['sw'], notGroupable: [], notRails: ['sw']}},
  {id: 'filter-node', why: 'a node shared by a filter inductor, capacitor and branch: degree 3, not a bus', build: () => [
    comp('Vs', 'vdc', {p: 'in', n: '0'}, {V: 24}), comp('L1', 'inductor', {p: 'in', n: 'mid'}, {L: 1e-3}),
    comp('C1', 'capacitor', {p: 'mid', n: '0'}, {C: 1e-5}), comp('L2', 'inductor', {p: 'mid', n: 'out'}, {L: 1e-4}), ...load()],
   expect: {rails: ['in', '0'], unknown: ['mid', 'out'], notGroupable: [], notRails: ['mid']}},
  {id: 'distinct-islands', why: 'two independent circuits with distinct references: no common return', build: () => [
    comp('V1', 'vdc', {p: 'a1', n: 'g1'}, {V: 12}), comp('R1', 'resistor', {p: 'a1', n: 'g1'}, {R: 10}),
    comp('V2', 'vdc', {p: 'a2', n: 'g2'}, {V: 24}), comp('R2', 'resistor', {p: 'a2', n: 'g2'}, {R: 10})],
   expect: {rails: ['a1', 'g1', 'a2', 'g2'], unknown: [], notGroupable: [['g1', 'g2'], ['a1', 'a2']]}},
  {id: 'no-ground', why: 'no reference net at all: the return may float, so it is reported unknown', build: () => [
    comp('Vs', 'vdc', {p: 'p', n: 'n'}, {V: 12}), comp('R1', 'resistor', {p: 'p', n: 'x'}, {R: 10}), comp('R2', 'resistor', {p: 'x', n: 'n'}, {R: 10})],
   expect: {rails: ['p', 'n'], unknown: ['x'], notGroupable: []}},
];
