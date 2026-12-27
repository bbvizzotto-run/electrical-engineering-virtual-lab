// A library of components by link (docs/evlm/PLANO.md, etapa 15): `lib = library('https://raw.githubusercontent.com/.../x.evlib', sha256='...')`. The page
// downloads it from the same three origins as «Abrir de link» when it opens the model (the pre-pass with `links`), checks the sha256 written, and the
// single package keeps a copy for offline use. Without the download, the instances stay references, as without the folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { collectFilesAsync, fileRefs, isLink } from '../assets/js/evlm/files.js';
import { packModel } from '../assets/js/evlm/pack.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { parseLink, fetchLinkedText, LinkError } from '../assets/js/remote-file.js';

const URL1 = 'https://raw.githubusercontent.com/joana/eevl-lib/v1.0/ganhos.evlib';
const LIB = `evlib 1
library ganhos
  id = 'joana.ganhos'
  version = '1.0.0'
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
const MAIN = (ref, extra = '') => `evlm 1
model t
  lib = library('${ref}'${extra})
  netlist
    K1 = constant(y=u, value=3)
    X1 = lib.dobro(u=u, y=y)
    PB = probe(u=y, name='y')
  end
end
`;
const compile = (text, files) => compileEvlm(text, { engine: FASTSIM_ENGINE, ...(files === undefined ? {} : { files }) });
const errors = (r) => [...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine].map((i) => [i.code, i.line, i.message]);

test('github: is the shortcut of a public file on GitHub Raw; other addresses keep the three origins', () => {
  assert.equal(parseLink('github:joana/eevl-lib@v1.0/ganhos.evlib').url, URL1);
  assert.equal(parseLink(`github:joana/eevl-lib@v1.0/ganhos.evlib#sha256=${'a'.repeat(64)}`).sha256, 'a'.repeat(64));
  assert.throws(() => parseLink('github:joana'), (e) => e instanceof LinkError && e.kind === 'linkBad');
  assert.throws(() => parseLink('https://example.org/x.evlib'), (e) => e.kind === 'linkOrigin');
  assert.equal(isLink('github:a/b@c/d.evlib'), true); assert.equal(isLink('lib/x.evlib'), false);
});

test('the pre-pass reads a library link only when asked (the page that downloads it), by the address as written', async () => {
  const t = MAIN(URL1);
  assert.deepEqual(fileRefs(t), []); assert.deepEqual(fileRefs(t, { links: true }), [URL1]);
  const asked = [];
  const r = await collectFilesAsync(t, { links: true, read: async (p) => { asked.push(p); return p === URL1 ? LIB : null; } });
  assert.deepEqual(asked, [URL1]); assert.deepEqual(Object.keys(r.files), [URL1]);
});

test('downloaded, the library simulates as a local one, and the result says it came by link, with its hash', () => {
  const r = compile(MAIN(URL1), { [URL1]: LIB });
  assert.deepEqual(errors(r), []);
  assert.deepEqual(r.model.netlist.components.find((c) => c.id === 'X1').type, 'sub.lib_dobro');
  assert.deepEqual(r.ir.dependencies, [{ path: URL1, sha256: sha256Text(LIB), library: true, link: true }]);
});

test('sha256= fixes the content: another file at the same address is refused with the reason, never used', () => {
  assert.deepEqual(errors(compile(MAIN(URL1, `, sha256='${sha256Text(LIB)}'`), { [URL1]: LIB })), []);
  const bad = errors(compile(MAIN(URL1, `, sha256='${'0'.repeat(64)}'`), { [URL1]: LIB }));
  assert.ok(bad.some((e) => e[0] === 'E119' && e[1] === 3 && /o arquivo do link mudou/.test(e[2])), JSON.stringify(bad));
});

test('not downloaded (no network, a folder that does not fetch): a reference, as without the folder', () => {
  const r = compile(MAIN(URL1), {});
  assert.deepEqual(r.problems.engine.map((e) => [e.code, e.kind]), [['E116', 'library']]);
  assert.deepEqual(r.problems.validation.filter((i) => i.severity === 'error'), []);
});

test('single package: the copy of the link goes inside the model, for offline use; a file that is not the one of sha256= stays out', () => {
  const p = packModel(MAIN(URL1, `, sha256='${sha256Text(LIB)}'`), { files: { [URL1]: LIB } });
  assert.deepEqual(p.packed.map((x) => [x.path, x.component]), [[URL1, 'dobro']]);
  assert.deepEqual(errors(compile(p.text)), []);
  assert.deepEqual(packModel(MAIN(URL1, `, sha256='${'0'.repeat(64)}'`), { files: { [URL1]: LIB } }).refused.map((x) => x.ref), [URL1]);
});

test('the download keeps the three origins and the size limit of «Abrir de link»', async () => {
  const fetch = async (u) => ({ ok: true, url: u, status: 200, headers: new Map(), body: new Blob([LIB]).stream() });
  assert.equal((await fetchLinkedText('github:joana/eevl-lib@v1.0/ganhos.evlib', { fetch })).text, LIB);
  await assert.rejects(fetchLinkedText('https://example.org/ganhos.evlib', { fetch }), (e) => e.kind === 'linkOrigin');
});

test('two scopes, one alias: a submodel line refused by sha256= hides the outer library, in the reading and in the single package', () => {
  const URL2 = 'https://raw.githubusercontent.com/joana/eevl-lib/v2.0/ganhos.evlib';
  const base = MAIN(URL1), t = base.slice(0, base.lastIndexOf('end\n')) + `  model sub
    lib = library('${URL2}', sha256='${'0'.repeat(64)}')
    ports
      u = input()
      y = output()
    end
    netlist
      Q = lib.dobro(u=u, y=y)
    end
  end
end
`;
  const files = { [URL1]: LIB, [URL2]: LIB.replace('K=2', 'K=7') }, line = (s) => t.split('\n').findIndex((l) => l.includes(s)) + 1;
  const r = compile(t, files), all = [...r.problems.validation, ...r.problems.engine];
  assert.ok(all.some((i) => i.code === 'E119' && i.line === line("sha256='000")), 'the refused pin says why');
  assert.ok(all.some((i) => /lib\.dobro/.test(i.message) && i.line === line('Q = lib.dobro')), 'and lib.dobro inside is not the one of the outer library');
  const p = packModel(t, { files });
  assert.match(p.text, /Q = lib\.dobro\(u=u, y=y\)/);
  assert.match(p.text, /X1 = dobro\(u=u, y=y\)/);
  assert.deepEqual(p.refused.map((x) => x.ref), [URL2]);
});
