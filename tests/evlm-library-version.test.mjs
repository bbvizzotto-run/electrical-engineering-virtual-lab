// The new version notice (docs/evlm/PLANO.md, etapa 16; docs/BIBLIOTECAS-COMPONENTES.md, Decisão 24): the model keeps a copy of each component it uses and the line of the
// library it came from. Opened again with the library changed (a new commit at the same `@main` link), the copies stay and the change is reported, with the new text and
// what changed, for the page to offer Update, Keep and See changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packModel, libraryComponentText } from '../assets/js/evlm/pack.js';
import { comparable, copyText, diffText, lineDiff } from '../assets/js/evlm/library-update.js';
import { parseLibrary, componentHash } from '../assets/js/component-library/format.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';

const LINK = 'github:joana/eevl-lib@main/ganhos.evlib';
const LIB = (k) => `evlib 1
library ganhos
  id = 'joana.ganhos'
  version = '${k === 2 ? '1.0.0' : '1.1.0'}'
  model dobro
    ports
      u = input()
      y = output()
    end
    parameters
      k = param(${k})
    end
    netlist
      G = gain(u=u, y=y, K=k)
    end
  end
  model meio
    ports
      u = input()
      y = output()
    end
    netlist
      G = gain(u=u, y=y, K=0.5)
    end
  end
end
`;
const MAIN = `evlm 1
model t
  lib = library('${LINK}')
  netlist
    K1 = constant(y=u, value=3)
    X1 = lib.dobro(u=u, y=y)
    X2 = lib.meio(u=u, y=z)
  end
end
`;

test('a new commit at the same link: the copies stay, and each component that changed is reported with its new text; one that did not change is not', () => {
  const opened = packModel(MAIN, { files: { [LINK]: LIB(2) } }).text;
  const again = packModel(opened, { files: { [LINK]: LIB(3) } });
  assert.equal(again.text, opened, 'nothing changes by itself');
  assert.deepEqual(again.changed.map((c) => [c.name, c.component, c.library, c.version]), [['dobro', 'dobro', 'joana.ganhos', '1.1.0']]);
  const c = again.changed[0];
  assert.equal(c.now, libraryComponentText(parseLibrary(LIB(3)).library, 'dobro').sha256);
  assert.match(c.text, /k = param\(3\)/);
  assert.equal(c.info.id, 'joana.ganhos');
});

test('the same commit, opened again: nothing to report', () => {
  const opened = packModel(MAIN, { files: { [LINK]: LIB(2) } }).text;
  assert.deepEqual(packModel(opened, { files: { [LINK]: LIB(2) } }).changed, []);
});

test('See changes: the copy and the new component compared line by line, without the provenance line and the name of the copy', () => {
  const opened = packModel(MAIN, { files: { [LINK]: LIB(2) } }).text;
  const before = copyText(opened, 'dobro');
  assert.match(before, /^model dobro\n {2}ports\n/, 'without its indentation and its provenance');
  const c = packModel(opened, { files: { [LINK]: LIB(3) } }).changed[0];
  assert.equal(diffText(comparable(before, 'dobro'), comparable(c.text, 'dobro')), ['    end', '    parameters', '-     k = param(2)', '+     k = param(3)', '    end', '    netlist', '  …'].join('\n'));
  assert.deepEqual(lineDiff(comparable(before, 'dobro'), comparable(libraryComponentText(parseLibrary(LIB(2)).library, 'dobro').text, 'dobro')).filter((x) => x.op !== ' '), [], 'an unchanged copy has no differences');
});

test('the copy is the palette copy: its hash is the one the palette writes, so the inspector notice of a new version works the same', () => {
  const L = parseLibrary(LIB(2)).library;
  assert.equal(libraryComponentText(L, 'dobro').sha256, componentHash(L.components.find((x) => x.name === 'dobro').text));
  const opened = packModel(MAIN, { files: { [LINK]: LIB(2) } }).text, r = compileEvlm(opened, { engine: FASTSIM_ENGINE });
  assert.equal(r.ir.models.dobro.provenance.sha256, componentHash(L.components.find((x) => x.name === 'dobro').text));
});

// Review of the PR (27/12/2026): a pinned library that changed is an integrity problem, never an update; two origins of one id are never mixed.
const PINNED = (sha) => MAIN.replace(`library('${LINK}')`, `library('lib/a.evlib', sha256='${sha}')`);

test('a library fixed by sha256= whose content changed: refused, nothing offered as an update, and the copy keeps its provenance', () => {
  const opened = packModel(PINNED(sha256Text(LIB(2))), { files: { 'lib/a.evlib': LIB(2) } }).text;
  const again = packModel(opened, { files: { 'lib/a.evlib': LIB(3) } });
  assert.deepEqual(again.refused.map((x) => [x.ref, x.reason]), [['lib/a.evlib', 'hash']]);
  assert.deepEqual(again.changed, [], 'no update from a refused library');
  assert.deepEqual(again.libraries, [], 'and not shown in the palette');
  assert.equal(again.text, opened);
  assert.match(again.text, new RegExp(`provenance = source\\(library='joana\\.ganhos', title='ganhos', version='1\\.0\\.0', component='dobro', sha256='${libraryComponentText(parseLibrary(LIB(2)).library, 'dobro').sha256}'`));
});

test('a moving link that is accepted still offers the update', () => {
  const opened = packModel(MAIN, { files: { [LINK]: LIB(2) } }).text;
  assert.deepEqual(packModel(opened, { files: { [LINK]: LIB(3) } }).changed.map((c) => c.name), ['dobro']);
});

test('two origins of one id: each copy is checked against the one that still has it, and none is offered when two origins disagree', () => {
  const TWO = `evlm 1
model t
  a = library('lib/a.evlib')
  b = library('lib/b.evlib')
  netlist
    K1 = constant(y=u, value=3)
    X1 = a.dobro(u=u, y=y)
    X2 = b.dobro(u=u, y=z)
  end
end
`;
  const opened = packModel(TWO, { files: { 'lib/a.evlib': LIB(2), 'lib/b.evlib': LIB(3) } }).text;
  assert.match(opened, /X1 = dobro\(u=u, y=y\)\n {4}X2 = dobro_2\(u=u, y=z\)/);
  assert.deepEqual(packModel(opened, { files: { 'lib/a.evlib': LIB(2), 'lib/b.evlib': LIB(3) } }).changed, [], 'each copy is the content of one origin');
  assert.deepEqual(packModel(opened, { files: { 'lib/a.evlib': LIB(4), 'lib/b.evlib': LIB(5) } }).changed.map((c) => [c.name, c.ref, /k = param\((\d)\)/.exec(c.text)[1]]),
    [['dobro', 'lib/a.evlib', '4'], ['dobro_2', 'lib/b.evlib', '5']], 'each copy is offered only the version of its own origin');
});

// Review of the PR (27/12/2026): the origin of a copy is kept; one origin missing or refused is never replaced by another of the same id.
test('one origin missing or refused, another valid with the same id: the copy of the missing or refused one is not offered the other one', () => {
  const TWO = (pinB = '') => `evlm 1
model t
  a = library('lib/a.evlib')
  b = library('lib/b.evlib'${pinB})
  netlist
    K1 = constant(y=u, value=3)
    X1 = a.dobro(u=u, y=y)
    X2 = b.dobro(u=u, y=z)
  end
end
`;
  const opened = packModel(TWO(), { files: { 'lib/a.evlib': LIB(2), 'lib/b.evlib': LIB(3) } }).text;
  assert.match(opened, /component='dobro', sha256='[0-9a-f]{64}', origin='lib\/a\.evlib'\)/);
  const missing = packModel(opened, { files: { 'lib/b.evlib': LIB(3) } });
  assert.deepEqual(missing.left, ['lib/a.evlib']);
  assert.deepEqual(missing.changed, [], 'a is missing: its copy is never offered the K=3 of b');
  const bChanged = packModel(opened, { files: { 'lib/b.evlib': LIB(5) } });
  assert.deepEqual(bChanged.changed.map((c) => [c.name, c.ref]), [['dobro_2', 'lib/b.evlib']], 'but the copy of b is offered the new b');
  const pinned = TWO(`, sha256='${sha256Text(LIB(3))}'`), openedPinned = packModel(pinned, { files: { 'lib/a.evlib': LIB(2), 'lib/b.evlib': LIB(3) } }).text;
  const refused = packModel(openedPinned, { files: { 'lib/a.evlib': LIB(4), 'lib/b.evlib': LIB(6) } });
  assert.deepEqual(refused.refused.map((x) => x.ref), ['lib/b.evlib']);
  assert.deepEqual(refused.changed.map((c) => [c.name, c.ref]), [['dobro', 'lib/a.evlib']], 'b refused: only the copy of a, from a');
});

test('a copy without origin (made by the palette) is offered an update only when every library line was read and accepted', () => {
  const opened = packModel(MAIN, { files: { [LINK]: LIB(2) } }).text.replace(/, origin='[^']*'/, '');
  assert.deepEqual(packModel(opened, { files: { [LINK]: LIB(3) } }).changed.map((c) => c.name), ['dobro']);
  const withMissing = opened.replace(`  lib = library('${LINK}')`, `  lib = library('${LINK}')\n  outra = library('lib/outra.evlib')`);
  assert.deepEqual(packModel(withMissing, { files: { [LINK]: LIB(3) } }).changed, [], 'another library line was not read: the origin is not certain');
});

// Review of the PR (27/12/2026, a89a806): two origins with the same content today, and the same file pinned in one line and moving in another.
test('two origins with the same content: two copies, so an update of one never changes the instances of the other', () => {
  const TWO = `evlm 1
model t
  a = library('lib/a.evlib')
  b = library('lib/b.evlib')
  netlist
    K1 = constant(y=u, value=3)
    X1 = a.dobro(u=u, y=y)
    X2 = b.dobro(u=u, y=z)
  end
end
`;
  const opened = packModel(TWO, { files: { 'lib/a.evlib': LIB(2), 'lib/b.evlib': LIB(2) } }).text;
  assert.match(opened, /X1 = dobro\(u=u, y=y\)\n {4}X2 = dobro_2\(u=u, y=z\)/);
  assert.match(opened, /origin='lib\/a\.evlib'[\s\S]*origin='lib\/b\.evlib'/);
  assert.deepEqual(packModel(opened, { files: { 'lib/a.evlib': LIB(3), 'lib/b.evlib': LIB(2) } }).changed.map((c) => [c.name, c.ref]), [['dobro', 'lib/a.evlib']], 'only the copy of a, which only X1 uses');
});

test('the same file pinned in one line and moving in another: two origins; the refused pin is never validated by the moving line', () => {
  const T = `evlm 1
model t
  a = library('lib/a.evlib', sha256='${sha256Text(LIB(2))}')
  b = library('lib/a.evlib')
  netlist
    K1 = constant(y=u, value=3)
    X1 = a.dobro(u=u, y=y)
    X2 = b.dobro(u=u, y=z)
  end
end
`;
  const opened = packModel(T, { files: { 'lib/a.evlib': LIB(2) } }).text;
  assert.match(opened, /X1 = dobro\(u=u, y=y\)\n {4}X2 = dobro_2\(u=u, y=z\)/);
  assert.match(opened, new RegExp(`origin='lib/a\\.evlib#sha256=${sha256Text(LIB(2))}'`));
  const again = packModel(opened, { files: { 'lib/a.evlib': LIB(3) } });
  assert.deepEqual(again.refused.map((x) => x.ref), ['lib/a.evlib']);
  assert.deepEqual(again.changed.map((c) => [c.name, c.ref]), [['dobro_2', 'lib/a.evlib']], 'the moving line updates its own copy; the pinned copy is not offered');
});


// Review of the PR (27/12/2026, 2944227): a model packed by the previous version (main before origin=, this text was made by its packModel) has one copy for the
// instances of two libraries of the same id. If one of them no longer has the component, or changed it differently, the origin is ambiguous and nothing is offered.
const LEGACY = `evlm 1
model t
  a = library('lib/a.evlib')
  b = library('lib/b.evlib')
  netlist
    K1 = constant(y=u, value=3)
    X1 = dobro(u=u, y=y)
    X2 = dobro(u=u, y=z)
  end

  model dobro
    provenance = source(library='joana.ganhos', title='ganhos', version='1.0.0', component='dobro', sha256='11e298b9bdfd85852dfe7bff97b81f6a13454396c6fdd5b25c5b315793671b8f')
    ports
      u = input()
      y = output()
    end
    parameters
      k = param(2)
    end
    netlist
      G = gain(u=u, y=y, K=k)
    end
  end
end
`;

test('a model packed before origin=: one copy shared by two libraries of the same id is offered an update only when both agree', () => {
  assert.doesNotMatch(LEGACY, /origin=/);
  const withoutDobro = LIB(2).replace(/  model dobro[\s\S]*?\n  end\n(?=  model meio)/, '');
  assert.doesNotMatch(withoutDobro, /model dobro/);
  const dropped = packModel(LEGACY, { files: { 'lib/a.evlib': LIB(3), 'lib/b.evlib': withoutDobro } });
  assert.deepEqual([dropped.left, dropped.refused, dropped.libraries], [[], [], ['lib/a.evlib', 'lib/b.evlib']]);
  assert.deepEqual(dropped.changed, [], 'b, read and valid, no longer has dobro: not offered');
  const other = LIB(5).replace("version = '1.1.0'", "version = '1.2.0'");
  assert.deepEqual(packModel(LEGACY, { files: { 'lib/a.evlib': LIB(3), 'lib/b.evlib': other } }).changed, [], 'a and b changed it differently: not offered');
  assert.deepEqual(packModel(LEGACY, { files: { 'lib/a.evlib': LIB(3), 'lib/b.evlib': LIB(2) } }).changed, [], 'only a changed: not offered');
  assert.deepEqual(packModel(LEGACY, { files: { 'lib/a.evlib': LIB(3), 'lib/b.evlib': LIB(3) } }).changed.map((c) => c.name), ['dobro'], 'both agree: offered');
});
