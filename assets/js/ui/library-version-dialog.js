/**
 * Janela do aviso de versão nova (docs/evlm/PLANO.md, etapa 16): os componentes copiados no modelo cuja biblioteca mudou desde a cópia, com Atualizar, Manter e
 * Ver mudanças. Nada muda antes de Atualizar; quem troca as cópias é `update()`, do aplicativo, que devolve os nomes trocados. `diffOf(i)` dá as mudanças do item `i`.
 *
 *   createLibraryVersionDialog({tr}) -> {show(items, {update, diffOf})}   items: [{name, library, version}]
 * @module ui/library-version-dialog
 */
export function createLibraryVersionDialog({tr, document: doc = document}) {
  let dlg = null;
  const mk = (tag, attrs = {}, ...kids) => { const n = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  function show(items, {update, diffOf}) {
    dlg?.remove();
    const status = mk('p', {class: 'ce-hint', role: 'status', id: 'lib-version-status'});
    const list = mk('ul', {class: 'lib-version-list'});
    items.forEach((it, i) => {
      const pre = mk('pre', {class: 'lib-version-diff', hidden: '', 'data-diff': String(i)});
      const see = mk('button', {type: 'button', class: 'ce-btn', 'data-act': 'diff', 'aria-expanded': 'false'}, tr('libv.diff'));
      see.addEventListener('click', () => {
        const open = pre.hidden;
        if (open && !pre.textContent) pre.textContent = diffOf(i) || tr('libv.noDiff');
        pre.hidden = !open; see.setAttribute('aria-expanded', String(open)); see.textContent = tr(open ? 'libv.hide' : 'libv.diff');
      });
      list.append(mk('li', {}, mk('p', {}, tr('libv.item', {name: it.name, library: it.library, version: it.version})), see, pre));
    });
    const go = mk('button', {type: 'button', class: 'ce-btn', 'data-act': 'update'}, tr('libv.update'));
    const keep = mk('button', {type: 'button', class: 'ce-btn', 'data-act': 'keep'}, tr('libv.keep'));
    const own = dlg = mk('dialog', {class: 'ce-win fs-link-win lib-version-win', 'aria-labelledby': 'lib-version-title', 'aria-describedby': 'lib-version-intro'},
      mk('header', {class: 'ce-win-head'}, mk('h2', {id: 'lib-version-title'}, tr('libv.title'))),
      mk('p', {class: 'ce-hint', id: 'lib-version-intro'}, tr('libv.intro')), list, status, mk('div', {class: 'fs-link-actions'}, go, keep));
    keep.addEventListener('click', () => own.close('keep'));
    go.addEventListener('click', () => {
      go.disabled = true;
      const done = update();
      if (!own.isConnected) return;
      if (done.length === items.length) { own.close('update'); return; }
      status.textContent = done.length ? tr('libv.partly', {names: done.join(', ')}) : tr('libv.failed'); status.classList.add('is-error'); go.disabled = false;
    });
    own.addEventListener('close', () => { own.remove(); if (dlg === own) dlg = null; });
    doc.body.append(own); own.showModal(); go.focus();
    return own;
  }
  return {show};
}
