// Recognition of non-isolated DC-DC converters by connectivity and function (editor/routing-topology.js) and the geometry of their ladder (editor/routing-converters.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {findDcDcConverters} from '../assets/js/editor/routing-topology.js';
import {planConverterLadder, ladderWires, converterRelations} from '../assets/js/editor/routing-converters.js';
import {FIX, withMeters, LCout, comp, renamed} from './helpers/dcdc-fixtures.mjs';

const find = (nl) => findDcDcConverters(nl, {references: ['0']});
const kindOf = (nl) => { const r = find(nl); return r.length ? `${r[0].kind}${r[0].synchronous ? '+sync' : ''}` : null; };

test('buck, boost, buck-boost and the synchronous variants are recognized by connectivity and polarity', () => {
  assert.equal(kindOf(FIX.buck()), 'buck');
  assert.equal(kindOf(FIX.buckSync()), 'buck+sync');
  assert.equal(kindOf(FIX.boost()), 'boost');
  assert.equal(kindOf(FIX.boostSync()), 'boost+sync');
  assert.equal(kindOf(FIX.buckBoost()), 'buck-boost');
});

test('names, ids and declaration order do not matter', () => {
  for (const [name, build] of Object.entries(FIX)) for (const seed of [1, 7, 42]) {
    assert.equal(kindOf(renamed(build(), seed)), kindOf(build()), `${name} #${seed}`);
  }
});

test('series meters, shunt meters, extra load branches and filters stay in the ladder', () => {
  const r = find(LCout(withMeters(FIX.buck())))[0];
  assert.equal(r.kind, 'buck');
  assert.deepEqual(r.chain.map((e) => e.role), ['switch', 'meter', 'inductor', 'inductor']);
  assert.equal(r.shunts[r.nets[3]].length, 2, 'C and the extra load branch of the first output stage');
  assert.equal(r.shunts[r.nets[4]].length, 2, 'C and the load of the second one');
  assert.deepEqual(r.taps.map((t) => t.type), ['voltmeter']);
  assert.ok(Object.values(r.shunts).flat().some((b) => b.length === 2 && b[0].role === 'resistor' && b[1].role === 'switch'), 'the two-part branch of the extra load');
  // a current meter inside the inductor branch of a buck-boost does not change its function
  assert.equal(kindOf(withMeters(FIX.buckBoost())), 'buck-boost');
  assert.equal(kindOf(FIX.buckBoostNI()), 'buck-boost-noninverting+sync');
  assert.equal(kindOf(withMeters(FIX.buckBoostNI())), 'buck-boost-noninverting+sync');
});

test('look-alikes are not recognized', () => {
  // diode the wrong way: the freewheel diode blocks instead of conducting
  const wrong = FIX.buck().map((c) => (c.id === 'Dx' ? {...c, ports: {a: 'sw', k: '0'}} : c));
  assert.equal(kindOf(wrong), null);
  // boost with the diode reversed
  assert.equal(kindOf(FIX.boost().map((c) => (c.id === 'Dx' ? {...c, ports: {a: 'out', k: 'sw'}} : c))), null);
  // two switches in series with no inductor: not a converter
  assert.equal(kindOf([comp('V', 'vdc', {p: 'a', n: '0'}), comp('S1', 'mosfet', {d: 'a', s: 'b', g: 'g1'}), comp('S2', 'mosfet', {d: 'b', s: 'c', g: 'g2'}), comp('R', 'resistor', {p: 'c', n: '0'})]), null);
  // a part that forks the chain, a second source or a transformer on the power nets
  assert.equal(kindOf([...FIX.buck(), comp('R9', 'resistor', {p: 'sw', n: 'elsewhere'}), comp('R8', 'resistor', {p: 'elsewhere', n: 'out'})]), null);
  assert.equal(kindOf([...FIX.buck(), comp('V2', 'vdc', {p: 'out', n: '0'})]), null);
  assert.equal(kindOf([...FIX.buck(), comp('T1', 'transformer', {p1: 'out', n1: '0', p2: 'a2', n2: '0'})]), null);
  // no reference, disabled part, no source
  assert.deepEqual(findDcDcConverters(FIX.buck(), {references: []}), []);
  assert.deepEqual(find(FIX.buck().map((c) => (c.id === 'Dx' ? {...c, disabled: true} : c))), []);
  assert.deepEqual(find(FIX.buck().filter((c) => c.id !== 'Vs')), []);
  // a half bridge is the business of findPowerBridges, not a buck
  assert.equal(kindOf([comp('V', 'vdc', {p: 'a', n: '0'}), comp('H', 'mosfet', {d: 'a', s: 'm', g: 'g1'}), comp('L', 'mosfet', {d: 'm', s: '0', g: 'g2'}), comp('R', 'resistor', {p: 'm', n: '0'})]), null);
});

// ---- geometry, with a toy symbol: horizontal parts 60 wide (pins at the ends), vertical ones 60 tall, a 20 x 20 voltmeter
const toy = {
  h: (id, l, r) => ({rotation: 0, mirror: false, left: {x: 0, y: 20}, right: {x: 60, y: 20}, box: {x0: 0, y0: 0, x1: 60, y1: 40}}),
  v: (id, t, b) => ({rotation: 90, mirror: false, top: {x: 20, y: 0}, bottom: {x: 20, y: 60}, box: {x0: 0, y0: 0, x1: 40, y1: 60}}),
  tap: () => ({rotation: 0, mirror: false, pin: {x: 20, y: 0}, box: {x0: 0, y0: 0, x1: 40, y1: 40}}),
};
test('the planner makes the ladder of the conventions: source left, chain in line, shunts below, return rail under them', () => {
  const conv = find(withMeters(FIX.buck()))[0];
  const plan = planConverterLadder(conv, toy, {grid: 10});
  assert.ok(plan);
  const ids = new Set([...conv.chain.map((e) => e.id), ...Object.values(conv.shunts).flat(2).map((p) => p.id), ...conv.taps.map((t) => t.id)]);
  assert.deepEqual([...plan.slots.keys()].sort(), [...ids].sort());
  const at = (id) => plan.slots.get(id);
  const kind = (id) => (conv.chain.some((e) => e.id === id) ? 'h' : conv.taps.some((t) => t.id === id) ? 'tap' : 'v');
  const pinAt = (id, port) => {
    const s = at(id), k = kind(id), sh = toy[k](id);
    const p = k === 'h' ? (conv.chain.find((e) => e.id === id).fromPort === port ? sh.left : sh.right) : k === 'tap' ? sh.pin
      : (Object.values(conv.shunts).flat().find((b) => b.some((q) => q.id === id)).find((q) => q.id === id).topPort === port ? sh.top : sh.bottom);
    return {x: s.x + p.x, y: s.y + p.y};
  };
  const boxOf = (id) => { const s = at(id), b = toy[kind(id)](id).box; return {x0: s.x + b.x0, y0: s.y + b.y0, x1: s.x + b.x1, y1: s.y + b.y1}; };
  const r = converterRelations(conv, pinAt, boxOf, []);
  assert.deepEqual(r.failed, [], JSON.stringify(r.results));
  const w = ladderWires(conv, pinAt);
  assert.ok(w.ret.lines.length >= 3 && w.ret.ground.y > w.ret.railY);
  for (const net of conv.nets) assert.ok(w.nets.get(net)?.length, `trunk of ${net}`);
  assert.equal(JSON.stringify(planConverterLadder(conv, toy, {grid: 10}).columns), JSON.stringify(plan.columns), 'deterministic');
  assert.equal(planConverterLadder(conv, {...toy, v: () => null}, {grid: 10}), null, 'a symbol that cannot be oriented: no partial placement');
});

test('relations fail on a drawing that is not a buck: flow reversed, shunt above the line', () => {
  const conv = find(FIX.buck())[0];
  const pins = new Map(), put = (id, port, x, y) => pins.set(`${id}.${port}`, {x, y});
  const [q, l] = conv.chain;
  put(q.id, q.fromPort, 100, 100); put(q.id, q.toPort, 160, 100);
  put(l.id, l.fromPort, 90, 100); put(l.id, l.toPort, 150, 100);   // flows backwards
  const branches = Object.values(conv.shunts).flat();
  branches.forEach((b, i) => { b.forEach((p) => { put(p.id, p.topPort, 100 + 40 * i, 60); put(p.id, p.bottomPort, 100 + 40 * i, 20); }); });
  const r = converterRelations(conv, (id, port) => pins.get(`${id}.${port}`), () => ({x0: 0, y0: 0, x1: 10, y1: 10}), []);
  assert.ok(r.failed.includes('flow-left-to-right') && r.failed.includes('shunts-vertical-below'));
});

test('negative: a return that is not the source\'s, a probe on the return or inside a branch, and a reference of another domain give no ladder', () => {
  const buck = FIX.buck();
  // the load returns to another reference net: the picture has two returns
  const twoReturns = buck.map((c) => (c.id === 'Rl' || c.type === 'resistor' ? {...c, ports: {...c.ports, ...(Object.entries(c.ports).find(([, n]) => n === '0') ? {[Object.entries(c.ports).find(([, n]) => n === '0')[0]]: 'gnd2'} : {})}} : c));
  assert.equal(findDcDcConverters(twoReturns, {references: ['0', 'gnd2']}).length, 0, 'branches that end on another reference are not clean');
  // a voltmeter whose probe pin sits on the return: no column to put it in
  assert.equal(findDcDcConverters([...buck, comp('Vr', 'voltmeter', {p: '0'}, {grounded: 1})], {references: ['0']}).length, 0);
  // a probe on a net inside a branch (a net with two parts) is not a tap of the chain either
  const inner = findDcDcConverters(withMeters(FIX.buck()), {references: ['0']})[0];
  assert.ok(inner && inner.taps.every((t) => inner.nets.includes(t.net)), 'taps are on nets of the chain only');
});

test('only the electrical reference is a return: with no electrical reference there is no recognition', () => {
  assert.equal(findDcDcConverters(FIX.buck(), {references: []}).length, 0);
  assert.equal(findDcDcConverters(FIX.buck(), {references: ['gnd_m']}).length, 0, 'a mechanical or thermal reference name is not the return of the source');
});
