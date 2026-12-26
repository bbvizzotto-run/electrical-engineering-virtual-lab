import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitLimit, formatLimits, parseLimits } from '../assets/js/lesson-limits.js';

test('Limites da aula: texto lido, escrito igual e recusado quando não é uma faixa', () => {
  const text = 'buffer=10:40:5 mean=0.5:8 length=:200 x-axis=-3: q=::2';
  assert.deepEqual(parseLimits(text), { buffer: { min: 10, max: 40, step: 5 }, mean: { min: 0.5, max: 8 }, length: { max: 200 }, 'x-axis': { min: -3 }, q: { step: 2 } });
  assert.equal(formatLimits(parseLimits(text)), text);
  for (const wrong of ['', ' ', 'buffer', 'buffer=', 'buffer=:', 'buffer=10', 'buffer=40:10', 'buffer=10:10', 'buffer=1:9:0', 'buffer=1:9:-1', 'buffer=1e3:2e3', 'buffer=1:NaN', 'Buffer=1:2',
    'a=1:2  b=1:2', 'a=1:2,b=1:2', 'a=1:2 a=3:4', 'a=1:2:1:1', 'a=1:2&setup=1', '__proto__=1:2']) assert.equal(parseLimits(wrong), null, wrong);
});

test('Limites da aula: o valor mais próximo dentro da faixa, com o passo contado do mínimo', () => {
  for (const [value, limit, expected] of [[5, [10, 40], 10], [50, [10, 40], 40], [17.3, [10, 40], 17.3], [17, [10, 40, 5], 15], [18, [10, 40, 5], 20], [99, [10, 43, 5], 40],
    [43, [10, 43, 5], 40], [0.3, [0.1, 1, 0.1], 0.3], [0.7, [0.1, 1, 0.1], 0.7], [1, [0.1, 1, 0.1], 1], [-1, [-3, 3, 2], -1]]) {
    const [min, max, step] = limit;
    assert.equal(fitLimit(value, { min, max, step }), expected, `${value} ${limit}`);
    assert.equal(fitLimit(expected, { min, max, step }), expected);
  }
});
