// Medida do comparador de trajetórias (scripts/validation/fastsim-expm-trajectories.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deviation, ZERO } from '../scripts/validation/fastsim-expm-trajectories.mjs';

const rec = (sig, t) => { const s = Object.fromEntries(Object.entries(sig).map(([k, v]) => [k, Float64Array.from(v)])); return { t: Float64Array.from(t ?? Object.values(s)[0].map((_, i) => i * 1e-3)), sig: s }; };
const dev = (a, b) => deviation(rec(a), rec(b));
const near = (x, y) => assert.ok(Math.abs(x - y) <= 1e-14 * Math.max(1, Math.abs(y)), `${x} ${y}`);

test('desvio relativo: pior sinal, igual em qualquer escala, sem transbordar', () => {
  assert.deepEqual(dev({ x: [1, 2] }, { x: [1, 2] }), { max: 0, name: '', absolute: { max: 0, name: '' } });
  const d = dev({ x: [1.1, 2.2], y: [3, 4] }, { x: [1, 2], y: [3, 5] });
  near(d.max, Math.sqrt(1 / 34)); assert.equal(d.name, 'y');
  for (const k of [1e-6, 1, 1e200, 8e307]) near(dev({ x: [2 * k, 2 * k] }, { x: [k, k] }).max, 1);
  near(dev({ x: [-1.7e308, 1.7e308] }, { x: [1.7e308, -1.7e308] }).max, 2);   // a diferença não cabe em um double
});

test('referência quase nula: erro absoluto à parte, nunca desvio zero', () => {
  assert.deepEqual(dev({ x: [1, 1] }, { x: [0, 0] }), { max: 0, name: '', absolute: { max: 1, name: 'x' } });
  const d = dev({ x: [1.5, 1.5], z: [3e-10, 3e-10] }, { x: [1, 1], z: [1e-10, 1e-10] });
  near(d.max, 0.5); assert.equal(d.name, 'x'); near(d.absolute.max * 1e10, 2); assert.equal(d.absolute.name, 'z');
  assert.equal(dev({ x: [2 * ZERO] }, { x: [1.01 * ZERO] }).name, 'x');
  assert.deepEqual(dev({ x: [0, 0] }, { x: [0, 0] }).absolute, { max: 0, name: '' });
});

test('recusas: grades, sinais e valores não finitos', () => {
  const b = rec({ x: [1, 2, 3] }, [0, 1, 2]);
  assert.throws(() => deviation(rec({ x: [1, 2] }, [0, 1]), b), /grades de tempo com 2 e 3/);
  assert.throws(() => deviation(rec({ x: [1, 2, 3] }, [0, 1.001, 2]), b), /diferentes no ponto 1/);
  assert.doesNotThrow(() => deviation(rec({ x: [1, 2, 3] }, [0, 1 + 1e-15, 2]), b));
  assert.throws(() => deviation(rec({ x: [1, 2, 3] }, [0, NaN, 2]), b), /tempo: valor não finito/);
  for (const v of [NaN, Infinity]) { assert.throws(() => deviation(rec({ x: [1, v, 3] }, [0, 1, 2]), b), /sinal x: valor não finito no ponto 1/); assert.throws(() => deviation(b, rec({ x: [1, 2, v] }, [0, 1, 2])), /ponto 2/); }
  assert.throws(() => deviation(rec({ y: [1, 2, 3] }, [0, 1, 2]), b), /sinal y: ausente/);
  const disc = (times) => ({ ...rec({ x: [1, 2, 3] }, [0, 1, 2]), sig: { x: Float64Array.of(1, 2, 3), d: Float64Array.of(4, 5) }, times: times && { d: Float64Array.from(times) } });   // sinal discreto, com os seus instantes
  assert.equal(deviation(disc([0, 2]), disc([0, 2])).max, 0);
  assert.throws(() => deviation(disc([0, 1.5]), disc([0, 2])), /diferentes no ponto 1.*\(d\)/);
  assert.throws(() => deviation(disc(null), disc([0, 2])), /sinal d: gravação/);
  assert.throws(() => deviation(rec({}, [0, 1, 2]), b), /sinal x: gravação/);
});
