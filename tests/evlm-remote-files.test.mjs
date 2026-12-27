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
  const p = packRemoteFiles(MODEL(), { 'limit.h': { text: H }, 'box.wasm': { bytes: box.wasm } });
  assert.deepEqual(p.packed.map((x) => [x.name, x.sha256]), [['limit.h', sha256Text(H)], ['box.wasm', sha256Text(box.wasm)]]);
  assert.deepEqual(p.left, ['obs.wasm'], 'a private repository is not read (etapa 18)');
  assert.match(p.text, /^ {4}limit_h = remote\('https:\/\/raw[^\n]*\)$/m, 'the link stays: it says where the copy comes from');
  assert.equal(packRemoteFiles(p.text, { 'limit.h': { text: 'outro' }, 'box.wasm': { bytes: box.wasm } }).text, p.text, 'opening again keeps the fences the model has');
  assert.match(p.text, /```base64 file=box\.wasm\n/);
  const r = compileEvlm(p.text, { engine: FASTSIM_ENGINE });
  assert.deepEqual(r.problems.engine, []); assert.deepEqual(r.problems.validation.filter((i) => i.severity === 'error'), []);
  await buildSimpleC(r.model, (job) => compileWithWcc(job, wcc()));
  const s = (await runModel(r.model, {}, { loader })).signals;
  assert.equal(s.y.at(-1), 5); assert.equal(s.z.at(-1), 13);
});

test('sha256= fixes the content: another file at the address stays a link', () => {
  assert.deepEqual(packRemoteFiles(MODEL(`, sha256='${sha256Text(H)}'`), { 'limit.h': { text: H } }).packed.map((x) => x.name), ['limit.h']);
  assert.deepEqual(packRemoteFiles(MODEL(`, sha256='${'0'.repeat(64)}'`), { 'limit.h': { text: H } }).left, ['limit.h', 'box.wasm', 'obs.wasm']);
});

test('a binary comes as bytes, and its #sha256= is the one of the bytes', async () => {
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 255]);
  const fetch = async (u) => ({ ok: true, url: u, status: 200, headers: new Map(), body: new Blob([bytes]).stream() });
  const r = await fetchLinkedText(`${URLW}#sha256=${sha256Text(bytes)}`, { fetch, bytes: true });
  assert.deepEqual([...r.bytes], [...bytes]); assert.equal(r.text, undefined);
  await assert.rejects(fetchLinkedText(`${URLW}#sha256=${'0'.repeat(64)}`, { fetch, bytes: true }), (e) => e.kind === 'linkHash');
});
