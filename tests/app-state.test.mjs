import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {STATE_LIMIT, appStateHash, readAppState} from '../assets/js/app-state.js';
import * as entropy from '../simulators/digital-communications/entropy-coding/model.js';
import * as streaming from '../simulators/digital-communications/adaptive-streaming/model.js';
import * as dct from '../simulators/signal-processing/image-compression-dct/model.js';

const app = (id, model, extra = {}) => ({id, version: 1, check: model.checkState, extra, presets: model.presets});
const apps = [
  app('entropy-coding', entropy),
  app('adaptive-streaming', streaming, {show: ['throughput', 'bola']}),
  app('image-compression-dct', dct, {block: {bx: 31, by: 0}}),
];
const [text, stream, image] = apps;
const hashOf = (target, state) => appStateHash({...target, read: () => state});
/** An address written by hand, with any content. */
const forged = content => `#lecture-state=1.${deflateRawSync(typeof content === 'string' ? content : JSON.stringify(content)).toString('base64url')}`;
const refused = (target, hash, code = 'STATE_INVALID') => assert.rejects(readAppState(target, hash), {code}, hash.slice(0, 90));

test('Estado no endereço: cada experimento dos três aplicativos volta igual', async () => {
  for (const target of apps) for (const [preset, input] of Object.entries(target.presets)) {
    const state = {...input, ...target.extra, preset};
    const hash = await hashOf(target, state);
    assert.match(hash, /^#lecture-state=1\.[A-Za-z0-9_-]+$/);
    assert.ok(hash.length < 300, `${target.id} ${preset}: ${hash.length}`);
    assert.deepEqual(await readAppState(target, hash), state);
  }
});

test('Estado no endereço: os valores vão como foram digitados, sem o que não é do estado', async () => {
  const typed = {mode: 'memoryless', symbols: ['A', 'é', '😀'], probabilities: [5, 3, 0.1], length: 1000, seed: 9, preset: 'dyadic'};
  assert.deepEqual(await readAppState(text, await hashOf(text, typed)), typed);
  assert.deepEqual(await readAppState(text, await hashOf(text, {...typed, preset: 'constructor', other: 1})), {...typed, preset: ''});
  assert.deepEqual(entropy.checkState({mode: 'text', text: 'a\n"<b>', seed: 1}), {mode: 'text', text: 'a\n"<b>', preset: ''});
  const custom = {image: 'custom', table: 'jpeg', quality: 40, preset: ''};
  assert.deepEqual(await readAppState(image, await hashOf(image, {...custom, block: {bx: 60, by: 60}})), custom);
});

test('Estado no endereço: o maior estado aceito por cada aplicativo cabe', async () => {
  const random = (n, first, size) => Array.from({length: n}, (_, i) => String.fromCodePoint(first + (Math.imul(i + 1, 2654435761) >>> 0) % size)).join('');
  for (const long of [random(2000, 0x4e00, 20000), random(2000, 0x1f300, 700), 'ação '.repeat(400)]) {
    const state = {mode: 'text', text: long, preset: 'text'};
    const hash = await hashOf(text, state);
    assert.ok(hash.length > 20 && hash.length <= STATE_LIMIT + 15, String(hash.length));
    assert.deepEqual(await readAppState(text, hash), state);
  }
  // A state that does not fit gives no fragment, and never one that is cut.
  const any = {id: 'any', version: 1, check: state => state};
  assert.equal(await hashOf(any, {text: random(8000, 0x4e00, 20000)}), '');
});

test('Estado no endereço: sem estado, nada muda; de outra versão ou malformado, é recusado', async () => {
  for (const hash of ['', '#', '#main', '#c=abc', '#lecture-stat=1.x']) assert.equal(await readAppState(text, hash), null);
  const good = {app: 'entropy-coding', version: 1, state: {mode: 'text', text: 'abc'}};
  assert.equal((await readAppState(text, forged(good))).text, 'abc');
  await refused(text, forged({...good, version: 2}), 'STATE_VERSION');
  await refused(text, forged(good).replace('=1.', '=2.'), 'STATE_VERSION');
  for (const content of [{...good, app: 'adaptive-streaming'}, {...good, version: '1'}, {...good, version: undefined}, {...good, state: null}, {...good, state: 'x'}, {app: good.app, version: 1}, [], null, 7, '{', '']) {
    await refused(text, forged(content));
  }
  for (const hash of ['#lecture-state=', '#lecture-state=1.', '#lecture-state=1.%%%', '#lecture-state=1.AAAA', '#lecture-state=abc', forged(good).slice(0, -6), `#lecture-state=1.${'A'.repeat(STATE_LIMIT)}`]) await refused(text, hash);
  // A few characters that unpack to many megabytes.
  const bomb = forged(`{"app":"entropy-coding","version":1,"state":{"mode":"text","text":"${'a'.repeat(4e6)}"}}`);
  assert.ok(bomb.length < STATE_LIMIT);
  await refused(text, bomb);
});

test('Estado no endereço: valores fora do que o aplicativo aceita são recusados', async () => {
  const send = (target, state) => refused(target, forged({app: target.id, version: 1, state}));
  const memoryless = {...entropy.presets.dyadic};
  for (const state of [{mode: 'text', text: ''}, {mode: 'text', text: 'a'.repeat(2001)}, {mode: 'text', text: 3}, {mode: 'x"]'}, {...memoryless, symbols: ['A', 'A', 'B', 'C']},
    {...memoryless, probabilities: [1, 1, 1, null]}, {...memoryless, length: 9}, {...memoryless, seed: 1.5}, {...memoryless, symbols: 'ABCD'}]) await send(text, state);
  const drop = {...streaming.presets.drop, show: []};
  for (const change of [{trace: 'drop"]'}, {ladder: 'toString'}, {meanMbps: '3'}, {bufferMax: 7}, {segmentDuration: 3}, {show: undefined}, {show: 'bba'}]) await send(stream, {...drop, ...change});
  assert.deepEqual(streaming.checkState({...drop, show: ['x', 'bola', 'bba']}).show, ['bba', 'bola']);
  const typical = {...dct.presets.typical, block: {bx: 1, by: 2}};
  for (const change of [{image: 'x'}, {image: undefined}, {quality: 0}, {quality: 50.5}, {quality: '50'}, {table: 'x'}, {block: undefined}, {block: {bx: 32, by: 0}}, {block: {bx: -1, by: 0}}]) await send(image, {...typical, ...change});
});
