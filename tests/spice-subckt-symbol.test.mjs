// Símbolo de um componente `.evlib` de Spice (docs/COMPONENTES-PERSONALIZADOS.md, D11): a seção `external` ao lado da cerca ```spice dá ao bloco
// `spice_subckt` o tamanho, o título, linhas, setas, círculos, traços e textos simples, e os lados dos pinos; o comportamento elétrico continua no `.subckt`.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {readSymbolParam, subcktBlockParamSchema, subcktBlockPortsOf, subcktBlockSymbol, SYMBOL_KINDS, SYMBOL_PARAM_MAX} from '../assets/js/editor/domains/analog-subckt-block.js';
import {DRAWING_KINDS} from '../assets/js/editor/drawing.js';
import {readSpiceComponent, placeSpiceComponent, updateSpiceComponent} from '../assets/js/circuits/component-library.js';
import {componentInfo} from '../assets/js/component-library/format.js';

const reg = createRegistry([analogDomain]);
const EXT = `  external
    symbol = box(width=80, height=60, label='Amp')
    inp = pin(side='left', order=1)
    out = pin(side='right', order=1)
    gnd = pin(side='bottom')
    L1 = line(points=[10 30; 70 30], color='muted')
    C1 = circle(points=[30 20; 50 40], color='accent', fill='fill')
    N1 = note(text='x10', x=30, y=44)
  end`;
const AMP = (ext = EXT) => `model amp\n${ext}\n  \`\`\`spice\n  .subckt amp inp out gnd\n  E1 out gnd inp gnd 10\n  .ends\n  \`\`\`\nend`;

test('um componente de Spice com external continua só de Spice, e leva o símbolo e os lados dos pinos', () => {
  assert.deepEqual(componentInfo(AMP()).simulators, ['spice']);
  const r = readSpiceComponent(AMP());
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.pins, 'inp:l,out:r,gnd:b');
  const s = readSymbolParam(r.symbol);
  assert.deepEqual([s.label, s.width, s.height, s.drawings.map((d) => [d.id, d.type, d.tone ?? null, d.fillTone ?? false])],
    ['Amp', 80, 60, [['L1', 'drawing', 'muted', false], ['C1', 'drawing', 'accent', true], ['N1', 'note', null, false]]]);
  assert.deepEqual(r.symbolLost, []);
  // os lados escritos em `* @pins` continuam valendo antes dos do símbolo
  const pinsLine = AMP().replace('.subckt amp', '* @pins inp:l,out:l,gnd:r\n  .subckt amp');
  assert.equal(readSpiceComponent(pinsLine).pins, 'inp:l,out:l,gnd:r');
  // sem external, como antes
  const plain = readSpiceComponent(AMP(''));
  assert.equal(plain.symbol, '');
});

test('o que o bloco Spice não desenha fica de fora, com o nome: glyph, LaTeX, when=, vista, imagem; pino no alto', () => {
  const ext = EXT.replace("    N1 = note(text='x10', x=30, y=44)", () => `    N1 = note(text='x10', x=30, y=44)
    G1 = glyph('igbt', x=10, y=10)
    T1 = note(text='$V_o$', x=10, y=50)
    W1 = line(points=[1 1; 2 2], when=k == 1)
    I1 = line(points=[1 1; 2 2], view='icon')`).replace("gnd = pin(side='bottom')", "gnd = pin(side='top')");
  const r = readSpiceComponent(AMP(ext));
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.deepEqual(readSymbolParam(r.symbol).drawings.map((d) => d.id), ['L1', 'C1', 'N1']);
  for (const n of ['G1', 'T1', 'W1', 'I1', 'gnd']) assert.ok(r.symbolLost.includes(n), `${n} in ${r.symbolLost}`);
  assert.equal(r.pins, 'inp:l,out:r,gnd:b', 'a pin on top keeps its usual side');
});

test('readSymbolParam recusa o que não é um símbolo do bloco', () => {
  const ok = readSpiceComponent(AMP()).symbol;
  assert.ok(readSymbolParam(ok));
  const bad = (f) => { const s = JSON.parse(ok); f(s); return readSymbolParam(JSON.stringify(s)); };
  assert.equal(bad((s) => { s.width = 5; }), null);
  assert.equal(bad((s) => { s.drawings[0].params.kind = 'image'; }), null);
  assert.equal(bad((s) => { s.drawings[0].params.points = '[1,2]'; }), null);
  assert.equal(bad((s) => { s.drawings[2].params.text = '$x$'; }), null);
  assert.equal(bad((s) => { s.drawings[0].when = 'k'; }), null);
  assert.equal(bad((s) => { s.drawings[0].tone = 'red'; }), null);
  assert.equal(readSymbolParam('not json'), null);
  assert.equal(readSymbolParam(ok + '\n'), null);
});

test('o bloco desenha a caixa do símbolo com os pinos nas bordas, e o netlist leva o símbolo de ida e volta', () => {
  const r = readSpiceComponent(AMP()), params = placeSpiceComponent(r);
  assert.equal(params.symbol, r.symbol);
  const g = subcktBlockSymbol(params), ports = subcktBlockPortsOf(params);
  assert.deepEqual(g.drawings.map((d) => d.id), ['L1', 'C1', 'N1']);
  assert.deepEqual(g.origin, {x: 10, y: -30});
  assert.deepEqual(ports.map((p) => [p.label, p.side, p.offset.x, p.offset.y]), [['inp', 'l', 0, 0], ['out', 'r', 100, 0], ['gnd', 'b', 50, 40]]);
  assert.ok(g.elements.some((e) => e.tag === 'text' && e.text === 'Amp'));
  assert.ok(!g.elements.some((e) => e.tag === 'text' && e.text === 'inp'), 'with drawings, no pin names');
  // sem símbolo: o chip de sempre
  const chip = subcktBlockSymbol({...params, symbol: ''});
  assert.equal(chip.drawings, undefined);
  // netlist: ida e volta
  const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
  const x = cs.addComponent({type: 'spice_subckt', position: {x: 300, y: 200}, params});
  const v = cs.addComponent({type: 'vsource', position: {x: 100, y: 200}, params: {dc: 1}}), gnd = cs.addComponent({type: 'ground', position: {x: 200, y: 500}});
  const P = (componentId, portId) => ({componentId, portId});
  for (const [a, b] of [[P(v, 'plus'), P(x, 'p1')], [P(v, 'minus'), P(gnd, 'gnd')], [P(x, 'p3'), P(gnd, 'gnd')]]) cs.addWire({from: a, to: b});
  const text = buildNetlist(doc, {layout: true}).text, back = parseNetlistText(text, {registry: reg});
  assert.ok(back.ok, JSON.stringify(back.diagnostics));
  assert.match(text, /^\* @block X1 spice_subckt .*symbol=/m);
  assert.equal(back.state.components.find((c) => c.type === 'spice_subckt').params.symbol, r.symbol);
});

test('ao atualizar a cópia a partir da biblioteca, o símbolo vem junto (ou sai, se a biblioteca o tirou)', () => {
  const placed = placeSpiceComponent(readSpiceComponent(AMP(EXT.replace("label='Amp'", "label='Velho'"))));
  const now = readSpiceComponent(AMP());
  assert.equal(readSymbolParam(updateSpiceComponent(placed, now, {}).params.symbol).label, 'Amp');
  assert.equal(updateSpiceComponent(placed, readSpiceComponent(AMP('')), {}).params.symbol, '');
});

test('os tipos de desenho do bloco são os do Canvas: linha, seta, círculo e traço; box é a moldura em external, nunca um desenho', () => {
  assert.deepEqual([...SYMBOL_KINDS].sort(), DRAWING_KINDS.filter((k) => k !== 'box' && k !== 'image').sort());
  const ext = EXT.replace("    N1 = note(text='x10', x=30, y=44)", () => `    N1 = note(text='x10', x=30, y=44)
    A1 = arrow(points=[10 50; 30 50])
    P1 = pen(points=[40 10; 50 15; 60 10])
    B1 = box(width=20, height=20)`);
  const r = readSpiceComponent(AMP(ext)), s = readSymbolParam(r.symbol);
  assert.deepEqual(s.drawings.map((d) => [d.id, d.params.kind ?? 'note']), [['L1', 'line'], ['C1', 'circle'], ['N1', 'note'], ['A1', 'arrow'], ['P1', 'pen']]);
  assert.ok(r.symbolLost.includes('B1'), 'a box inside is not a drawing of external (only the frame `symbol` is)');
  for (const kind of ['rect', 'polyline', 'polygon', 'box']) assert.equal(readSymbolParam(JSON.stringify({...s, drawings: [{...s.drawings[0], params: {...s.drawings[0].params, kind}}]})), null, kind);
});

test('no limite do bloco: um símbolo com 200 linhas guarda as que cabem, nomeia as outras e o bloco aceita o parâmetro, de ida e volta', () => {
  const lines = Array.from({length: 200}, (_, i) => `    L${i + 1} = line(points=[${i % 60} 10; ${i % 60} 50], color='muted')`).join('\n');
  const r = readSpiceComponent(AMP(`  external\n    symbol = box(width=80, height=60, label='${'x'.repeat(90)}')\n${lines}\n  end`));
  assert.equal(r.ok, true);
  assert.ok(r.symbol.length <= SYMBOL_PARAM_MAX, `${r.symbol.length}`);
  const s = readSymbolParam(r.symbol), n = s.drawings.length;
  assert.ok(n > 10 && n < 200, `${n} drawings kept`);
  assert.deepEqual(s.drawings.map((d) => d.id), Array.from({length: n}, (_, i) => `L${i + 1}`), 'the first ones, in the order of the text');
  assert.deepEqual(r.symbolLost, ['label', ...Array.from({length: 200 - n}, (_, i) => `L${n + i + 1}`)]);
  assert.equal(s.label, undefined, 'a title longer than 80 characters is left out, and named');
  // placed, validated by the block and written in the netlist and read back
  const params = placeSpiceComponent(r);
  assert.ok(subcktBlockParamSchema().symbol.validate(params.symbol));
  assert.equal(subcktBlockSymbol(params).drawings.length, n);
});
