// Inspector panel of the C Code Block (`c_function`): the files of the project in tabs (the main .c and the headers), one CodeMirror editor, the
// buttons to add, rename, delete and import files, to pick the main .c, to enlarge the editor and to compile. The text of the project always
// lives in the inspector field `cFiles` (JSON, hidden by CSS), so Apply / OK treat it like any other parameter.
import {createCodeEditor} from '../../assets/js/ui/code-editor.js?v=1.1.183';
import {openCodeEditorWindow} from '../../assets/js/ui/code-editor-window.js';
import {cFunctionJob, cFunctionSignature, cFunctionDiagnostics, parseCFiles, stringifyCFiles, validFileName, DEFAULT_MAIN, DEFAULT_SOURCE, C_FUNCTION_MAX_FILES} from '../../assets/js/fastsim/c-function.js';
import {bytesToBase64} from '../../assets/js/fastsim/simple-c.js';
import {createCFolderControls} from './c-folder-controls.js';
import {collectCProject, projectDiff} from '../../assets/js/fastsim/folder-sources.js';

/**
 * deps: {doc, stack, view, tr, say, log, createCCompiler, folder, showError(message)} (folder: the folder panel; optional).
 * Returns the panel factory for the inspector's `extraPanel`: (comp, {h, t, get, set, apply}) => element | null.
 */
/** The C project panel serves the C Code Block and the Simulated DSP while its program is C. */
const isCProject = (type, get) => type === 'c_function' || (type === 'sim_dsp' && String(get('prog') || 'c') === 'c');
export function createCFunctionPanel({doc, stack, view, tr, say, log, createCCompiler, folder, showError}) {
  return function build(comp, {h, t, get, set, apply}) {
    if (!isCProject(comp.type, get)) return null;
    let files = parseCFiles(get('cFiles')), main = String(get('cMain') || DEFAULT_MAIN), active = null, editor = null, big = null;
    if (!Object.keys(files).length) files = {[main]: DEFAULT_SOURCE};
    if (typeof files[main] !== 'string') main = Object.keys(files).find((n) => n.endsWith('.c')) ?? DEFAULT_MAIN;
    active = main;
    const status = h('p', {class: 'eev-field-hint', role: 'status'});
    const tabs = h('div', {class: 'fs-cf-tabs', role: 'tablist', 'aria-label': t('cfunc.files')});
    const mount = h('div', {class: 'fs-simple-c-host'});
    const btn = (key, run, cls = 'eev-btn') => { const b = h('button', {type: 'button', class: cls, text: t(key)}); b.addEventListener('click', run); return b; };
    const save = () => { set('cFiles', stringifyCFiles(files)); set('cMain', main); };
    const names = () => Object.keys(files).sort((a, b) => (a === main ? -1 : b === main ? 1 : a < b ? -1 : 1));
    function renderTabs() {
      tabs.replaceChildren(...names().map((n) => {
        const b = h('button', {type: 'button', role: 'tab', class: 'fs-cf-tab', 'aria-selected': String(n === active), text: n === main ? `★ ${n}` : n, title: n === main ? t('cfunc.mainHint') : n});
        b.addEventListener('click', () => select(n));
        return b;
      }));
      setBtn.disabled = active === main || !active.endsWith('.c'); delBtn.disabled = Object.keys(files).length < 2;
    }
    function select(n) { if (!(n in files)) return; if (editor && active in files) files[active] = editor.getText(); active = n; editor?.setText(files[n]); big?.editor.setText(files[n]); renderTabs(); }
    const onEdit = (src) => { files[active] = src.getText(); save(); if (src === editor) big?.editor.setText(files[active]); else editor?.setText(files[active]); };
    createCodeEditor({host: mount, label: t('cfunc.code'), language: 'c', text: files[active], onChange: () => onEdit(editor)}).then((e) => { editor = e; });
    const ask = (key, value = '') => { const v = window.prompt(t(key), value); return v === null ? null : v.trim(); };
    const clash = (n) => !validFileName(n) ? t('cfunc.badName', {name: n}) : n in files ? t('cfunc.exists', {name: n}) : Object.keys(files).length >= C_FUNCTION_MAX_FILES ? t('cfunc.tooMany') : '';
    const setStatus = (text) => { status.textContent = text; };
    const addFile = (name, text) => { files[name] = text; active = name; editor?.setText(text); big?.editor.setText(text); save(); renderTabs(); };
    const newBtn = btn('cfunc.new', () => { const n = ask('cfunc.newName', 'util.h'); if (!n) return; const bad = clash(n); if (bad) { setStatus(bad); return; } addFile(n, n.endsWith('.h') ? `#ifndef ${n.replace(/\W/g, '_').toUpperCase()}\n#define ${n.replace(/\W/g, '_').toUpperCase()}\n\n#endif\n` : '#include "eevl.h"\n'); });
    const renBtn = btn('cfunc.rename', () => {
      const old = active, n = ask('cfunc.newName', old); if (!n || n === old) return;
      if (old.endsWith('.c') !== n.endsWith('.c')) { setStatus(t('cfunc.badName', {name: n})); return; }
      const bad = clash(n); if (bad) { setStatus(bad); return; }
      files[n] = editor ? editor.getText() : files[old]; delete files[old]; if (main === old) main = n; active = n; save(); renderTabs();
    });
    const delBtn = btn('cfunc.delete', () => { if (Object.keys(files).length < 2) return; const old = active; delete files[old]; if (main === old) main = Object.keys(files).find((n) => n.endsWith('.c')) ?? DEFAULT_MAIN; active = names()[0]; editor?.setText(files[active]); big?.editor.setText(files[active]); save(); renderTabs(); });
    const setBtn = btn('cfunc.setMain', () => { if (active.endsWith('.c')) { main = active; save(); renderTabs(); } });
    const input = h('input', {type: 'file', multiple: '', accept: '.c,.h', hidden: ''});
    input.addEventListener('change', async () => {
      for (const f of [...input.files]) { if (f.size > 256 * 1024) { setStatus(t('cfunc.fileTooLarge', {name: f.name})); continue; } const text = await f.text(), bad = f.name in files ? '' : clash(f.name); if (bad) { setStatus(bad); continue; } addFile(f.name, text); }
      input.value = '';
    });
    const importBtn = btn('cfunc.import', () => input.click());
    const folderBtn = folder?.hasFolder ? btn('cfunc.fromFolder', async () => {
      if (!folder.hasFolder()) { setStatus(t('cfunc.noFolder')); return; }
      const from = String(get('cFrom') ?? '').trim();
      let updated = 0;
      if (from) {   // the copy remembers its project: the whole project of the folder (same paths, additions and removals included) replaces it
        let now; try { now = await collectCProject(from, folder); } catch (e) { setStatus(String(e.message ?? e)); return; }
        updated = projectDiff(files, now.cFiles).length; files = {...now.cFiles}; main = now.cMain; if (!(active in files)) active = main;
        renderTabs();
      } else {   // no origin: a file of the copy takes the text of the folder file with the same name, only when exactly one has it
        const found = await folder.readFiles((n) => /\.(c|h)$/i.test(n)), byName = new Map();
        for (const f of found) { const n = f.path.split('/').at(-1); byName.set(n, byName.has(n) ? null : f.text); }
        for (const n of Object.keys(files)) if (typeof byName.get(n) === 'string' && byName.get(n) !== files[n]) { files[n] = byName.get(n); updated++; }
      }
      if (active in files) { editor?.setText(files[active]); big?.editor.setText(files[active]); }
      save(); setStatus(t('cfunc.updated', {count: updated}));
    }) : null;
    const expand = btn('cfunc.expand', async () => {
      if (big) return;
      big = await openCodeEditorWindow({title: `${t('cfunc.code')} — ${comp.id}`, text: files[active], language: 'c', label: t('cfunc.code'), closeLabel: t('inspector.close'), onChange: () => onEdit(big.editor), onClose: () => { big = null; editor?.refresh?.(); expand.focus(); },
        actions: [{label: t('simpleC.compile'), run: (_, st) => compile(st)}]});
    });
    const compileBtn = btn('simpleC.compile', () => compile());
    async function compile(onStatus = () => {}) {
      if (editor) files[active] = editor.getText();
      save();
      if (!apply()) return;
      const current = doc.getComponent(comp.id); if (!current || (current.type !== 'c_function' && current.type !== 'sim_dsp')) return;
      const params = current.params, signature = cFunctionSignature(params);
      let job; try { job = cFunctionJob(params); } catch (e) { const m = String(e.message); setStatus(t('simpleC.error', {message: m})); onStatus(status.textContent); showError(m); return; }
      const compiler = createCCompiler(); compileBtn.disabled = true; setStatus(t('simpleC.compiling')); onStatus(status.textContent);
      try {
        const result = await compiler.compile(job);
        if (result.exitCode !== 0 || !result.wasm) throw new Error(result.stderr || result.stdout || 'Compilation failed');
        const latest = doc.getComponent(comp.id);
        if (!latest || (latest.type !== 'c_function' && latest.type !== 'sim_dsp') || cFunctionSignature(latest.params) !== signature) throw new Error(t('simpleC.changed'));
        stack.transaction('Compile C Code Block', (tx) => { tx.setParam(comp.id, 'cWasm', bytesToBase64(result.wasm)); tx.setParam(comp.id, 'cStamp', signature); });
        setStatus(t('simpleC.success')); say(t('simpleC.success'));
      } catch (e) { const m = cFunctionDiagnostics(String(e?.message ?? e)); setStatus(t('simpleC.error', {message: m})); say(status.textContent); log(status.textContent, 'error'); showError(m); }
      finally { compiler.dispose(); compileBtn.disabled = false; onStatus(status.textContent); }
    }
    renderTabs();
    const hint = h('p', {class: 'eev-field-hint', text: t('cfunc.hint')});
    const notice = h('p', {class: 'eev-field-hint', role: 'status'});
    const toFolderBtn = folder?.hasFolder ? btn('cfunc.saveToFolder', async () => { if (editor) files[active] = editor.getText(); save(); if (await fc.saveToFolder()) { applyMode(); fc.refresh(); } }) : null;
    const embeddedBox = h('div', {class: 'fs-cf-embedded'}, tabs, mount, h('div', {class: 'fs-simple-c-actions'}, newBtn, renBtn, delBtn, setBtn, importBtn, ...(folderBtn ? [folderBtn] : []), ...(toFolderBtn ? [toFolderBtn] : []), expand, compileBtn), input, hint, notice, status);
    // the source of the code: the project folder (`file`) or a copy inside the model; ONE of them is active and editing changes only that one
    const fc = createCFolderControls({folder, t, h, get, set, apply, comp, say, createCCompiler, showError,
      embeddedFiles: () => ({cMain: main, cFiles: files}),
      setEmbedded: ({cMain, cFiles, cFrom}) => { files = {...cFiles}; main = cMain; active = main; editor?.setText(files[active]); big?.editor.setText(files[active]); set('file', ''); set('cFrom', cFrom); save(); renderTabs(); apply(); applyMode(); },
      onMode: () => applyMode()});
    const folderMode = () => String(get('file') ?? '').trim() !== '' || modePick.value === 'folder';
    const modePick = h('select', {class: 'eev-input', 'aria-label': t('cfunc.source')}, h('option', {value: 'embedded', text: t('cfunc.srcEmbedded')}), ...(folder?.hasFolder ? [h('option', {value: 'folder', text: t('cfunc.srcFolder')})] : []));
    modePick.value = String(get('file') ?? '').trim() ? 'folder' : 'embedded';
    function applyMode() { const f = modePick.value === 'folder'; embeddedBox.hidden = f; fc.element.hidden = !f; if (!f) fc.diffNotice().then((m) => { notice.textContent = m; }); }
    modePick.addEventListener('change', () => { if (modePick.value === 'embedded') { if (String(get('file') ?? '').trim()) { set('file', ''); apply(); } } else fc.refresh(); applyMode(); });
    applyMode(); if (modePick.value === 'folder') fc.refresh();
    return h('div', {class: 'fs-simple-c-panel fs-cf-panel'}, h('label', {class: 'eev-field-hint'}, t('cfunc.source'), ' ', modePick), embeddedBox, fc.element);
  };
}
