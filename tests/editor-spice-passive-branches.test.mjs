// The series / parallel candidate in the drawing that the SPICE editor makes from a netlist text (parseNetlistText, placement `branches`): it competes with the
// layouts that already exist, only for a fresh drawing, and replaces the pick only if it breaks no criterion and scores strictly better. The text and the netlist never change.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, fromJSON, computeNets, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, layoutLines, symbolBodyBox} from '../assets/js/editor/domains/analog-sync.js';
import {findPassiveBranches} from '../assets/js/editor/routing-topology.js';
import {analyzeWires, wireQualityScore} from '../assets/js/editor/wire-quality.js';

const reg = createRegistry([analogDomain]);
const PREFIX = {resistor: 'R', inductor: 'L', capacitor: 'C'}, VALUE = {R: '100', L: '1m', C: '1u'};
/** A source across two to four RLC branches of one to three parts (the same circuit for the same k), closed on node 0 directly or through R9. */
function circuit(k) {
  let s = 7; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  let lines;
  for (let i = 0; i <= k; i++) {
    lines = ['V1 a 0 DC 10']; const count = {R: 0, L: 0, C: 0}, kinds = ['R', 'L', 'C'];
    const nb = 2 + Math.floor(rnd() * 3), mid = rnd() < 0.5 ? 'z' : '0';
    for (let b = 0; b < nb; b++) {
      const len = 1 + Math.floor(rnd() * 3); let prev = 'a';
      for (let j = 0; j < len; j++) { const next = j === len - 1 ? mid : `n${b}_${j}`, kd = kinds[Math.floor(rnd() * 3)]; lines.push(`${kd}${++count[kd]} ${prev} ${next} ${VALUE[kd]}`); prev = next; }
    }
    if (mid === 'z') lines.push('R9 z 0 100');
  }
  return `* ramos ${k}\n${lines.join('\n')}\n.end\n`;
}
const nets = (state) => computeNets(state, reg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).filter((x) => /^[VRLC]\d/.test(x)).sort().join(' ')).filter((x) => x.includes(' ')).sort();
const score = (r) => wireQualityScore(analyzeWires(r.state, reg, {bodyOf: (c) => symbolBodyBox(reg, c)}));
const K = Array.from({length: 60}, (_, i) => i);
const placed = (r) => r.state.components.map((c) => [c.id, c.position.x, c.position.y, c.rotation, !!c.mirror]);

test('the candidate never makes the drawing worse: same nets and text, no new criterion broken, score never behind', () => {
  let wins = 0;
  for (const k of K) {
    const text = circuit(k), without = parseNetlistText(text, {branches: false}), withIt = parseNetlistText(text);
    assert.ok(without.ok && withIt.ok, `circuit ${k}`);
    assert.deepEqual(nets(withIt.state), nets(without.state), `circuit ${k}: the same nets`);
    assert.deepEqual(withIt.state.components.filter((c) => /^[VRLC]\d/.test(c.id)).map((c) => [c.id, c.type, c.params]), without.state.components.filter((c) => /^[VRLC]\d/.test(c.id)).map((c) => [c.id, c.type, c.params]), `circuit ${k}: same parts and values`);
    assert.ok(score(withIt) <= score(without), `circuit ${k}: score never behind (${score(withIt)} vs ${score(without)})`);
    const a = analyzeWires(withIt.state, reg, {bodyOf: (c) => symbolBodyBox(reg, c)}), b = analyzeWires(without.state, reg, {bodyOf: (c) => symbolBodyBox(reg, c)});
    for (const key of ['pinsOnWire', 'throughBody', 'overlaps', 'bodyOverlaps', 'crossingsNearPin', 'crossings', 'uTurns']) assert.ok(a[key].length <= b[key].length, `circuit ${k}: ${key} does not grow`);
    if (JSON.stringify(withIt.state) !== JSON.stringify(without.state)) { wins++; assert.ok(score(withIt) < score(without), `circuit ${k}: chosen only when strictly better`); }
  }
  assert.ok(wins >= 1, `the candidate wins on some circuits (${wins} of ${K.length})`);
});

test('the same text gives the same drawing, and the drawing written as @pos / @wire lines opens as it was, with the same nets', () => {
  const k = K.find((i) => JSON.stringify(parseNetlistText(circuit(i)).state) !== JSON.stringify(parseNetlistText(circuit(i), {branches: false}).state));
  assert.notEqual(k, undefined, 'a circuit where the candidate was chosen');
  const text = circuit(k), a = parseNetlistText(text), b = parseNetlistText(text);
  assert.deepEqual(a.state, b.state, 'deterministic');
  const doc = fromJSON({format: FORMAT, ...a.state}, reg), full = `${text.replace(/\.end\s*$/, '')}${layoutLines(doc).join('\n')}\n.end\n`;
  const again = parseNetlistText(full);
  assert.ok(again.ok); assert.deepEqual(placed(again), placed(a), 'positions and turns come back as written');
  assert.deepEqual(nets(again.state), nets(a.state));
});

test('explicit @pos lines and a previous document never meet the candidate', () => {
  const k = K.find((i) => JSON.stringify(parseNetlistText(circuit(i)).state) !== JSON.stringify(parseNetlistText(circuit(i), {branches: false}).state)), text = circuit(k);
  const first = parseNetlistText(text, {branches: false}), doc = fromJSON({format: FORMAT, ...first.state}, reg);
  const written = `${text.replace(/\.end\s*$/, '')}${layoutLines(doc).join('\n')}\n.end\n`;
  assert.deepEqual(placed(parseNetlistText(written)), placed(parseNetlistText(written, {branches: false})), '@pos given: the drawing is the one of the text');
  assert.deepEqual(placed(parseNetlistText(written)), placed(first));
  const prev = parseNetlistText(text, {previousDoc: doc, registry: reg}), prevOff = parseNetlistText(text, {previousDoc: doc, registry: reg, branches: false});
  assert.deepEqual(placed(prev), placed(prevOff), 'a previous document: the same');
});

test('what the candidate drew: each recognized branch lies on one row by its pins, and parallel branches are on different rows', () => {
  const k = K.find((i) => JSON.stringify(parseNetlistText(circuit(i)).state) !== JSON.stringify(parseNetlistText(circuit(i), {branches: false}).state)), r = parseNetlistText(circuit(k));
  const doc = fromJSON({format: FORMAT, ...r.state}, reg), nodeOf = new Map();
  for (const n of computeNets(doc.state, reg)) for (const p of n.ports) nodeOf.set(`${p.componentId}.${p.portId}`, n.id);
  const parts = doc.state.components.filter((c) => /^[RLC]\d/.test(c.id)).map((c) => ({id: c.id, type: c.type, ports: Object.fromEntries(doc.ports(c.id).map((p) => [p.id, nodeOf.get(`${c.id}.${p.id}`)]))}));
  const ground = doc.state.components.filter((c) => c.type === 'ground').flatMap((c) => doc.ports(c.id).map((p) => nodeOf.get(`${c.id}.${p.id}`)));
  const groups = findPassiveBranches(parts, ground), pinY = (step) => doc.ports(step.id).find((p) => p.id === step.fromPort).position.y, pinY2 = (step) => doc.ports(step.id).find((p) => p.id === step.toPort).position.y;
  assert.ok(groups.length >= 1);
  for (const g of groups) {
    const rows = g.branches.map((b) => { const ys = new Set(b.flatMap((st) => [pinY(st), pinY2(st)])); return ys; });
    for (const ys of rows) assert.equal(ys.size, 1, 'the pins of a branch are on one row');
    assert.equal(new Set(rows.map((ys) => [...ys][0])).size, g.branches.length, 'parallel branches are on rows of their own');
  }
});
