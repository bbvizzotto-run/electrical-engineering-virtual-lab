// Fixtures with meters and sensors around a small circuit, as netlists of the FastSim text model (tests of the measurement of meter placement).
import {comp, modelOf} from './dcdc-fixtures.mjs';
export {modelOf};
const pr = (id, net) => comp(id, 'probe', {u: net});
export const METERS = {
  // series ammeters in the line and in a parallel branch, shunt voltmeters on the output and on the input side of the series ammeter
  seriesShunt: () => [comp('Vs', 'vdc', {p: 'in', n: '0'}, {V: 24}), comp('R1', 'resistor', {p: 'in', n: 'a'}, {R: 1}), comp('Am1', 'ammeter', {p: 'a', n: 'b'}),
    comp('L1', 'inductor', {p: 'b', n: 'c'}, {L: 1e-3}), comp('C1', 'capacitor', {p: 'c', n: '0'}, {C: 1e-4}), comp('Rl', 'resistor', {p: 'c', n: '0'}, {R: 10}),
    comp('R2', 'resistor', {p: 'c', n: 'd'}, {R: 20}), comp('Am2', 'ammeter', {p: 'd', n: '0'}),
    comp('Vm1', 'voltmeter', {p: 'c'}, {grounded: 1}), comp('Vm2', 'voltmeter', {p: 'a'}, {grounded: 1})],
  // a shaft driven by a torque, an inertia, a bearing, a speed meter and a torque meter, both in line on the shaft (a mechanical shaft takes two pins per node: the meters sit in the chain)
  shaft: () => [comp('K1', 'cmd_knob', {y: 'tq'}, {caption: 'T', min: 0, max: 1, step: 0.01, initial: 0.5}), comp('T1', 'shaft_torque', {p: 's1', p2: 's0', u: 'tq'}, {gain: 1}),
    comp('J1', 'inertia', {p: 's1b', p2: 's2'}, {J: 0.01}), comp('TM', 'torque_meter', {p: 's2', n: 's3', T: 'tm'}), comp('B1', 'bearing', {p: 's3'}, {B: 1e-3}),
    comp('B0', 'bearing', {p: 's0'}, {B: 1e-3}), comp('SM', 'speed_meter', {p: 's1', p2: 's1b', w: 'w1'}), pr('P1', 'w1'), pr('P2', 'tm')],
  // a heat source into a thermal capacitance through a resistance, a temperature sensor on the node and a heat-flow meter in series
  thermal: () => [comp('K1', 'cmd_knob', {y: 'q'}, {caption: 'Q', min: 0, max: 10, step: 0.1, initial: 5}), comp('H1', 'heat_source', {p: 'h1', u: 'q'}, {gain: 1}),
    comp('RT1', 'thermal_resistor', {p: 'h1', n: 'h2'}, {R: 0.5}), comp('HM', 'heat_meter', {p: 'h2', n: 'h3', q: 'hq'}), comp('CT1', 'thermal_capacitor', {p: 'h3'}, {C: 20}),
    comp('RT2', 'thermal_resistor', {p: 'h3', n: 'h4'}, {R: 1}), comp('AM', 'ambient', {p: 'h4'}, {T: 25}), comp('TS', 'temp_sensor', {p: 'h3', T: 'tt'}), pr('P1', 'tt'), pr('P2', 'hq')],
};
