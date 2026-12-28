/**
 * As bibliotecas instaladas, lidas (docs/EVLIB.md): junta o armazenamento (store.js) ao formato (format.js) e serve a paleta e o
 * gerenciador de qualquer simulador. Nada aqui conhece blocos nem DOM.
 *
 *   const catalog = createLibraryCatalog({store})
 *   await catalog.load(); catalog.entries       [{id, enabled, library, errors, text}] na ordem do usuário
 *   await catalog.create(title, {lang})         -> id
 *   await catalog.edit(id, (library) => library)   grava a biblioteca que a função devolve; uma do EEVL (`eevl.*`) é só leitura (`readOnly`)
 *   isOfficialId(id)                            -> true para as bibliotecas do EEVL: mostrar, exportar, desinstalar e substituir pela origem oficial
 *   catalog.check(text, {lang, official})       -> {ok, library, errors, status: 'new'|'same'|'changed', installed}
 *     `official` ({id, sha256}, uma entrada do índice de official.js): só com ela, e com o texto exatamente daquele sha256, um id `eevl.*` é aceito
 *   await catalog.install(text, {mode, lang, official, from})   mode 'replace' (a de mesmo id) ou 'copy' (com id novo) quando status é 'changed';
 *     `from` ({version, sha256}) guarda de que entrada do catálogo ela veio (entries[i].catalog), para avisar de versão nova mesmo depois de editada; com o mesmo
 *     conteúdo já instalado (status 'same'), só adota essa origem, sem mudar o texto
 *   catalog.newerThan(origin, hashOf)           -> {entry, component} quando a biblioteca tem outra versão do que foi copiado
 *   await catalog.setEnabled(id, on), catalog.remove(id); catalog.subscribe(fn)
 * @module component-library/catalog
 */
import { parseLibrary, printLibrary, newLibrary, freeId } from './format.js';
import { sha256Text } from '../evlm/sha256.js';

export const RESERVED_PREFIX = 'eevl.';
/** Uma biblioteca do EEVL: só entra pela origem oficial (official.js) e o conteúdo fica como veio, conferível pelo sha256 do índice. */
export const isOfficialId = (id) => typeof id === 'string' && id.startsWith(RESERVED_PREFIX);
export class LibraryError extends Error { constructor(kind, params = {}) { super(kind); this.kind = kind; this.params = params; } }

export function createLibraryCatalog({ store }) {
  let entries = [], loading = null, again = false;
  const parsed = new Map(), listeners = new Set();
  const read = (r) => {
    let p = parsed.get(r.id);
    if (p?.text !== r.text) { const { library, errors } = parseLibrary(r.text); p = { text: r.text, library, errors }; parsed.set(r.id, p); }
    return { id: r.id, enabled: r.enabled !== false, order: r.order ?? 0, ...(r.catalog ? { catalog: r.catalog } : {}), ...p };   // catalog: {version, sha256} da entrada do catálogo de onde veio
  };
  async function load() {
    if (loading) { again = true; return loading; }
    loading = (async () => { do { again = false; entries = (await store.list()).map(read); } while (again); })();
    try { await loading; } finally { loading = null; }
    for (const f of listeners) f(entries);
    return entries;
  }
  store.subscribe(() => { load().catch((e) => console.warn('libraries', e)); });
  const nextOrder = () => entries.reduce((n, e) => Math.max(n, e.order), 0) + 1;
  const change = async (id, fn) => { await store.change(id, fn); await load(); };
  /** O que gravar tem de poder ser lido de volta: um texto que o leitor recusa nunca entra no lugar de um bom. */
  const textFor = (library) => { const text = printLibrary(library), r = parseLibrary(text); if (!r.ok) throw new LibraryError('invalid', { errors: r.errors }); return text; };
  /** Uma biblioteca do EEVL: o id e o conteúdo exato que o índice do repositório registra (official.js). */
  const isOfficial = (library, text, official) => !!official && official.id === library.id && official.sha256 === sha256Text(text);
  const check = (text, { lang, official = null } = {}) => {
    const r = parseLibrary(text, { lang });
    if (!r.ok) return { ...r, status: 'invalid', installed: null };
    if (r.library.id.startsWith(RESERVED_PREFIX) && !isOfficial(r.library, text, official)) return { ok: false, library: null, status: 'invalid', installed: null, errors: [{ code: 'L', key: 'reserved', line: 1, params: { id: r.library.id } }] };
    const installed = entries.find((e) => e.id === r.library.id) ?? null;
    // uma do EEVL é a mesma só com os bytes do índice: uma cópia guardada que difere até na formatação é restaurada
    const same = installed && (isOfficialId(r.library.id) && official ? sha256Text(installed.text) === official.sha256 : installed.library && printLibrary(installed.library) === printLibrary(r.library));
    return { ...r, installed, status: !installed ? 'new' : same ? 'same' : 'changed' };
  };
  return {
    get entries() { return entries; },
    get persistent() { return store.persistent; },
    load, check,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async create(title, { lang } = {}) {
      const library = newLibrary(title, { lang, taken: entries.map((e) => e.id) }), text = textFor(library), order = nextOrder();
      await change(library.id, (r) => { if (r) throw new LibraryError('exists', { id: library.id }); return { text, enabled: true, order }; });
      return library.id;
    },
    async edit(id, fn) {
      if (isOfficialId(id)) throw new LibraryError('readOnly', { id });   // o conteúdo revisado não muda aqui: copie o componente para uma biblioteca sua
      await change(id, (r) => {
        if (!r) throw new LibraryError('gone', { id });
        const { library, errors } = parseLibrary(r.text);
        if (!library) throw new LibraryError('invalid', { errors });
        return { ...r, text: textFor(fn(library)) };
      });
    },
    async install(text, { mode = null, lang, official = null, from = null } = {}) {
      const c = check(text, { lang, official });
      if (!c.ok) throw new LibraryError('invalid', { errors: c.errors });
      if (c.status === 'same') {
        // o mesmo conteúdo, vindo do catálogo: adota a origem verificada (versão e sha256 da entrada) sem tocar no texto, e o aviso de versão nova some
        const id = c.library.id, known = c.installed?.catalog;
        // o store é de todas as abas: dentro da transação, o registro tem de ser ainda o texto conferido acima; se outra aba o removeu ou mudou, nada é etiquetado
        const seen = c.installed.text;
        if (from && (known?.version !== String(from.version) || known?.sha256 !== String(from.sha256))) await change(id, (r) => {
          if (!r) throw new LibraryError('gone', { id });
          if (r.text !== seen) throw new LibraryError('changedMeanwhile', { id });
          return { ...r, catalog: { version: String(from.version), sha256: String(from.sha256) } };
        });
        return id;
      }
      if (c.library.id.startsWith(RESERVED_PREFIX) && mode === 'copy') throw new LibraryError('reservedCopy', { id: c.library.id });   // uma cópia de id novo continuaria eevl.*
      if (c.status === 'changed' && mode !== 'replace' && mode !== 'copy') throw new LibraryError('conflict', { id: c.library.id });
      const library = c.status === 'changed' && mode === 'copy' ? { ...c.library, id: freeId(c.library.id, entries.map((e) => e.id)) } : c.library;
      // uma do EEVL guarda o texto exato que veio (o do sha256 do índice), para a lista conferir que está íntegra
      const order = nextOrder(), kept = isOfficialId(library.id) ? String(text) : textFor(library);
      // `from` ({version, sha256}): a entrada do catálogo de onde a biblioteca veio, guardada à parte da versão do arquivo, que muda quando ela é editada aqui;
      // instalar de outra origem esquece a do catálogo. Uma cópia com id novo não é a do catálogo.
      const origin = from && library.id === c.library.id ? { catalog: { version: String(from.version), sha256: String(from.sha256) } } : {};
      await change(library.id, (r) => { const { catalog: _old, ...rest } = r ?? { enabled: true, order }; return { ...rest, ...origin, text: kept }; });
      return library.id;
    },
    /** O componente de que uma cópia veio (`origin`: {library, component, sha256}), quando a biblioteca instalada o tem com outro conteúdo; senão null. */
    newerThan(origin, hashOf) {
      const e = entries.find((x) => x.id === origin?.library), component = e?.library?.components.find((c) => c.name === origin.component);
      if (!component || !origin.sha256) return null;
      const sha256 = hashOf(component.text);
      return sha256 && sha256 !== origin.sha256 ? { entry: e, component } : null;
    },
    setEnabled: (id, on) => change(id, (r) => (r ? { ...r, enabled: !!on } : undefined)),
    remove: (id) => change(id, () => null),
  };
}
