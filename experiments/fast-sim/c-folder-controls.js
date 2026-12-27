// The "project folder" half of the C Code Block panel (c-function-panel.js): choose the .c of the folder, open it (and the headers it includes) in the editor,
// embed a copy in the model, save the embedded copy to the folder and export the compiled .wasm. Nothing is synchronized by itself: a block has ONE active
// source (`file` set = the folder, empty = the copy inside the model) and editing changes only that one; an embedded copy remembers where it came from (`cFrom`)
// and says so when the file of the folder is different.
import {openCodeEditorWindow} from '../../assets/js/ui/code-editor-window.js';
import {collectCProject, joinPath} from '../../assets/js/fastsim/folder-sources.js';
import {stringifyCFiles, cFunctionJob, cFunctionDiagnostics} from '../../assets/js/fastsim/c-function.js';

const dirOf = (p) => p.split('/').slice(0, -1).join('/');
const stem = (p) => p.split('/').at(-1).replace(/\.c$/i, '');

/**
 * deps: {folder, tr (t), h, get, set, apply, comp, say, createCCompiler, showError, embeddedFiles(): {cMain, cFiles} of the copy in the model, setEmbedded({cMain, cFiles, cFrom}), onMode()}
 * Returns {element, refresh(), diffNotice(): Promise<string>}.
 */
export function createCFolderControls({folder, t, h, get, set, apply, comp, say, createCCompiler, showError, embeddedFiles, setEmbedded, onMode}) {
  const status = h('p', {class: 'eev-field-hint', role: 'status'});
  const setStatus = (m) => { status.textContent = m; say?.(m); };
  const select = h('select', {class: 'eev-input', 'aria-label': t('cfunc.pickFile')});
  const headers = h('div', {class: 'fs-cf-tabs', 'aria-label': t('cfunc.headers')});
  const btn = (key, run) => { const b = h('button', {type: 'button', class: 'eev-btn', text: t(key)}); b.addEventListener('click', run); return b; };
  const hasFolder = () => !!folder?.hasFolder?.();
  const current = () => String(get('file') ?? '').trim();

  async function refresh() {
    const list = hasFolder() ? (await folder.listPaths((n) => /\.c$/i.test(n))).sort() : [];
    const cur = current(), opts = [''].concat(list.includes(cur) || !cur ? list : [cur, ...list]);
    select.replaceChildren(...opts.map((p) => h('option', {value: p, text: p || t('cfunc.none')})));
    select.value = cur;
    headers.replaceChildren();
    if (!hasFolder()) { setStatus(t('cfunc.noFolderOpen')); return; }
    if (!cur) return;
    try {
      const {cFiles} = await collectCProject(cur, folder);
      const names = Object.keys(cFiles).filter((n) => n !== cur);
      if (names.length) headers.append(h('span', {class: 'eev-field-hint', text: t('cfunc.headers')}), ...names.map((n) => { const b = h('button', {type: 'button', class: 'fs-cf-tab', text: n}); b.addEventListener('click', () => openEditor(n)); return b; }));
      status.textContent = '';
    } catch (e) { setStatus(String(e.message)); }
  }
  select.addEventListener('change', () => { set('file', select.value); apply(); refresh(); onMode?.(); });

  async function openEditor(path = current()) {
    if (!path) { setStatus(t('cfunc.pickFirst')); return; }
    const text = await folder.readPath(path);
    if (typeof text !== 'string') { setStatus(t('cfunc.missing', {path})); return; }
    let latest = text;
    const win = await openCodeEditorWindow({title: `${path} — ${comp.id}`, text, language: 'c', label: t('cfunc.code'), closeLabel: t('inspector.close'), onChange: (x) => { latest = x; },
      onClose: () => { refresh(); },
      actions: [{label: t('cfunc.saveFile'), run: async (x, st) => { try { await folder.writePath(path, x); latest = x; st(t('cfunc.savedFile', {path})); } catch { st(t('cfunc.saveFailed', {path})); } }},
        {label: t('simpleC.compile'), run: async (x, st) => { try { await folder.writePath(path, x); await compile(st); } catch (e) { st(String(e.message ?? e)); } }}]});
    return win;
  }

  async function projectJob() {
    const {cMain, cFiles} = await collectCProject(current(), folder);
    return {cMain, cFiles, job: cFunctionJob({...Object.fromEntries(['Ts', 'slowRatio', 'nin', 'nout', 'inNames', 'outNames', 'parNames', 'args'].map((k) => [k, get(k)])), cMain, cFiles: stringifyCFiles(cFiles)})};
  }
  async function compile(onStatus = () => {}) {
    if (!current() || !hasFolder()) { setStatus(t('cfunc.pickFirst')); return null; }
    if (!apply()) return null;
    let p; try { p = await projectJob(); } catch (e) { const m = String(e.message ?? e); setStatus(t('simpleC.error', {message: m})); onStatus(status.textContent); showError(m); return null; }
    const compiler = createCCompiler(); setStatus(t('simpleC.compiling')); onStatus(status.textContent);
    try {
      const r = await compiler.compile(p.job);
      if (r.exitCode !== 0 || !r.wasm) throw new Error(r.stderr || r.stdout || 'Compilation failed');
      setStatus(t('simpleC.success')); onStatus(status.textContent); return r.wasm;
    } catch (e) { const m = cFunctionDiagnostics(String(e?.message ?? e)); setStatus(t('simpleC.error', {message: m})); onStatus(status.textContent); showError(m); return null; }
    finally { compiler.dispose(); }
  }
  const exportBtn = btn('cfunc.exportWasm', async () => {
    const wasm = await compile(); if (!wasm) return;
    const path = joinPath(dirOf(current()), `${stem(current())}.wasm`);
    try { await folder.writePath(path, wasm); setStatus(t('cfunc.exported', {path})); } catch { setStatus(t('cfunc.saveFailed', {path})); }
  });
  const embedBtn = btn('cfunc.embed', async () => {
    if (!current()) { setStatus(t('cfunc.pickFirst')); return; }
    try { const {cMain, cFiles} = await collectCProject(current(), folder); setEmbedded({cMain, cFiles, cFrom: cMain}); setStatus(t('cfunc.embedded', {count: Object.keys(cFiles).length})); } catch (e) { setStatus(String(e.message ?? e)); }
  });
  const element = h('div', {class: 'fs-cf-folder'}, select, btn('cfunc.refresh', refresh), btn('cfunc.openEditor', () => openEditor()), btn('simpleC.compile', () => compile()), exportBtn, embedBtn, headers, status);

  /** Embedded copy -> folder: the files are written under the folder of `cFrom` (or the root) and the block starts to read them from there. */
  async function saveToFolder() {
    if (!hasFolder()) { setStatus(t('cfunc.noFolderOpen')); return false; }
    const {cMain, cFiles} = embeddedFiles(), from = String(get('cFrom') || cMain);
    const dir = dirOf(from), written = [];
    const raw = globalThis.prompt?.(t('cfunc.savePath'), from); if (raw === null || raw === undefined) return false;
    const target = joinPath('', raw.trim()), base = target ? dirOf(target) : null;
    if (!target || !/\.c$/.test(target)) { setStatus(t('cfunc.badPath', {path: raw})); return false; }
    try {
      for (const [n, text] of Object.entries(cFiles)) { const p = joinPath(base, n === cMain ? target.split('/').at(-1) : n); if (!p) throw new Error(n); await folder.writePath(p, text); written.push(p); }
    } catch { setStatus(t('cfunc.saveFailed', {path: target})); return false; }
    set('file', target); set('cFrom', ''); apply(); setStatus(t('cfunc.savedCount', {count: written.length, path: target})); return true;
  }
  /** One line when the embedded copy came from a file of the folder that is now different (empty otherwise). */
  async function diffNotice() {
    const from = String(get('cFrom') ?? '').trim();
    if (!from || !hasFolder()) return '';
    const text = await folder.readPath(from), copy = embeddedFiles();
    if (typeof text !== 'string') return t('cfunc.originGone', {path: from});
    return text === copy.cFiles[copy.cMain] ? '' : t('cfunc.differs', {path: from});
  }
  return {element, refresh, diffNotice, saveToFolder};
}
