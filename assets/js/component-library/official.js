/**
 * Catálogo de bibliotecas do EEVL (docs/EVLIB.md, «Catálogo»): o índice `assets/libraries/index.json`, gerado por scripts/build-library-index.mjs.
 * Duas origens, sempre conferidas pelo `sha256` do índice antes de mostrar o resumo:
 *   - `source: 'eevl'`: as bibliotecas do próprio repositório (`assets/libraries/*.evlib`, ids `eevl.*`), lidas do site por caminho relativo. Só esta origem
 *     instala um id reservado (catalog.js, `official`), e a instalada é só leitura.
 *   - `source: 'external'`: bibliotecas de outros autores, listadas por PR no repositório (`assets/libraries/external.json`, D6), num link fixado num commit
 *     (raw.githubusercontent.com ou cdn.jsdelivr.net/gh) e baixadas pelo mesmo caminho dos links (remote-file.js). Listar não é revisar: autoria e licença são
 *     as declaradas pelo autor, e a biblioteca instalada é como qualquer outra.
 * Nada é baixado sozinho: o índice e a biblioteca só quando o usuário abre o catálogo ou a janela de bibliotecas.
 *
 *   libraryIndex(files, external)           -> {version: 1, libraries: [...]}; `files` = [{file, text}] do repositório, `external` = entradas de external.json
 *   pinnedLink(url)                         -> true para um link fixado num commit (40 hexadecimais) nas origens aceitas
 *   searchEntries(entries, query, lang)     -> as entradas que contêm todas as palavras da busca (sem acento, sem maiúsculas)
 *   createOfficialLibraries({base, fetch})  -> {index(), get(entry), forget()}; get devolve {text, name} ou lança LibraryError; um arquivo que não confere
 *                                              com o índice (o site mudou entre um e outro) faz o índice ser lido de novo na próxima vez
 * @module component-library/official
 */
import { parseLibrary, localText, LIBRARY_LIMITS } from './format.js';
import { LibraryError } from './catalog.js';
import { sha256Text } from '../evlm/sha256.js';
import { personLine } from '../evlm/work.js';
import { fetchLinkedText } from '../remote-file.js';

export const OFFICIAL_INDEX = 'index.json';
const FILE = /^[a-z0-9][a-z0-9_-]{0,63}\.evlib$/;
const SHA = /^[0-9a-f]{64}$/, VERSION = /^\d+\.\d+\.\d+$/;
const PINNED = [/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[0-9a-f]{40}\/[\w./-]+\.evlib$/, /^https:\/\/cdn\.jsdelivr\.net\/gh\/[\w.-]+\/[\w.-]+@[0-9a-f]{40}\/[\w./-]+\.evlib$/];
export const pinnedLink = (url) => typeof url === 'string' && !url.includes('..') && PINNED.some((re) => re.test(url));

/** O que uma entrada traz da biblioteca: título, descrição, componentes (nome e título), simuladores, extras, autoria e licença. */
function describe(lib) {
  return { id: lib.id, version: lib.version, title: lib.title ?? {}, description: lib.description ?? {}, components: lib.components.map((c) => c.name),
    componentTitles: lib.components.map((c) => c.title ?? {}), simulators: [...new Set(lib.components.flatMap((c) => c.simulators))].sort(),
    extras: { ...(lib.extras?.category ? { category: lib.extras.category } : {}), ...(lib.extras?.institutions?.length ? { institutions: lib.extras.institutions } : {}), ...(lib.extras?.keywords?.length ? { keywords: lib.extras.keywords } : {}) },
    authors: (lib.authors ?? []).map(personLine), license: lib.license ?? '' };
}

/**
 * O índice do catálogo, em ordem: as do repositório (por arquivo) e depois as externas (pela ordem de external.json). Lança se um arquivo não é uma biblioteca
 * válida de id `eevl.*`, se uma externa não tem link fixado, `sha256` ou os campos que a janela mostra, ou se dois ids se repetem.
 * As externas trazem os mesmos campos que `describe` produz, escritos na PR que as lista; ao instalar, o arquivo baixado precisa ter o `sha256`, o id e a versão.
 */
export function libraryIndex(files, external = []) {
  const own = [...files].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)).map(({ file, text }) => {
    if (!FILE.test(file)) throw new Error(`${file}: nome de arquivo de biblioteca inválido`);
    const r = parseLibrary(text);
    if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors.slice(0, 3))}`);
    if (!r.library.id.startsWith('eevl.')) throw new Error(`${file}: uma biblioteca do repositório tem id eevl.* (vale ${r.library.id})`);
    return { source: 'eevl', file, ...describe(r.library), sha256: sha256Text(text) };
  });
  const others = external.map((e, i) => {
    const entry = { ...e, source: 'external' };
    if (!pinnedLink(entry.url)) throw new Error(`external.json, ${i + 1}: o link precisa estar fixado num commit (raw.githubusercontent.com ou cdn.jsdelivr.net/gh)`);
    if (typeof entry.id !== 'string' || entry.id.startsWith('eevl.')) throw new Error(`external.json, ${i + 1}: id eevl.* é só das bibliotecas do repositório`);
    if (!validEntry(entry)) throw new Error(`external.json, ${i + 1}: faltam campos ou valores inválidos (id, versão, sha256, componentes, simuladores, título)`);
    return entry;
  });
  const ids = [...own, ...others].map((l) => l.id);
  if (new Set(ids).size !== ids.length) throw new Error('duas bibliotecas do catálogo com o mesmo id');
  return { version: 1, libraries: [...own, ...others] };
}

const texts = (t) => t === undefined || (t !== null && typeof t === 'object' && !Array.isArray(t) && Object.values(t).every((v) => typeof v === 'string'));
const words = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string');
const optWords = (a) => a === undefined || words(a);
const extrasOk = (x) => x === undefined || (x !== null && typeof x === 'object' && !Array.isArray(x) && (x.category === undefined || typeof x.category === 'string') && optWords(x.institutions) && optWords(x.keywords));
/** Uma entrada que a janela pode mostrar e instalar: a origem com o seu endereço (arquivo do repositório, id eevl.*; ou link fixado, outro id), sha256, versão 1.2.3, componentes e simuladores, e os campos opcionais com o tipo certo. */
export function validEntry(e) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !SHA.test(e.sha256 ?? '') || typeof e.version !== 'string' || !VERSION.test(e.version)) return false;
  const where = e.source === 'external' ? pinnedLink(e.url) && !e.id.startsWith('eevl.') : (e.source === 'eevl' || e.source === undefined) && typeof e.file === 'string' && FILE.test(e.file) && e.id.startsWith('eevl.');
  return where && words(e.components) && words(e.simulators) && texts(e.title) && texts(e.description) && extrasOk(e.extras) && optWords(e.authors)
    && (e.license === undefined || typeof e.license === 'string') && (e.componentTitles === undefined || (Array.isArray(e.componentTitles) && e.componentTitles.every(texts)));
}
export const isExternal = (e) => e?.source === 'external';

const fold = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** As entradas que contêm todas as palavras de `query` em id, título, descrição, componentes, categoria, palavras-chave, instituições ou autores (em qualquer idioma). */
export function searchEntries(entries, query, lang = 'pt-BR') {
  const want = fold(query).split(/\s+/).filter(Boolean);
  if (!want.length) return entries;
  return entries.filter((e) => {
    const hay = fold([e.id, localText(e.title, lang), ...Object.values(e.title ?? {}), ...Object.values(e.description ?? {}), ...(e.components ?? []),
      ...(e.componentTitles ?? []).flatMap((t) => Object.values(t)), e.extras?.category, ...(e.extras?.keywords ?? []), ...(e.extras?.institutions ?? []), ...(e.authors ?? [])].join(' \n'));
    return want.every((w) => hay.includes(w));
  });
}

/** `base`: a pasta das bibliotecas (URL); `fetch`: o do navegador, ou outro nos testes. */
export function createOfficialLibraries({ base = new URL('../../libraries/', import.meta.url), fetch = globalThis.fetch } = {}) {
  let cached = null;
  const own = async (name) => {
    let res;
    try { res = await fetch(new URL(name, base)); } catch { throw new LibraryError('officialFetch', { name }); }
    if (!res.ok) throw new LibraryError('officialFetch', { name });
    return res.text();
  };
  return {
    /** Esquece o índice lido: a próxima `index()` o pede de novo. */
    forget() { cached = null; },
    /** As entradas do índice (lido uma vez, até `forget` ou um arquivo que não confere). */
    async index() {
      if (!cached) {
        const text = await own(OFFICIAL_INDEX);
        let data; try { data = JSON.parse(text); } catch { throw new LibraryError('officialIndex', {}); }
        if (data?.version !== 1 || !Array.isArray(data.libraries)) throw new LibraryError('officialIndex', {});
        cached = data.libraries.filter(validEntry);
      }
      return cached;
    },
    /** O texto de uma biblioteca do índice, só se for exatamente o registrado (e, numa externa, com o id e a versão da entrada). */
    async get(entry) {
      if (!validEntry(entry)) throw new LibraryError('officialIndex', {});
      const name = isExternal(entry) ? entry.url.split('/').pop() : entry.file;
      let text;
      if (isExternal(entry)) {
        try { text = (await fetchLinkedText(entry.url, { fetch, max: LIBRARY_LIMITS.bytes })).text; } catch { throw new LibraryError('officialFetch', { name }); }
      } else text = await own(entry.file);
      if (sha256Text(text) !== entry.sha256) { cached = null; throw new LibraryError('officialChanged', { name }); }
      if (isExternal(entry)) { const r = parseLibrary(text); if (!r.ok || r.library.id !== entry.id || r.library.version !== entry.version) throw new LibraryError('officialChanged', { name }); }
      return { text, name };
    },
  };
}
