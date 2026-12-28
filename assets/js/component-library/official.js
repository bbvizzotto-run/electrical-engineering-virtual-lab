/**
 * Bibliotecas do EEVL (`assets/libraries/`, ids `eevl.*`): o índice gerado dos cabeçalhos e a conferência do conteúdo pelo `sha256` do índice.
 * Só esta origem instala uma biblioteca de id reservado: o arquivo vem do próprio site, por caminho relativo, e precisa ter exatamente o conteúdo
 * que o índice do repositório registra (catalog.js, `official`). Nada é baixado sozinho: o índice e a biblioteca só quando o usuário pede.
 *
 *   libraryIndex(files)                     -> {version: 1, libraries: [...]}, de [{file, text}] (o gerador e o teste usam a mesma função)
 *   createOfficialLibraries({base, fetch})  -> {index(), get(entry), forget()}; get devolve {text, name} ou lança LibraryError; um arquivo que não confere
 *                                             com o índice (o site mudou entre um e outro) faz o índice ser lido de novo na próxima vez
 * @module component-library/official
 */
import { parseLibrary } from './format.js';
import { LibraryError } from './catalog.js';
import { sha256Text } from '../evlm/sha256.js';

export const OFFICIAL_INDEX = 'index.json';
const FILE = /^[a-z0-9][a-z0-9_-]{0,63}\.evlib$/;

/** O índice das bibliotecas do repositório, em ordem de arquivo. Lança se um arquivo não é uma biblioteca válida de id `eevl.*`. */
export function libraryIndex(files) {
  const libraries = [...files].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)).map(({ file, text }) => {
    if (!FILE.test(file)) throw new Error(`${file}: nome de arquivo de biblioteca inválido`);
    const r = parseLibrary(text);
    if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors.slice(0, 3))}`);
    const lib = r.library;
    if (!lib.id.startsWith('eevl.')) throw new Error(`${file}: uma biblioteca do repositório tem id eevl.* (vale ${lib.id})`);
    return { file, id: lib.id, version: lib.version, title: lib.title ?? {}, description: lib.description ?? {}, components: lib.components.map((c) => c.name),
      simulators: [...new Set(lib.components.flatMap((c) => c.simulators))].sort(), sha256: sha256Text(text) };
  });
  const ids = libraries.map((l) => l.id);
  if (new Set(ids).size !== ids.length) throw new Error('duas bibliotecas do repositório com o mesmo id');
  return { version: 1, libraries };
}

const texts = (t) => t === undefined || (t !== null && typeof t === 'object' && !Array.isArray(t) && Object.values(t).every((v) => typeof v === 'string'));
const words = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string');
/** Uma entrada que a janela pode mostrar: arquivo, id eevl.*, sha256, versão 1.2.3, componentes e simuladores (listas de textos), título e descrição (textos por idioma). */
const validEntry = (e) => !!e && typeof e === 'object' && typeof e.file === 'string' && FILE.test(e.file) && typeof e.id === 'string' && e.id.startsWith('eevl.')
  && typeof e.sha256 === 'string' && /^[0-9a-f]{64}$/.test(e.sha256) && typeof e.version === 'string' && /^\d+\.\d+\.\d+$/.test(e.version)
  && words(e.components) && words(e.simulators) && texts(e.title) && texts(e.description);

/** `base`: a pasta das bibliotecas (URL); `fetch`: o do navegador, ou outro nos testes. */
export function createOfficialLibraries({ base = new URL('../../libraries/', import.meta.url), fetch = globalThis.fetch } = {}) {
  let cached = null;
  const get = async (name) => {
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
        const text = await get(OFFICIAL_INDEX);
        let data; try { data = JSON.parse(text); } catch { throw new LibraryError('officialIndex', {}); }
        if (data?.version !== 1 || !Array.isArray(data.libraries)) throw new LibraryError('officialIndex', {});
        cached = data.libraries.filter(validEntry);
      }
      return cached;
    },
    /** O texto de uma biblioteca do índice, só se for exatamente o registrado. */
    async get(entry) {
      if (!validEntry(entry)) throw new LibraryError('officialIndex', {});
      const text = await get(entry.file);
      if (sha256Text(text) !== entry.sha256) { cached = null; throw new LibraryError('officialChanged', { name: entry.file }); }
      return { text, name: entry.file };
    },
  };
}
