import test from 'node:test';
import assert from 'node:assert/strict';
import {findPassiveBranches, passiveBranchSlots} from '../assets/js/editor/routing-topology.js';

const r = (id, a, b, extra = {}) => ({id, type:'resistor', ports:{p:a,n:b}, ...extra});
const spice = (id, a, b, type = 'resistor') => ({id, type, ports:{a,b}});
const ids = groups => groups.map(g => ({ends:g.ends, branches:g.branches.map(b => b.map(s => s.id))}));

test('series and parallel with source at the endpoints (FastSim and Spice)', () => {
  const fs = [r('R1','a','m'),r('L1','m','n',{type:'inductor'}),r('C1','n','z',{type:'capacitor'}),r('R2','z','a'),r('V1','a','z',{type:'vdc'})];
  const sp = fs.map(c => ({...c, ports:{a:c.ports.p,b:c.ports.n}}));
  const expected = [{ends:['a','z'],branches:[['R1','L1','C1'],['R2']]}];
  for (const input of [fs, sp]) {
    const before = structuredClone(input);
    const result = findPassiveBranches(input);
    assert.deepEqual(ids(result), expected);
    assert.deepEqual(findPassiveBranches([...input].reverse()), result);
    assert.deepEqual(input, before);
    assert.equal(result[0].branches[1][0].fromPort, input === fs ? 'n' : 'b');
  }
});
test('parallel pair without an external source is still recognizable', () => {
  assert.deepEqual(ids(findPassiveBranches([r('R1','a','b'),r('R2','b','a')])), [{ends:['a','b'],branches:[['R1'],['R2']]}]);
});
test('reference, external tap, disabled or bypassed elements and invalid ports are boundaries', () => {
  const chain = [r('R1','a','m'),r('R2','m','z')];
  assert.deepEqual(ids(findPassiveBranches(chain)), [{ends:['a','z'],branches:[['R1','R2']]}]);
  assert.deepEqual(findPassiveBranches(chain,['m']), []);
  for (const tap of [r('M','m','q',{type:'voltmeter'}),r('R3','m','q',{disabled:true}),r('R3','m','q',{bypass:true}),r('R3','m','m'),r('R3','m',null)]) {
    assert.deepEqual(findPassiveBranches([...chain,tap]), []);
  }
  assert.deepEqual(findPassiveBranches([r('R1','a','m',{disabled:true}),chain[1]]), []);
  assert.deepEqual(findPassiveBranches([...chain,chain[0]]), []);
});
test('closed rings, self-loops and unrelated passives are not guessed', () => {
  assert.deepEqual(findPassiveBranches([r('R1','a','b'),r('R2','b','c'),r('R3','c','a')]), []);
  assert.deepEqual(findPassiveBranches([r('R1','a','a'),r('R2','b','c'),r('R3','d','e')]), []);
});
test('a tapped chain breaks into maximal local series paths, without grouping through the tap', () => {
  const input=[spice('R1','a','b'),spice('R2','b','c'),spice('R3','c','d'),spice('R4','d','e'),spice('R5','c','f')];
  assert.deepEqual(ids(findPassiveBranches(input)), [{ends:['a','c'],branches:[['R1','R2']]},{ends:['c','e'],branches:[['R3','R4']]}]);
});
test('slots align actual pin offsets, center short branches and do not change topology', () => {
  const group = findPassiveBranches([r('R1','a','m'),r('R2','m','z'),r('R3','a','z'),r('V','a','z',{type:'vdc'})])[0];
  const shape = s => ({rotation: s.id==='R2'?180:0, left:{x:-30,y:10},right:{x:30,y:10}});
  const slots = passiveBranchSlots(group,shape);
  assert.deepEqual(slots, [
    {id:'R1',x:130,y:90,rotation:0,mirror:false}, {id:'R2',x:250,y:90,rotation:180,mirror:false},
    {id:'R3',x:190,y:250,rotation:0,mirror:false}
  ]);
  assert.equal(passiveBranchSlots(group, s=>s.id==='R2'?null:shape(s)), null);
  assert.equal(passiveBranchSlots(group,shape,{grid:7}), null);
});
test('a component with an extra declared port is not a branch element, connected or not', () => {
  const chain = [r('R1','a','m'),r('R2','m','z')];
  assert.deepEqual(ids(findPassiveBranches(chain)), [{ends:['a','z'],branches:[['R1','R2']]}]);
  for (const sense of [null, 'q', undefined]) {
    const extra = [r('R1','a','m',{ports:{p:'a',n:'m',sense}}), chain[1]];
    assert.deepEqual(ids(findPassiveBranches(extra)), [], `third port ${String(sense)}`);
  }
});
