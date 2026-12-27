// The files a model brings by link (docs/evlm/PLANO.md, etapa 15): `files` with `limit_h = remote('https://.../limit.h', name='limit.h', sha256='...')`. An independent
// mechanism: the page downloads the text files when it opens the model, from the three origins of «Abrir de link», checks the optional sha256=, and puts them in the model
// that declares them as fences. A .wasm never goes into the model: it stays in the project folder (Lucas, 27/12/2026), and whoever uses it downloads and checks it with
// checkRemote. The blocks that use these files (C Code Block, BlackBox) are another stack's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRemote, isFolderOnly, packRemoteFiles, remoteFiles } from '../assets/js/evlm/pack.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { fetchLinkedText } from '../assets/js/remote-file.js';

const H = '#define LIM 5.0f\n';
const URLH = 'https://raw.githubusercontent.com/joana/eevl-lib/v1.0/c/limit.h', URLW = 'https://raw.githubusercontent.com/joana/eevl-lib/v1.0/box.wasm';
const MODEL = (pinH = '') => `evlm 1
model t
  files
    limit_h = remote('${URLH}', name='limit.h'${pinH})
    box = remote('${URLW}', name='box.wasm')
    priv = remote('github:joana/privado@v1/obs.h', name='obs.h', auth='github')
  end
  netlist
    K1 = constant(y=u, value=3)
    PY = probe(u=u, name='y')
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
end
`;
const filesOf = (text, model) => { const r = compileEvlm(text, { engine: FASTSIM_ENGINE }); return r.ir.models[model ?? r.ir.root].code.files; };

test('the files of the section files, with their names, the optional sha256= and the model that declares them', () => {
  assert.deepEqual(remoteFiles(MODEL(`, sha256='${'a'.repeat(64)}'`)).map(({ url, name, sha256, auth, model }) => [url, name, sha256, auth, model]),
    [[URLH, 'limit.h', 'a'.repeat(64), '', 't'], [URLW, 'box.wasm', '', '', 't'], ['github:joana/privado@v1/obs.h', 'obs.h', '', 'github', 't']]);
});

test('downloaded, a text file becomes a fence of the model; a .wasm stays in the folder and never goes into the model', () => {
  const p = packRemoteFiles(MODEL(), { [URLH]: { text: H }, [URLW]: { text: 'nunca' } });
  assert.deepEqual(p.packed.map((x) => [x.name, x.sha256]), [['limit.h', sha256Text(H)]]);
  assert.deepEqual(p.folderOnly, ['box.wasm']);
  assert.deepEqual(p.left, ['obs.h'], 'a private repository is not read (etapa 18)');
  assert.doesNotMatch(p.text, /base64|file=box\.wasm/);
  assert.match(p.text, /^ {4}limit_h = remote\('https:\/\/raw[^\n]*\)$/m, 'the link stays: it says where the copy comes from (Decisão 24)');
  assert.deepEqual(remoteFiles(p.text).map((f) => [f.name, f.fenced]), [['limit.h', true], ['box.wasm', false], ['obs.h', false]]);
  assert.equal(packRemoteFiles(p.text, { [URLH]: { text: 'outro' } }).text, p.text, 'opening again keeps the fence the model has');
  assert.deepEqual(filesOf(p.text), { 'limit.h': '#define LIM 5.0f' });
  assert.equal(isFolderOnly('observer.wasm'), true); assert.equal(isFolderOnly('limit.h'), false); assert.equal(isFolderOnly('main.c'), false);
});

test('sha256= is optional; written, it fixes the content: another file at the address stays a link', () => {
  assert.deepEqual(packRemoteFiles(MODEL(`, sha256='${sha256Text(H)}'`), { [URLH]: { text: H } }).packed.map((x) => x.name), ['limit.h']);
  assert.deepEqual(packRemoteFiles(MODEL(`, sha256='${'0'.repeat(64)}'`), { [URLH]: { text: H } }).left, ['limit.h', 'obs.h']);
  const decl = remoteFiles(MODEL(`, sha256='${sha256Text(H)}'`))[0];
  assert.deepEqual(checkRemote(decl, H), { ok: true, sha256: sha256Text(H) });
  assert.deepEqual(checkRemote(decl, 'outro'), { ok: false, sha256: sha256Text('outro'), reason: 'hash' });
  assert.deepEqual(checkRemote({ ...decl, sha256: '' }, 'outro'), { ok: true, sha256: sha256Text('outro') });
  assert.deepEqual(checkRemote(decl, undefined), { ok: false, sha256: '', reason: 'missing' });
});

test('a binary for the folder comes as bytes, and its sha256 is the one of the bytes (checkRemote and #sha256= of the link)', async () => {
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 255]);
  const fetch = async (u) => ({ ok: true, url: u, status: 200, headers: new Map(), body: new Blob([bytes]).stream() });
  const r = await fetchLinkedText(`${URLW}#sha256=${sha256Text(bytes)}`, { fetch, bytes: true });
  assert.deepEqual([...r.bytes], [...bytes]); assert.equal(r.text, undefined);
  await assert.rejects(fetchLinkedText(`${URLW}#sha256=${'0'.repeat(64)}`, { fetch, bytes: true }), (e) => e.kind === 'linkHash');
  assert.equal(checkRemote({ sha256: sha256Text(bytes) }, bytes).ok, true);
});

const TWO = (urlB) => `evlm 1
model t
  netlist
    K1 = constant(y=u, value=3)
    PA = probe(u=u, name='a')
  end
  model sa
    files
      h = remote('${URLH}', name='limit.h')
    end
  end
  model sb
    files
      h = remote('${urlB}', name='limit.h')
    end
  end
end
`;

test('two submodels with the same name= and different addresses: each one gets its own file, in its own model', () => {
  const URLB = URLH.replace('v1.0', 'v2.0'), t = TWO(URLB);
  assert.deepEqual(remoteFiles(t).map((f) => [f.model, f.name, f.url]), [['sa', 'limit.h', URLH], ['sb', 'limit.h', URLB]]);
  const p = packRemoteFiles(t, { [URLH]: { text: '#define LIM 1.0f\n' }, [URLB]: { text: '#define LIM 2.0f\n' } });
  assert.deepEqual(p.packed.map((x) => [x.model, x.name, x.sha256]), [['sa', 'limit.h', sha256Text('#define LIM 1.0f\n')], ['sb', 'limit.h', sha256Text('#define LIM 2.0f\n')]]);
  assert.match(p.text, /\n {4}```c file=limit\.h\n#define LIM 1\.0f\n```\n {2}end\n {2}model sb/, 'inside sa, before its end');
  assert.deepEqual([filesOf(p.text, 'sa'), filesOf(p.text, 'sb')], [{ 'limit.h': '#define LIM 1.0f' }, { 'limit.h': '#define LIM 2.0f' }]);
});

test('the same name with two addresses in one model is refused and stays as it was', () => {
  const t = MODEL().replace('    box = remote(', `    other = remote('${URLH.replace('v1.0', 'v9')}', name='limit.h')\n    box = remote(`);
  const p = packRemoteFiles(t, { [URLH]: { text: H }, [URLH.replace('v1.0', 'v9')]: { text: '#define LIM 9.0f\n' } });
  assert.deepEqual(p.collisions.map((c) => [c.model, c.name, c.urls.length]), [['t', 'limit.h', 2]]);
  assert.doesNotMatch(p.text, /```c file=limit\.h/);
});

test('a text file with CRLF: sha256= is the one of what was downloaded, and the fence has LF lines', () => {
  const crlf = '#define LIM 5.0f\r\n// fim\r\n';
  const p = packRemoteFiles(MODEL(`, sha256='${sha256Text(crlf)}'`), { [URLH]: { text: crlf } });
  assert.deepEqual(p.packed.map((x) => [x.name, x.sha256]), [['limit.h', sha256Text(crlf)]]);
  assert.match(p.text, /```c file=limit\.h\n#define LIM 5\.0f\n\/\/ fim\n```/);
  assert.doesNotMatch(p.text, /\r/);
  assert.deepEqual(filesOf(p.text), { 'limit.h': '#define LIM 5.0f\n// fim' });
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
