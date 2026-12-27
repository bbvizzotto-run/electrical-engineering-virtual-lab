// Fios a 45° do unifilar SEP (assets/js/editor/sep-diagonal.js, docs/SEP-DESENHO-UNIFILAR.md R7): só em fio de potência entre membros de uma região SEP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {createDocument, EditorError, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {chamferPath, hasDiagonal, isOrthogonalOr45, segmentKind, unchamferPath} from '../assets/js/editor/sep-diagonal.js';
import {analyzeSepDrawing, sepViolations} from '../assets/js/editor/sep-drawing-rules.js';
import {crossPoint, onSeg, overlapLen, segmentInRect} from '../assets/js/editor/wire-quality.js';
import {simplifyPath} from '../assets/js/editor/wire-geometry.js';
import {parseEvlmModel, printEvlmModel} from './helpers/fastsim-examples.mjs';
import {mergeTextIntoModel} from '../assets/js/fastsim/text-model.js';
import {readFileSync} from 'node:fs';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';

const reg = createFastSimRegistry();
const at = (c, p) => ({componentId: c, portId: p});
const pt = (x, y) => ({x, y});
const scene = (members = true) => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const bar = (x, y) => st.addComponent({type: 'busbar', position: {x, y}, params: {length: 80}});
  const A = bar(100, 100), B = bar(400, 300);
  const region = st.addComponent({type: 'sep_region', position: {x: 40, y: 40}, params: {members: JSON.stringify(members ? [A, B] : [A])}});
  return {doc, st, A, B, region};
};
const bodyOf = (c) => { const s = getSpec(c.type, c.params); const b = boxOf(c, {W: s.W, H: s.H}); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };

test('segmentKind e caminhos: horizontal, vertical e 45° exatos; qualquer outra inclinação é inválida', () => {
  assert.deepEqual([segmentKind(pt(0, 0), pt(5, 0)), segmentKind(pt(0, 0), pt(0, -5)), segmentKind(pt(0, 0), pt(3, -3)), segmentKind(pt(0, 0), pt(3, 2)), segmentKind(pt(1, 1), pt(1, 1))], ['h', 'v', 'd', 'bad', 'point']);
  assert.ok(isOrthogonalOr45([pt(0, 0), pt(10, 0), pt(20, 10), pt(20, 40)]) && hasDiagonal([pt(0, 0), pt(10, 0), pt(20, 10)]));
  assert.ok(!isOrthogonalOr45([pt(0, 0), pt(10, 5)]) && !hasDiagonal([pt(0, 0), pt(10, 0), pt(10, 5)]));
});

test('chamferPath: corta cada canto de 90° com 45°, divide a perna comum e deixa extremos e cantos apertados', () => {
  assert.deepEqual(chamferPath([pt(0, 0), pt(100, 0), pt(100, 100)], 20), [pt(0, 0), pt(80, 0), pt(100, 20), pt(100, 100)]);
  // perna do meio de 40 entre dois cantos: cada um fica com 20; com size 30 limita a 20
  assert.deepEqual(chamferPath([pt(0, 0), pt(100, 0), pt(100, 40), pt(200, 40)], 30), [pt(0, 0), pt(80, 0), pt(100, 20), pt(120, 40), pt(200, 40)]);
  // canto sem espaço (pernas menores que a grade) fica reto; pernas de 10 viram uma diagonal só
  assert.deepEqual(chamferPath([pt(0, 0), pt(5, 0), pt(5, 5)], 20), [pt(0, 0), pt(5, 0), pt(5, 5)]);
  assert.deepEqual(chamferPath([pt(0, 0), pt(10, 0), pt(10, 10)], 20), [pt(0, 0), pt(10, 10)]);
  const path = chamferPath([pt(0, 0), pt(100, 0), pt(100, 100)], 20);
  assert.deepEqual(chamferPath(path, 20), path);   // sem cantos de 90°: não muda
});

test('chamferWire: o fio de potência entre membros da região ganha 45° e o documento continua válido; fora da região não', () => {
  const {doc, st, A, B} = scene();
  const w = st.addWire({from: at(A, 'U1t'), to: at(B, 'U1b')});
  assert.deepEqual(doc.wirePoints(w), [pt(110, 120), pt(410, 120), pt(410, 320)]);
  assert.equal(st.chamferWire(w, 20), 1);
  assert.deepEqual(doc.wirePoints(w), [pt(110, 120), pt(390, 120), pt(410, 140), pt(410, 320)]);
  assert.ok(hasDiagonal(doc.wirePoints(w)));
  assert.equal(fromJSON(doc.toJSON(), reg).state.wires.length, 1);   // ida e volta do documento
  assert.equal(st.chamferWire(w, 20), 0);                           // sem canto de 90° não muda nada
  const a = analyzeSepDrawing(doc.state, reg, {bodyOf});
  assert.deepEqual(sepViolations(a), {});
  // fora da região (um dos extremos não é membro): recusado
  const out = scene(false);
  const w2 = out.st.addWire({from: at(out.A, 'U1t'), to: at(out.B, 'U1b')});
  assert.throws(() => out.st.chamferWire(w2, 20), (e) => e instanceof EditorError && e.code === 'diagonal-not-allowed');
  assert.throws(() => out.st.setWireVertices(w2, [pt(390, 120), pt(410, 140)]), (e) => e instanceof EditorError && e.code === 'wire-not-orthogonal');
  assert.throws(() => st.setWireVertices(w, [pt(390, 120), pt(410, 130)]), (e) => e instanceof EditorError && e.code === 'wire-not-orthogonal');   // inclinação que não é 45°
});

test('mover um extremo de um fio a 45° devolve o fio ao traçado ortogonal válido', () => {
  const {doc, st, A, B} = scene();
  const w = st.addWire({from: at(A, 'U1t'), to: at(B, 'U1b')});
  st.chamferWire(w, 20);
  st.moveComponents([B], 30, 10);
  const p = doc.wirePoints(w);
  assert.ok(p.every((q, i) => i === 0 || q.x === p[i - 1].x || q.y === p[i - 1].y), JSON.stringify(p));
});

test('geometria com 45°: corpo, cruzamento, sobreposição e ponto sobre segmento valem também para diagonais', () => {
  const r = {x0: 100, y0: 100, x1: 200, y1: 200};
  assert.ok(segmentInRect(pt(50, 50), pt(150, 150), r) && segmentInRect(pt(170, 50), pt(50, 170), r));   // atravessa
  assert.ok(!segmentInRect(pt(0, 100), pt(100, 0), r) && !segmentInRect(pt(0, 0), pt(100, 100), r));      // fora / só toca o canto
  assert.ok(!segmentInRect(pt(200, 100), pt(300, 0), r));
  assert.deepEqual(crossPoint(pt(0, 0), pt(100, 100), pt(0, 100), pt(100, 0)), pt(50, 50));
  assert.deepEqual(crossPoint(pt(0, 50), pt(100, 50), pt(40, 0), pt(80, 40)), null);                       // o diagonal acaba antes
  assert.deepEqual(crossPoint(pt(0, 50), pt(100, 50), pt(30, 20), pt(60, 80)) !== null, true);                // diagonal x horizontal: cruza em y = 50
  assert.deepEqual(crossPoint(pt(0, 50), pt(100, 50), pt(0, 80), pt(100, 80)), null);                       // paralelos
  assert.equal(overlapLen(pt(0, 0), pt(100, 100), pt(40, 40), pt(140, 140)), Math.hypot(60, 60));
  assert.equal(overlapLen(pt(0, 0), pt(100, 100), pt(0, 10), pt(100, 110)), 0);
  assert.ok(onSeg(pt(30, 30), pt(0, 0), pt(100, 100)) && !onSeg(pt(30, 31), pt(0, 0), pt(100, 100)) && !onSeg(pt(120, 120), pt(0, 0), pt(100, 100)));
  assert.deepEqual(simplifyPath([pt(0, 0), pt(10, 10), pt(20, 20), pt(20, 50)]), [pt(0, 0), pt(20, 20), pt(20, 50)]);   // pontos sobre uma mesma diagonal
});

test('texto EVLM: o via com 45° em fio de potência da região volta igual na ida e volta (texto, diagrama, texto)', () => {
  const f = new URL('../experiments/fast-sim/examples/swer-line.evlm', import.meta.url);
  const text = readFileSync(f, 'utf8').replace(/(W6 = wire\(LM1\.Q, BB1\.U2b)\)/, '$1, via=[520 340; 540 360; 550 360])');
  const m = parseEvlmModel(text).model, merged = mergeTextIntoModel(null, m);
  assert.deepEqual(merged.warnings, []);
  assert.equal(merged.model.diagram.components.filter((c) => c.type === 'sep_region').length, 1);
  assert.deepEqual(merged.model.diagram.wires.find((x) => x.id === 'W6').vertices, [pt(520, 340), pt(540, 360), pt(550, 360)]);
  assert.match(printEvlmModel(m).text, /W6 = wire\(LM1\.Q, BB1\.U2b, via=\[520 340; 540 360; 550 360\]\)/);
});

test('unchamferPath desfaz o chanfro (L, Z e vários cantos) e toggleWire45 liga e desliga o 45° do fio', () => {
  for (const path of [[pt(0, 0), pt(100, 0), pt(100, 100)], [pt(0, 0), pt(100, 0), pt(100, 40), pt(200, 40)], [pt(0, 0), pt(100, 0), pt(100, 100), pt(200, 100), pt(200, 200)], [pt(0, 0), pt(0, 100), pt(100, 100)]]) {
    const ch = chamferPath(path, 20);
    assert.ok(hasDiagonal(ch));
    assert.deepEqual(unchamferPath(ch), path);
  }
  const {doc, st, A, B} = scene();
  const w = st.addWire({from: at(A, 'U1t'), to: at(B, 'U1b')});
  const orig = doc.wirePoints(w);
  assert.deepEqual(st.toggleWire45([w]), {chamfered: 1, straightened: 0});
  assert.ok(hasDiagonal(doc.wirePoints(w)));
  assert.deepEqual(st.toggleWire45([w]), {chamfered: 0, straightened: 1});
  assert.deepEqual(doc.wirePoints(w), orig);
  st.undo();
  assert.ok(hasDiagonal(doc.wirePoints(w)));   // desfazer volta ao 45°
  const out = scene(false), w2 = out.st.addWire({from: at(out.A, 'U1t'), to: at(out.B, 'U1b')});
  assert.throws(() => out.st.toggleWire45([w2]), (e) => e instanceof EditorError && e.code === 'diagonal-not-allowed');
});

test('fio a 45° que perdeu a região volta ao ortogonal (editar membros, abrir documento editado), sem invalidar o documento', () => {
  const {doc, st, A, B, region} = scene();
  const w = st.addWire({from: at(A, 'U1t'), to: at(B, 'U1b')});
  st.chamferWire(w, 20);
  assert.ok(hasDiagonal(doc.wirePoints(w)));
  const saved = doc.toJSON();
  // 1) abrir um documento em que a região já não lista um dos extremos: o fio é refeito ortogonal em vez de recusado
  const edited = structuredClone(saved);
  edited.components.find((c) => c.id === region).params.members = JSON.stringify([A]);
  const reopened = fromJSON(edited, reg);
  assert.ok(isOrthogonalOr45(reopened.state.wires[0].vertices) && !hasDiagonal([pt(110, 120), ...reopened.state.wires[0].vertices, pt(410, 320)]));
  // 2) editar os membros no editor: o fio perde o 45° na mesma operação (e desfazer o devolve)
  st.setParam(region, 'members', JSON.stringify([A]));
  assert.ok(!hasDiagonal(doc.wirePoints(w)));
  assert.equal(fromJSON(doc.toJSON(), reg).state.wires.length, 1);
  st.undo();
  assert.ok(hasDiagonal(doc.wirePoints(w)));
});

test('cruzamento a 45° em meio passo de grade é achado (ponto fora da grade)', () => {
  assert.deepEqual(crossPoint(pt(0, 0), pt(10, 10), pt(0, 10), pt(10, 0)), pt(5, 5));
});

test('toggleWire45 desfaz o chanfro mesmo quando resta um canto de 90° curto demais para chanfrar', () => {
  const {doc, st, A, B} = scene();
  const w = st.addWire({from: at(A, 'U1t'), to: at(B, 'U1b'), vertices: [pt(200, 120), pt(200, 125), pt(410, 125)]});
  const orig = doc.wirePoints(w);
  assert.deepEqual(st.toggleWire45([w]), {chamfered: 1, straightened: 0});
  assert.ok(hasDiagonal(doc.wirePoints(w)));
  assert.deepEqual(st.toggleWire45([w]), {chamfered: 0, straightened: 1});
  assert.deepEqual(doc.wirePoints(w), orig);
});
