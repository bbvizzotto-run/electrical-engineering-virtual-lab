// Inspector panel of the BlackBox Controller (`blackbox`): the compiled module (.wasm, ABI v2, docs/C-CONTROLLER-ABI.md) lives ONLY in the project folder; the block
// keeps its path (`file`). Choosing a file inspects it in a Worker and writes the pins it declares into the block in one undoable step (nin, nout, names, parameters).
// The module is a black box: no source, no audit; the panel shows its size and SHA-256. It is read again from the folder at every run.
import {createControllerInspector} from '../../assets/js/fastsim/controller-inspect-client.js';
import {sha256Hex} from '../../assets/js/fastsim/folder-sources.js';
import {blackBoxParamsOf, checkBlackBoxDescriptor, BLACKBOX_MAX_BYTES} from '../../assets/js/fastsim/blackbox.js';

/** deps: {doc, stack, tr, say, log, folder, showError(message)}. Returns the factory for the inspector's `extraPanel`. */
export function createBlackBoxPanel({doc, stack, tr, say, log, folder, showError}) {
  return function build(comp, {h, t, get, set, apply}) {
    if (!(comp.type === 'blackbox' || (comp.type === 'sim_dsp' && get('prog') === 'blackbox'))) return null;
    const status = h('p', {class: 'eev-field-hint', role: 'status'});
    const summary = h('p', {class: 'eev-field-hint'});
    const hasFolder = () => !!folder?.hasFolder?.();
    let seq = 0, checkSeq = 0;   // the latest request wins: an inspection that ends after a newer choice does not write over it
    const show = () => {
      const file = String(get('file') || '').trim();
      summary.textContent = file ? t('bb.summary', {name: file, hash: String(get('bbHash') || '').slice(0, 16) || '?', nin: get('nin'), nout: get('nout')}) : (hasFolder() ? t('bb.none') : t('bb.noFolder'));
    };
    show();
    const select = h('select', {class: 'eev-input', 'aria-label': t('bb.pick')});
    const fail = (m) => { const text = t('bb.error', {message: m}); status.textContent = text; say(text); log(text, 'error'); showError(m); };
    async function refresh() {
      const list = hasFolder() ? (await folder.listPaths((n) => /\.wasm$/i.test(n))).sort() : [], cur = String(get('file') || '').trim();
      select.replaceChildren(...[''].concat(!cur || list.includes(cur) ? list : [cur, ...list]).map((p) => h('option', {value: p, text: p || t('bb.choose')})));
      select.value = cur; show();
    }
    /** The folder file is read again by every run: say when it is no longer the module whose pins and SHA the block registered. */
    async function checkChanged() {
      const file = String(get('file') || '').trim(), chosen = String(get('bbHash') || ''), mine = ++checkSeq;
      if (!file || !chosen || !hasFolder()) return;
      const bytes = await folder.readBytes(file, BLACKBOX_MAX_BYTES).catch(() => null);
      if (mine !== checkSeq || !(bytes instanceof Uint8Array)) return;
      const now = await sha256Hex(bytes);
      if (mine === checkSeq && now && now !== chosen) status.textContent = t('bb.changed', {path: file, old: chosen.slice(0, 16), now: now.slice(0, 16)});
    }
    async function load(path) {
      if (!path) return;
      const mine = ++seq, stale = () => mine !== seq;
      status.textContent = t('bb.inspecting');
      const inspector = createControllerInspector();
      try {
        const bytes = await folder.readBytes(path, BLACKBOX_MAX_BYTES);
        if (stale()) return;
        if (!bytes) { fail(t('bb.missing', {path})); return; }
        if (!(bytes instanceof Uint8Array)) { fail(t('bb.tooLarge', {name: path, mb: BLACKBOX_MAX_BYTES / 1048576})); return; }
        const r = await inspector.describe(bytes);
        if (stale()) return;
        if (!r.ok) { fail(`${path}: ${r.message}`); return; }
        try { checkBlackBoxDescriptor(r.descriptor, comp.id); } catch (e) { fail(`${path}: ${e.message}`); return; }
        if (!apply()) return;
        const derived = blackBoxParamsOf(r.descriptor), cur = (k) => String(doc.getComponent(comp.id)?.params?.[k] ?? get(k) ?? '');
        const parCount = r.descriptor.params.length, args = cur('args').split(',').map((s) => s.trim()).filter(Boolean);
        stack.transaction('Choose BlackBox module', (tx) => {
          for (const [k, v] of Object.entries(derived)) tx.setParam(comp.id, k, v);
          tx.setParam(comp.id, 'args', Array.from({length: parCount}, (_, i) => args[i] ?? '0').join(', '));
          tx.setParam(comp.id, 'slowRatio', r.descriptor.slow ? Math.max(1, Number(cur('slowRatio')) || 1) : 0);
          tx.setParam(comp.id, 'file', path); tx.setParam(comp.id, 'bbName', path.split('/').at(-1)); tx.setParam(comp.id, 'bbHash', r.hash);
        });
        show(); const ok = t('bb.imported', {name: path, size: r.size}); status.textContent = ok; say(ok);
      } catch (e) { fail(String(e?.message ?? e)); }
      finally { inspector.dispose(); }
    }
    select.addEventListener('change', () => load(select.value));
    const reload = h('button', {type: 'button', class: 'eev-btn', text: t('bb.reload')});
    reload.addEventListener('click', async () => { await refresh(); await load(String(get('file') || select.value || '').trim()); });
    refresh().then(checkChanged);
    return h('div', {class: 'fs-simple-c-panel'}, summary, h('div', {class: 'fs-simple-c-actions'}, select, reload), h('p', {class: 'eev-field-hint', text: t('bb.hint')}), status);
  };
}
