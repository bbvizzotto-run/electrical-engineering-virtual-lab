// The files a model brings by link (docs/evlm/PLANO.md, etapa 15): `files` with `limit_h = remote('https://.../limit.h', name='limit.h', sha256='...')`. The FastSim
// downloads them when it opens the model, from the three origins of «Abrir de link», and puts them in the model as fences, so the c_function and the blackbox
// that use them run, offline too. A file whose content is not the one of `sha256=`, or of a private repository, stays as a link.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packRemoteFiles, remoteFiles } from '../assets/js/evlm/pack.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { fetchLinkedText } from '../assets/js/remote-file.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { simpleCSource, simpleCEntryPoints } from '../assets/js/fastsim/simple-c.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-remote-')));
let wccFiles;
const wcc = () => (wccFiles ??= { wasmBytes: readFileSync(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url)), sysroot: JSON.parse(readFileSync(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url), 'utf8')) });
const H = '#define LIM 5.0f\n';
const URLH = 'https://raw.githubusercontent.com/joana/eevl-lib/v1.0/c/limit.h', URLW = 'https://raw.githubusercontent.com/joana/eevl-lib/v1.0/box.wasm';
const MODEL = (pinH = '', extra = '') => `evlm 1
model t
  files
    limit_h = remote('${URLH}', name='limit.h'${pinH})
    box = remote('${URLW}', name='box.wasm')
    priv = remote('github:joana/privado@v1/obs.wasm', name='obs.wasm', auth='github')
  end
  netlist
    K1 = constant(y=u, value=3)
    L1 = c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y], Ts=1e-5)
    B1 = blackbox(file='box.wasm', inputs=[u], outputs=[z], Ts=1e-5)
    PY = probe(u=y, name='y')
    PZ = probe(u=z, name='z')${extra}
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
  \`\`\`c file=limit.c
  #include "limit.h"
  float limit(float x) { float v = 2.0f * x; return v > LIM ? LIM : v; }
  \`\`\`
end
`;

test('the files of the section files, with their names and what fixes them', () => {
  assert.deepEqual(remoteFiles(MODEL(`, sha256='${'a'.repeat(64)}'`)).map(({ url, name, sha256, auth }) => [url, name, sha256, auth]),
    [[URLH, 'limit.h', 'a'.repeat(64), ''], [URLW, 'box.wasm', '', ''], ['github:joana/privado@v1/obs.wasm', 'obs.wasm', '', 'github']]);
});

test('downloaded, they become fences of the model: the c_function and the blackbox run, and nothing is read again', async () => {
  const box = await compileWithWcc({ files: { 'controller.c': simpleCSource('y1 = x1 + 10.0f;', 1, 1) }, entryPoints: simpleCEntryPoints, noMain: true }, wcc());
  assert.equal(box.exitCode, 0, box.stderr);
  const before = compileEvlm(MODEL(), { engine: FASTSIM_ENGINE });
  assert.deepEqual(before.problems.engine.map((e) => [e.kind, e.line]), [['cfunction', 10], ['cfunction', 11]], 'not downloaded: they say why');
  const p = packRemoteFiles(MODEL(), { [URLH]: { text: H }, [URLW]: { bytes: box.wasm } });
  assert.deepEqual(p.packed.map((x) => [x.name, x.sha256]), [['limit.h', sha256Text(H)], ['box.wasm', sha256Text(box.wasm)]]);
  assert.deepEqual(p.left, ['obs.wasm'], 'a private repository is not read (etapa 18)');
  assert.match(p.text, /^ {4}% limit_h = remote\('https:\/\/raw[^\n]*\(no arquivo: sha256=[0-9a-f]{64}\)$/m);
  assert.match(p.text, /```base64 file=box\.wasm\n/);
  const r = compileEvlm(p.text, { engine: FASTSIM_ENGINE });
  assert.deepEqual(r.problems.engine, []); assert.deepEqual(r.problems.validation.filter((i) => i.severity === 'error'), []);
  await buildSimpleC(r.model, (job) => compileWithWcc(job, wcc()));
  const s = (await runModel(r.model, {}, { loader })).signals;
  assert.equal(s.y.at(-1), 5); assert.equal(s.z.at(-1), 13);
});

test('sha256= fixes the content: another file at the address stays a link', () => {
  assert.deepEqual(packRemoteFiles(MODEL(`, sha256='${sha256Text(H)}'`), { [URLH]: { text: H } }).packed.map((x) => x.name), ['limit.h']);
  assert.deepEqual(packRemoteFiles(MODEL(`, sha256='${'0'.repeat(64)}'`), { [URLH]: { text: H } }).left, ['limit.h', 'box.wasm', 'obs.wasm']);
});

test('a binary comes as bytes, and its #sha256= is the one of the bytes', async () => {
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 255]);
  const fetch = async (u) => ({ ok: true, url: u, status: 200, headers: new Map(), body: new Blob([bytes]).stream() });
  const r = await fetchLinkedText(`${URLW}#sha256=${sha256Text(bytes)}`, { fetch, bytes: true });
  assert.deepEqual([...r.bytes], [...bytes]); assert.equal(r.text, undefined);
  await assert.rejects(fetchLinkedText(`${URLW}#sha256=${'0'.repeat(64)}`, { fetch, bytes: true }), (e) => e.kind === 'linkHash');
});

// Review of the PR (27/12/2026): each declaration is of its own model, and a text file with CRLF.
const TWO = (urlB, nameB = 'limit.h') => `evlm 1
model t
  netlist
    K1 = constant(y=u, value=3)
    A = sa(u=u, y=ya)
    B = sb(u=u, y=yb)
    PA = probe(u=ya, name='a')
    PB = probe(u=yb, name='b')
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
  model sa
    ports
      u = input()
      y = output()
    end
    files
      h = remote('${URLH}', name='limit.h')
    end
    netlist
      L = c_function(fn=lim, file='f.c', inputs=[u], outputs=[y], Ts=1e-5)
    end
    \`\`\`c file=f.c
    #include "limit.h"
    float lim(float x) { return x > LIM ? LIM : x; }
    \`\`\`
  end
  model sb
    ports
      u = input()
      y = output()
    end
    files
      h = remote('${urlB}', name='${nameB}')
    end
    netlist
      L = c_function(fn=lim, file='f.c', inputs=[u], outputs=[y], Ts=1e-5)
    end
    \`\`\`c file=f.c
    #include "limit.h"
    float lim(float x) { return x > LIM ? LIM : x; }
    \`\`\`
  end
end
`;

test('two submodels with the same name= and different addresses: each one gets its own file, in its own model, and runs with it', async () => {
  const URLB = URLH.replace('v1.0', 'v2.0'), t = TWO(URLB);
  assert.deepEqual(remoteFiles(t).map((f) => [f.model, f.name, f.url]), [['sa', 'limit.h', URLH], ['sb', 'limit.h', URLB]]);
  const p = packRemoteFiles(t, { [URLH]: { text: '#define LIM 1.0f\n' }, [URLB]: { text: '#define LIM 2.0f\n' } });
  assert.deepEqual(p.packed.map((x) => [x.model, x.name, x.sha256]), [['sa', 'limit.h', sha256Text('#define LIM 1.0f\n')], ['sb', 'limit.h', sha256Text('#define LIM 2.0f\n')]]);
  assert.equal(p.text.match(/```c file=limit\.h/g).length, 2);
  assert.match(p.text, /\n {4}```c file=limit\.h\n#define LIM 1\.0f\n```\n {2}end\n {2}model sb/, 'inside sa, before its end');
  const r = compileEvlm(p.text, { engine: FASTSIM_ENGINE });
  assert.deepEqual([...r.problems.engine, ...r.problems.validation.filter((i) => i.severity === 'error')], []);
  await buildSimpleC(r.model, (job) => compileWithWcc(job, wcc()));
  const s = (await runModel(r.model, {}, { loader })).signals;
  assert.deepEqual([s.a.at(-1), s.b.at(-1)], [1, 2]);
});

test('the same name with two addresses in one model is refused and stays as it was', () => {
  const t = MODEL().replace("    box = remote(", `    other = remote('${URLH.replace('v1.0', 'v9')}', name='limit.h')\n    box = remote(`);
  const p = packRemoteFiles(t, { [URLH]: { text: H }, [URLH.replace('v1.0', 'v9')]: { text: '#define LIM 9.0f\n' } });
  assert.deepEqual(p.collisions.map((c) => [c.model, c.name, c.urls.length]), [['t', 'limit.h', 2]]);
  assert.doesNotMatch(p.text, /```c file=limit\.h/);
});

test('a text file with CRLF: sha256= is the one of what was downloaded, the fence has LF lines, and it runs', async () => {
  const crlf = '#define LIM 5.0f\r\n// fim\r\n';
  const p = packRemoteFiles(MODEL(`, sha256='${sha256Text(crlf)}'`), { [URLH]: { text: crlf } });
  assert.deepEqual(p.packed.map((x) => [x.name, x.sha256]), [['limit.h', sha256Text(crlf)]]);
  assert.match(p.text, /```c file=limit\.h\n#define LIM 5\.0f\n\/\/ fim\n```/);
  assert.doesNotMatch(p.text, /\r/);
  const r = compileEvlm(p.text.replace(/\n {4}B1 = blackbox[^\n]*/, '').replace(/\n {4}PZ = [^\n]*/, ''), { engine: FASTSIM_ENGINE });
  assert.deepEqual([...r.problems.engine, ...r.problems.validation.filter((i) => i.severity === 'error')], []);
  await buildSimpleC(r.model, (job) => compileWithWcc(job, wcc()));
  assert.equal((await runModel(r.model, {}, { loader })).signals.y.at(-1), 5);
});

test('remote names ignore query and fragment, and private declarations stay unresolved even with a shared URL', () => {
  const url = 'https://raw.githubusercontent.com/owner/repo/main/limit.h?v=1#section';
  const src = `evlm 1
model t
  files
    pub = remote('${url}')
    priv = remote('${url}', name='private.h', auth='github')
  end
end
`;
  assert.deepEqual(remoteFiles(src).map((f) => f.name), ['limit.h', 'private.h']);
  const r = packRemoteFiles(src, { [url]: {text: '#define LIM 5'} });
  assert.deepEqual(r.packed.map((f) => f.name), ['limit.h']);
  assert.deepEqual(r.left, ['private.h']);
  assert.doesNotMatch(r.text, /file=private\.h/);
});
