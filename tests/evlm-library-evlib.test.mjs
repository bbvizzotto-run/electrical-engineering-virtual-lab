// A model that uses components of an .evlib library by reference (docs/evlm/PLANO.md, etapa 14; docs/BIBLIOTECAS-COMPONENTES.md, Decisão 23):
// `lib = library('lib/ganhos.evlib')` and `X = lib.dobro(...)`. With the folder, the library is read and each component used is a submodel; a change in
// the library is a change in every instance; the single package embeds only the components used; an .evlm is not a library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { collectFiles, fileRefs } from '../assets/js/evlm/files.js';
import { packModel } from '../assets/js/evlm/pack.js';
import { evlibAsEvlm } from '../assets/js/evlm/resolve-models.js';
import { parseLibrary } from '../assets/js/component-library/format.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-evlib-')));
const LIB = `evlib 1
library ganhos
  id = 'teste.ganhos'
  version = '1.0.0'

  model dobro
    ports
      u = input()
      y = output()
    end
    parameters
      k = param(2)
    end
    netlist
      X = passo(u=u, y=y, k=k)
    end
    model passo   % peça auxiliar: fora da paleta e fora do alcance de lib.passo
      ports
        u = input()
        y = output()
      end
      parameters
        k = param(1)
      end
      netlist
        G = gain(u=u, y=y, K=k)
      end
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
  lib = library('lib/ganhos.evlib')
  netlist
    K1 = constant(y=u, value=3)
    X1 = lib.dobro(u=u, y=y)
    X2 = lib.dobro(u=u, y=z, k=5)
    PB = probe(u=y, name='y')
    PZ = probe(u=z, name='z')
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
end
`;
const compile = (text, files) => compileEvlm(text, { engine: FASTSIM_ENGINE, ...(files === undefined ? {} : { files }) });
const issues = (r) => [...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine].map((i) => [i.code, i.line, i.message]);
const ends = async (model) => { const s = (await runModel(model, {}, { loader })).signals; return [s.y.at(-1), s.z.at(-1)]; };

test('the .evlib header reads as an .evlm of the same length: lines of errors are those of the file', () => {
  const t = evlibAsEvlm(LIB);
  assert.equal(t.length, LIB.length); assert.match(t, /^evlm {2}1\nmodel {3}ganhos/);
  assert.equal(evlibAsEvlm('evlm 1\nmodel x\nend\n'), null);
  assert.equal(parseLibrary(LIB).ok, true, 'the test library is a valid library');
});

test('with the folder, each component used is a submodel and simulates; its parameters work per instance', async () => {
  const r = compile(MAIN, { 'lib/ganhos.evlib': LIB });
  assert.deepEqual(issues(r), []);
  assert.deepEqual(r.model.netlist.components.filter((c) => /^X/.test(c.id)).map((c) => c.type), ['sub.lib_dobro', 'sub.lib_dobro']);
  assert.deepEqual(await ends(r.model), [6, 15]);
  assert.deepEqual(r.ir.dependencies.map((d) => [d.path, d.library, /^[0-9a-f]{64}$/.test(d.sha256)]), [['lib/ganhos.evlib', true, true]], 'the hash of the library used is recorded');
});

test('a change in the library is a change in every instance', async () => {
  const r = compile(MAIN, { 'lib/ganhos.evlib': LIB.replace('G = gain(u=u, y=y, K=k)', 'G = gain(u=u, y=y, K=10*k)') });
  assert.deepEqual(await ends(r.model), [60, 150]);
});

test('component(lib.nome) in a model parameter takes a component of the library', async () => {
  const t = MAIN.replace("  netlist\n", "  parameters\n    M = param(component(lib.meio))\n  end\n  netlist\n").replace('X2 = lib.dobro(u=u, y=z, k=5)', 'X2 = M(u=u, y=z)');
  const r = compile(t, { 'lib/ganhos.evlib': LIB });
  assert.deepEqual(issues(r), []);
  assert.deepEqual(await ends(r.model), [6, 1.5]);
});

test('errors: an .evlm is not a library, a missing library, a component it does not have, a helper piece out of reach, a file that is not a library', () => {
  const one = (text, files) => issues(compile(text, files));
  assert.match(one(MAIN.replace('ganhos.evlib', 'ganhos.evlm'))[0]?.[2] ?? '', /um \.evlm é um modelo/);
  assert.deepEqual(one(MAIN, {}).filter((i) => i[0] === 'E119').map((i) => [i[1], i[2]]), [[3, 'A biblioteca lib/ganhos.evlib (lib) não está na pasta aberta.']]);
  const typo = one(MAIN.replace('lib.dobro(u=u, y=y)', 'lib.dobr(u=u, y=y)'), { 'lib/ganhos.evlib': LIB }).find((i) => i[0] === 'E119');
  assert.deepEqual(typo?.slice(0, 2), ['E119', 6]); assert.match(typo[2], /Você quis dizer lib\.dobro\?/);
  assert.ok(one(MAIN.replace('lib.dobro(u=u, y=y)', 'lib.passo(u=u, y=y)'), { 'lib/ganhos.evlib': LIB }).some((i) => i[0] === 'E119' && i[1] === 6), 'a helper is not a component');
  assert.ok(one(MAIN, { 'lib/ganhos.evlib': 'evlm 1\nmodel x\nend\n' }).some((i) => i[0] === 'E119' && /não começa como uma biblioteca/.test(i[2])));
  assert.ok(one(MAIN.replace("'lib/ganhos.evlib'", "'../fora.evlib'"), {}).some((i) => i[0] === 'E119' && /fora da pasta/.test(i[2])));
});

test('without the folder nothing is read: the instances stay references, which the FastSim does not run yet (E116)', () => {
  const r = compile(MAIN);
  assert.deepEqual(r.problems.engine.map((e) => [e.code, e.kind, e.line]), [['E116', 'library', 6], ['E116', 'library', 7]]);
  assert.equal(r.ir.models.t.components.find((c) => c.name === 'X1').origin, 'library');
});

test('the pre-pass reads the library the text names (not a commented one, not a link)', () => {
  const t = MAIN.replace('  netlist\n', "  % old = library('lib/velha.evlib')\n  web = library('https://example.org/x.evlib')\n  netlist\n");
  assert.deepEqual(fileRefs(t), ['lib/ganhos.evlib']);
  const read = (p) => ({ 'lib/ganhos.evlib': LIB })[p] ?? null;
  assert.deepEqual(collectFiles(t, { read }).files, { 'lib/ganhos.evlib': LIB });
});

test('opening and the single package: the model copies only the components used, as the palette copies them, and keeps the library line', async () => {
  const p = packModel(MAIN, { files: { 'lib/ganhos.evlib': LIB } });
  assert.deepEqual(p.packed.map((x) => [x.path, x.component, x.name, x.library]), [['lib/ganhos.evlib', 'dobro', 'dobro', 'teste.ganhos']]);
  assert.match(p.text, /^ {2}lib = library\('lib\/ganhos\.evlib'\)$/m, 'the library line stays: it says where the copies come from');
  assert.match(p.text, /X1 = dobro\(u=u, y=y\)/); assert.doesNotMatch(p.text, /model meio/);
  assert.match(p.text, /\n {2}model dobro\n {4}provenance = source\(library='teste\.ganhos', title='ganhos', version='1\.0\.0', component='dobro', sha256='[0-9a-f]{64}'\)\n {4}ports\n/, 'a copy with its provenance, indented as a submodel');
  const r = compile(p.text);
  assert.deepEqual(issues(r), []);
  assert.deepEqual(await ends(r.model), [6, 15]);
  assert.deepEqual(issues(compile(p.text, {})), [], 'a folder without the library still runs the copy: an unused library is not read');
  assert.deepEqual(packModel(MAIN, { files: {} }).left, ['lib/ganhos.evlib']);
});

test('opening again: the copy the model has is kept; a library that changed is only reported, for the person to decide (etapa 16)', () => {
  const once = packModel(MAIN, { files: { 'lib/ganhos.evlib': LIB } }).text;
  const again = packModel(once, { files: { 'lib/ganhos.evlib': LIB } });
  assert.equal(again.text, once); assert.deepEqual(again.changed, []);
  const twice = packModel(once.replace('X1 = dobro(u=u, y=y)', 'X1 = dobro(u=u, y=y)\n    X3 = lib.dobro(u=y, y=w)'), { files: { 'lib/ganhos.evlib': LIB } });
  assert.match(twice.text, /X3 = dobro\(u=y, y=w\)/, 'a new use of the same component takes the copy that is there');
  assert.deepEqual(twice.packed, []);
  const changed = packModel(once.replace('X1 = dobro(u=u, y=y)', 'X1 = dobro(u=u, y=y)\n    X3 = lib.dobro(u=y, y=w)'), { files: { 'lib/ganhos.evlib': LIB.replace('k = param(2)', 'k = param(3)') } });
  assert.deepEqual(changed.changed.map((c) => [c.library, c.component, c.name]), [['teste.ganhos', 'dobro', 'dobro']]);
  assert.match(changed.text, /k = param\(2\)/, 'the copy stays as it was');
});

// Review of the PR (27/12/2026): a component that uses another one of the library, and a local declaration that is refused.
const LIB2 = `evlib 1
library ganhos2
  id = 'teste.ganhos2'
  version = '1.0.0'

  model quadruplo
    ports
      u = input()
      y = output()
    end
    netlist
      A = dobro(u=u, y=m)
      B = dobro(u=m, y=y)
    end
  end

  model dobro
    ports
      u = input()
      y = output()
    end
    netlist
      G = gain(u=u, y=y, K=2)
    end
  end
end
`;
const MAIN2 = MAIN.replace("library('lib/ganhos.evlib')", "library('lib/g2.evlib')").replace('X1 = lib.dobro(u=u, y=y)', 'X1 = lib.quadruplo(u=u, y=y)').replace('X2 = lib.dobro(u=u, y=z, k=5)', 'X2 = lib.dobro(u=u, y=z)');

test('a component that uses another one of the library takes it inside its copy: the single package simulates as before', async () => {
  const files = { 'lib/g2.evlib': LIB2 }, before = compile(MAIN2, files);
  assert.deepEqual(issues(before), []);
  const p = packModel(MAIN2, { files });
  assert.match(p.text, /\n {2}model quadruplo\n {4}provenance = source\([^\n]*\)\n[\s\S]*\n {4}model dobro\n[\s\S]*\n {2}end\n/, 'dobro goes inside the copy of quadruplo');
  assert.match(p.text, /\n {2}model dobro\n {4}provenance/, 'and the direct use of dobro has its own copy');
  const after = compile(p.text);
  assert.deepEqual(issues(after), []);
  assert.deepEqual(await ends(after.model), await ends(before.model));
  assert.deepEqual(await ends(after.model), [12, 6]);
});

test('a local library line that is refused hides the one of the same name outside: lib.x inside never takes the outer library', () => {
  const t = MAIN.replace('  simulation =', `  model sub
    lib = library('lib/outra.evlm')
    ports
      u = input()
      y = output()
    end
    netlist
      Q = lib.dobro(u=u, y=y)
    end
  end
  simulation =`);
  const r = compile(t, { 'lib/ganhos.evlib': LIB });
  assert.ok(r.problems.validation.some((i) => i.code === 'E119' && i.line === t.split('\n').findIndex((l) => l.includes("lib/outra.evlm")) + 1), 'the refused line says why');
  assert.ok([...r.problems.validation, ...r.problems.engine].some((i) => /lib\.dobro/.test(i.message) && i.line === t.split('\n').findIndex((l) => l.includes('Q = lib.dobro')) + 1), 'and lib.dobro inside is not the outer one');
  const p = packModel(t, { files: { 'lib/ganhos.evlib': LIB } });
  assert.match(p.text, /Q = lib\.dobro\(u=u, y=y\)/, 'the single package leaves it as it was');
});
