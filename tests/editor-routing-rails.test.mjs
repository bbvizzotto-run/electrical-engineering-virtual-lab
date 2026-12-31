// Recognition of rails, returns and references by connectivity and function (editor/routing-rails.js, stage B1 of docs/BARRAMENTOS-PLANO.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeRails} from '../assets/js/editor/routing-rails.js';
import {FIX, comp} from './helpers/dcdc-fixtures.mjs';
import {NEGATIVE} from './helpers/rails-fixtures.mjs';

const refs = {references: ['0']};
const role = (r, n) => `${r.nets[n].role}${r.nets[n].polarity ? `/${r.nets[n].polarity}` : ''}`;

test('a two-pin rail is a rail when the evidence says so: buck and boost inputs have only two power pins', () => {
  for (const k of ['buck', 'boost']) {
    const r = analyzeRails(FIX[k](), refs);
    assert.equal(role(r, 'in'), 'supply/positive', k);
    assert.equal(r.nets.in.pins.length, 2, `${k}: ${r.nets.in.pins}`);
    assert.equal(role(r, '0'), 'reference', k);
    assert.equal(role(r, 'out'), 'supply/positive', k);
    assert.equal(r.nets.sw.role, 'unknown', `${k}: the switched node is not a rail`);
  }
});

test('polarity comes from the evidence, not from the position: the inverting buck-boost output is negative', () => {
  const r = analyzeRails(FIX.buckBoost(), refs);
  assert.equal(role(r, 'in'), 'supply/positive');
  assert.equal(role(r, 'out'), 'supply/negative');
  assert.equal(r.nets.sw.role, 'unknown');
  assert.equal(role(analyzeRails(FIX.buckBoostNI(), refs), 'out'), 'supply/positive');
});

test('a return may float: without a declared reference it is a return, not a reference', () => {
  const r = analyzeRails(FIX.buck(), {});
  assert.equal(r.nets['0'].role, 'return');
  assert.equal(r.nets.in.role, 'supply');
});

test('every negative and ambiguous fixture reports what it declares: rails, unknown, never grouped, never a rail', () => {
  for (const f of NEGATIVE) {
    const r = analyzeRails(f.build(), refs), e = f.expect;
    assert.deepEqual([...r.rails].sort(), [...e.rails].sort(), `${f.id} rails`);
    assert.deepEqual([...r.unknown].sort(), [...e.unknown].sort(), `${f.id} unknown`);
    for (const [a, b] of e.notGroupable) assert.equal(r.canGroup(a, b), false, `${f.id}: ${a} and ${b} must not be grouped`);
    for (const n of e.notRails ?? []) assert.equal(r.nets[n].role, 'unknown', `${f.id}: ${n}`);
  }
});

test('a local rail needs no ground: the two rails of a floating H bridge are recognized, their midpoints are not guessed', () => {
  const r = analyzeRails(NEGATIVE.find((f) => f.id === 'floating-h-bridge').build(), refs);
  assert.equal(role(r, 'dcp'), 'supply/positive');
  assert.equal(r.nets.dcn.role, 'return');
  assert.equal(r.nets.a.role, 'unknown'); assert.equal(r.nets.b.role, 'unknown');
  assert.ok(r.nets.dcp.evidence.some((x) => x.startsWith('bridge-link')) && r.nets.dcp.evidence.some((x) => x.startsWith('dc-source')));
});

test('a bridge gives its DC link even with no source declared', () => {
  const h = NEGATIVE.find((f) => f.id === 'floating-h-bridge').build().filter((c) => c.type !== 'vdc');
  const r = analyzeRails(h, {});
  assert.equal(role(r, 'dcp'), 'supply/positive'); assert.equal(r.nets.dcn.role, 'return');
});

test('conflicting evidence stays unknown with the reasons: a series stack of sources', () => {
  const r = analyzeRails([comp('V1', 'vdc', {p: 'm', n: '0'}), comp('V2', 'vdc', {p: 'top', n: 'm'}), comp('R', 'resistor', {p: 'top', n: '0'})], refs);
  assert.equal(r.nets.m.role, 'unknown');
  assert.deepEqual(r.nets.m.evidence, ['dc-source:V1', 'dc-source:V2']);
});

test('islands: a transformer does not join the nets of its two sides, and nothing is grouped across islands', () => {
  const r = analyzeRails(NEGATIVE.find((f) => f.id === 'isolated-converter').build(), refs);
  assert.notEqual(r.nets['0'].island, r.nets.secg.island);
  assert.equal(r.canGroup('0', 'secg'), false);
  assert.equal(r.canGroup('0', '0'), true);
  assert.equal(r.canGroup('in', 'in'), true);
  const buck = analyzeRails(FIX.buck(), refs);
  assert.equal(buck.canGroup('in', 'out'), false, 'two supplies are not one rail');
  assert.equal(buck.canGroup('0', '0'), true);
});

// invariance: a renaming and a permutation of components, checked by correspondence of terminals, not by literal ids
function permuted(components, seed) {
  let s = seed >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const idMap = new Map(components.map((c, i) => [c.id, `X${(i * 7 + seed) % 97}_${i}`])), netMap = new Map();
  const net = (n) => (n === '0' ? n : (netMap.has(n) ? netMap.get(n) : (netMap.set(n, `n${seed}_${netMap.size}`), netMap.get(n))));
  const out = components.map((c) => ({...c, id: idMap.get(c.id), ports: Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, net(String(n))]))}));
  return {out: out.map((c) => [rnd(), c]).sort((a, b) => a[0] - b[0]).map(([, c]) => c), idMap};
}
test('renaming and permuting components changes nothing, compared by correspondence of terminals', () => {
  const cases = [...Object.entries(FIX).map(([k, f]) => [k, f()]), ...NEGATIVE.map((f) => [f.id, f.build()])];
  for (const [name, nl] of cases) for (const seed of [1, 7, 42]) {
    const a = analyzeRails(nl, refs), {out, idMap} = permuted(nl, seed), b = analyzeRails(out, refs);
    const byPins = new Map(Object.entries(b.nets).map(([n, x]) => [x.pins.join('|'), x]));
    for (const [n, x] of Object.entries(a.nets)) {
      const mapped = x.pins.map((p) => { const [id, port] = p.split('.'); return `${idMap.get(id)}.${port}`; }).sort().join('|'), y = byPins.get(mapped);
      assert.ok(y, `${name} #${seed}: net ${n} has no counterpart`);
      assert.deepEqual([y.role, y.polarity, y.evidence.map((e) => e.replace(/:.*/, ''))], [x.role, x.polarity, x.evidence.map((e) => e.replace(/:.*/, ''))], `${name} #${seed} ${n}`);
    }
    assert.equal(b.rails.length, a.rails.length, `${name} #${seed}`);
  }
});

test('output is deterministic and sorted; invalid input is refused without throwing', () => {
  const a = JSON.stringify(analyzeRails(FIX.buckBoostNI(), refs).nets), b = JSON.stringify(analyzeRails(FIX.buckBoostNI(), refs).nets);
  assert.equal(a, b);
  assert.deepEqual(Object.keys(analyzeRails(FIX.buck(), refs).nets), [...Object.keys(analyzeRails(FIX.buck(), refs).nets)].sort());
  const bad = analyzeRails([comp('A', 'resistor', {p: 'x', n: 'y'}), comp('A', 'resistor', {p: 'x', n: 'y'})], refs);
  assert.ok(bad.refusals.length && bad.rails.length === 0);
  assert.equal(analyzeRails([], refs).rails.length, 0);
});

test('disabled and bypassed parts give no evidence, and a source with an open or shorted terminal gives none', () => {
  assert.equal(analyzeRails([{...comp('V', 'vdc', {p: 'a', n: '0'}), disabled: true}, comp('R', 'resistor', {p: 'a', n: '0'})], refs).nets.a.role, 'unknown');
  assert.equal(analyzeRails([comp('V', 'vdc', {p: 'a', n: 'a'}), comp('R', 'resistor', {p: 'a', n: '0'})], refs).nets.a.role, 'unknown');
});
