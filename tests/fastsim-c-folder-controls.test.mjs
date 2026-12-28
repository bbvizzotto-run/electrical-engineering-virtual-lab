// Embedded <-> folder round trips of the C Code Block: the tree keeps its shape on save, a changed header (of any folder) is noticed, names that repeat are not mixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDiff, relocateProject, collectCProject} from '../assets/js/fastsim/folder-sources.js';

const node = () => { const n = {children: [], textContent: '', value: '', listeners: {}, addEventListener(e, f) { this.listeners[e] = f; }, append(...k) { this.children.push(...k); }, replaceChildren(...k) { this.children = k; }}; return n; };
const h = (tag, attrs = {}, ...kids) => Object.assign(node(), {tag, textContent: attrs.text ?? ''}, {children: kids});
const memFolder = (files) => ({hasFolder: () => true, readPath: async (p) => (typeof files[p] === 'string' ? files[p] : null), writePath: async (p, t) => { files[p] = t; }, listPaths: async () => Object.keys(files).filter((n) => n.endsWith('.c'))});
const PROJECT = {cMain: 'ctl/main.c', cFiles: {'ctl/main.c': '#include "gain.h"\n#include "root.h"\n', 'ctl/gain.h': '#define G 1\n', 'root.h': '#define R 1\n'}};

test('projectDiff: changes, additions and removals; same name in two folders is not confused', () => {
  assert.deepEqual(projectDiff({'a/x.h': '1', 'b/x.h': '2'}, {'a/x.h': '1', 'b/x.h': '2'}), []);
  assert.deepEqual(projectDiff({'a/x.h': '1', 'b/x.h': '2'}, {'a/x.h': '1', 'b/x.h': '3'}), ['b/x.h']);
  assert.deepEqual(projectDiff({'a.c': 'x'}, {'a.c': 'x', 'new.h': ''}), ['new.h']);
  assert.deepEqual(projectDiff({'a.c': 'x', 'old.h': ''}, {'a.c': 'x'}), ['old.h']);
});
test('relocateProject: same target = same paths; a new main takes its folder along; the root headers stay', () => {
  const same = relocateProject(PROJECT, 'ctl/main.c');
  assert.deepEqual(Object.keys(same.files).sort(), ['ctl/gain.h', 'ctl/main.c', 'root.h']);
  const moved = relocateProject(PROJECT, 'novo/sub/principal.c');
  assert.equal(moved.main, 'novo/sub/principal.c');
  assert.deepEqual(Object.keys(moved.files).sort(), ['novo/sub/gain.h', 'novo/sub/principal.c', 'root.h']);
  const flat = relocateProject({cMain: 'main.c', cFiles: {'main.c': '', 'inc/g.h': ''}}, 'x/main.c');
  assert.deepEqual(Object.keys(flat.files).sort(), ['x/inc/g.h', 'x/main.c']);
  assert.throws(() => relocateProject({cMain: 'a/main.c', cFiles: {'a/main.c': '', 'a/x.h': '1', 'x.h': '2'}}, 'main.c'), /both be saved/);
  assert.throws(() => relocateProject(PROJECT, 'x.txt'), /\.c file/);
});
test('saveToFolder keeps the hierarchy (the bug: ctl/ctl/gain.h) and the folder project compiles back to the same files', async () => {
  const {createCFolderControls} = await import('../experiments/fast-sim/c-folder-controls.js');
  const disk = {'ctl/gain.h': '#define G 0\n'}, params = {cFrom: 'ctl/main.c', file: ''};
  const prompts = [], confirms = [];
  globalThis.prompt = (_m, def) => { prompts.push(def); return def; };
  globalThis.confirm = (m) => { confirms.push(m); return true; };
  const fc = createCFolderControls({folder: memFolder(disk), t: (k) => k, h, get: (k) => params[k], set: (k, v) => { params[k] = v; }, apply() {}, comp: {id: 'C1'}, say() {}, createCCompiler() {}, showError() {}, embeddedFiles: () => PROJECT, setEmbedded() {}, onMode() {}});
  assert.equal(await fc.saveToFolder(), true);
  assert.deepEqual(Object.keys(disk).sort(), ['ctl/gain.h', 'ctl/main.c', 'root.h']);
  assert.equal(disk['ctl/gain.h'], '#define G 1\n'); assert.equal(confirms.length, 1, 'the old gain.h had other text: confirmed');
  assert.equal(params.file, 'ctl/main.c'); assert.equal(params.cFrom, '');
  const back = await collectCProject('ctl/main.c', memFolder(disk));
  assert.deepEqual(projectDiff(back.cFiles, PROJECT.cFiles), []);
  // declined overwrite writes nothing
  const disk2 = {'ctl/gain.h': 'other'}; globalThis.confirm = () => false; params.file = ''; params.cFrom = 'ctl/main.c';
  const fc2 = createCFolderControls({folder: memFolder(disk2), t: (k) => k, h, get: (k) => params[k], set: (k, v) => { params[k] = v; }, apply() {}, comp: {id: 'C1'}, say() {}, createCCompiler() {}, showError() {}, embeddedFiles: () => PROJECT, setEmbedded() {}, onMode() {}});
  assert.equal(await fc2.saveToFolder(), false); assert.deepEqual(Object.keys(disk2), ['ctl/gain.h']);
});
test('diffNotice notices a change of one header only, and a header that appeared or disappeared', async () => {
  const {createCFolderControls} = await import('../experiments/fast-sim/c-folder-controls.js');
  const mk = (disk, copy) => createCFolderControls({folder: memFolder(disk), t: (k, p) => `${k}:${p?.files ?? p?.path ?? ''}`, h, get: (k) => ({cFrom: 'ctl/main.c'})[k], set() {}, apply() {}, comp: {id: 'C1'}, say() {}, createCCompiler() {}, showError() {}, embeddedFiles: () => copy, setEmbedded() {}, onMode() {}});
  const disk = {...PROJECT.cFiles};
  assert.equal(await mk(disk, PROJECT).diffNotice(), '');
  disk['ctl/gain.h'] = '#define G 2\n';
  assert.equal(await mk(disk, PROJECT).diffNotice(), 'cfunc.differs:ctl/gain.h');
  disk['ctl/gain.h'] = PROJECT.cFiles['ctl/gain.h']; disk['ctl/main.c'] += '#include "extra.h"\n'; disk['ctl/extra.h'] = '';
  assert.match(await mk(disk, PROJECT).diffNotice(), /ctl\/extra\.h.*ctl\/main\.c|ctl\/extra\.h/);
  delete disk['ctl/main.c'];
  assert.match(await mk(disk, PROJECT).diffNotice(), /originGone/);
});
