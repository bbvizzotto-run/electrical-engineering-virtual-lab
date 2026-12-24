// A API do motor RMS recusa duas fontes comandadas na mesma barra (cada uma tomaria a injeção inteira do fluxo como partida); vários medidores na barra são aceitos.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateRms} from '../assets/js/power-systems/rms-simulation.js';
const z = (re, im = 0) => ({re, im});
const network = {buses: [{id: 'grid', type: 'slack', voltage: z(1)}, {id: 'gen', type: 'pv', p: 0.5, vm: 1.02}, {id: 'load', type: 'pq', p: -0.3, q: -0.1}], branches: [{id: 'line', from: 'grid', to: 'load', z: z(0.01, 0.1)}, {id: 'l2', from: 'load', to: 'gen', z: z(0, 0.2)}]};
const opts = (inverters) => ({machines: [{id: 'G', bus: 'gen', x: 0.25, H: 3, rating: 0.5, D: 0}], inverters, tStop: 0.05, maxStep: 0.01});
test('duas fontes na mesma barra: erro claro; corrente + tensão também; um medidor a mais é aceito', () => {
  const a = {id: 'A', bus: 'load', kind: 'current'}, b = {id: 'B', bus: 'load', kind: 'current'}, v = {id: 'V', bus: 'load', kind: 'voltage', z: z(0.01, 0.1)};
  assert.throws(() => simulateRms(network, opts([a, b])), /same bus/);
  assert.throws(() => simulateRms(network, opts([a, v])), /same bus/);
  assert.throws(() => simulateRms(network, opts([v, a])), /same bus/);
  assert.doesNotThrow(() => simulateRms(network, opts([a, {id: 'M1', bus: 'load', kind: 'meter'}, {id: 'M2', bus: 'load', kind: 'meter'}])));
});
