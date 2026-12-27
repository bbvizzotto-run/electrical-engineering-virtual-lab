// Inspector panel of the BlackBox Controller (`blackbox`): imports a compiled .wasm (ABI v2, docs/C-CONTROLLER-ABI.md), inspects it in a Worker and writes the
// module and the pins it declares into the block in one undoable step. The module is a black box: no source, no audit; the panel shows its size and SHA-256.
import {createControllerInspector} from '../../assets/js/fastsim/controller-inspect-client.js';
import {blackBoxParamsOf, checkBlackBoxDescriptor, BLACKBOX_MAX_BYTES} from '../../assets/js/fastsim/blackbox.js';
import {bytesToBase64} from '../../assets/js/fastsim/simple-c.js';

/** deps: {doc, stack, tr, say, log, showError(message)}. Returns the factory for the inspector's `extraPanel`. */
export function createBlackBoxPanel({doc, stack, tr, say, log, showError}) {
  return function build(comp, {h, t, get, apply}) {
    if (!(comp.type === 'blackbox' || (comp.type === 'sim_dsp' && get('prog') === 'blackbox'))) return null;
    const status = h('p', {class: 'eev-field-hint', role: 'status'});
    const summary = h('p', {class: 'eev-field-hint'});
    const show = () => {
      const has = !!String(get('cWasm') || '');
      summary.textContent = has ? t('bb.summary', {name: get('bbName') || '?', hash: String(get('bbHash') || '').slice(0, 16) || '?', nin: get('nin'), nout: get('nout')}) : t('bb.none');
    };
    show();
    const input = h('input', {type: 'file', accept: '.wasm,application/wasm', hidden: ''});
    const importBtn = h('button', {type: 'button', class: 'eev-btn', text: t('bb.import')});
    importBtn.addEventListener('click', () => input.click());
    const fail = (m) => { const text = t('bb.error', {message: m}); status.textContent = text; say(text); log(text, 'error'); showError(m); };
    input.addEventListener('change', async () => {
      const file = input.files[0]; input.value = '';
      if (!file) return;
      if (file.size > BLACKBOX_MAX_BYTES) { fail(t('bb.tooLarge', {name: file.name, mb: BLACKBOX_MAX_BYTES / 1048576})); return; }
      importBtn.disabled = true; status.textContent = t('bb.inspecting');
      const inspector = createControllerInspector();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const r = await inspector.describe(bytes);
        if (!r.ok) { fail(`${file.name}: ${r.message}`); return; }
        try { checkBlackBoxDescriptor(r.descriptor, comp.id); } catch (e) { fail(`${file.name}: ${e.message}`); return; }
        if (!apply()) return;
        const derived = blackBoxParamsOf(r.descriptor), cur = (k) => String(doc.getComponent(comp.id)?.params?.[k] ?? get(k) ?? '');
        const parCount = r.descriptor.params.length;
        const args = cur('args').split(',').map((s) => s.trim()).filter(Boolean);
        stack.transaction('Import BlackBox module', (tx) => {
          for (const [k, v] of Object.entries(derived)) tx.setParam(comp.id, k, v);
          tx.setParam(comp.id, 'args', Array.from({length: parCount}, (_, i) => args[i] ?? '0').join(', '));
          tx.setParam(comp.id, 'slowRatio', r.descriptor.slow ? Math.max(1, Number(cur('slowRatio')) || 1) : 0);
          tx.setParam(comp.id, 'cWasm', bytesToBase64(bytes)); tx.setParam(comp.id, 'bbName', file.name); tx.setParam(comp.id, 'bbHash', r.hash);
        });
        show(); const ok = t('bb.imported', {name: file.name, size: r.size}); status.textContent = ok; say(ok);
      } catch (e) { fail(String(e?.message ?? e)); }
      finally { inspector.dispose(); importBtn.disabled = false; }
    });
    return h('div', {class: 'fs-simple-c-panel'}, summary, h('div', {class: 'fs-simple-c-actions'}, importBtn), input, h('p', {class: 'eev-field-hint', text: t('bb.hint')}), status);
  };
}
