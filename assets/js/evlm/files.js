/**
 * Arquivos .evlm da pasta aberta que um modelo pede com `component('x.evlm')` (docs/evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md, seção 7):
 * caminhos relativos ao arquivo que os escreve, nada fora da pasta, e a pré-passagem que reúne os textos antes de compilar. Só depende de c-conditionals.js (puro, sem DOM), e não de
 * nenhum outro módulo, para o Worker do EEVL Scripts poder fazer a pré-passagem sem carregar o leitor, o compilador nem o catálogo.
 *
 *   joinPath(pasta, relativo)           -> caminho normalizado na pasta aberta, ou null (fora dela, absoluto, com esquema)
 *   dirOf(caminho), splitFileRef(ref)   -> a pasta de um caminho; {path, sub} de 'x.evlm#sub'
 *   fileRefs(texto, {links})            -> as referências component('x.evlm') e library('x.evlib') de verdade (fora de comentários e textos); com `links`,
 *                                          também as bibliotecas por link (`library('https://.../x.evlib')`, etapa 15)
 *   collectFiles(texto, {path, values, read, links, programs}), collectFilesAsync(...) -> {files, missing, skipped}
 *   withSkipped(resultado)              -> o mapa para o compilador, com {skipped: motivo} no lugar do que um limite deixou de fora
 * @module evlm/files
 */

import { includesOf } from './c-conditionals.js';

/** Um texto que aponta um arquivo: termina em `.evlm`, com `#submodelo` opcional. */
export const FILE_REF = /\.evlm(#[^#]*)?$/i;
/** Um texto que aponta uma biblioteca de componentes: termina em `.evlib` (`library('lib/conversores.evlib')`). */
export const LIBRARY_REF = /\.evlib$/i;
/** Um endereço com esquema (`https://...`, `github:dono/repo@versão/caminho`): um link, não um caminho da pasta. */
export const isLink = (ref) => /^[A-Za-z][A-Za-z0-9+.-]*:/.test(String(ref ?? '').trim());
const plainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** Limites da leitura de arquivos: quantos arquivos um modelo pode puxar e quão fundo vai a cadeia de arquivos. */
export const FILE_LIMITS = Object.freeze({ files: 32, depth: 8, chars: 2_000_000 });
/** Os programas dos blocos (C e cabeçalhos, .wasm): quantas leituras e o tamanho de um .wasm em base64 (4 MiB de bytes). */
export const PROGRAM_LIMITS = Object.freeze({ files: 64, wasmChars: 5_592_408 });

/** A pasta de um caminho (`conv/buck.evlm` -> `conv`). */
export const dirOf = (path) => (String(path ?? '').includes('/') ? String(path).slice(0, String(path).lastIndexOf('/')) : '');
/**
 * Um caminho relativo à pasta de quem o escreve, já normalizado (`conv` + `../cargas/rl.evlm` -> `cargas/rl.evlm`), ou null quando sai da
 * pasta aberta, é absoluto ou tem esquema (`/x`, `C:`, `https:`): nada fora da pasta é lido.
 */
export function joinPath(dir, rel) {
  const r = String(rel ?? '');
  if (!r || r.startsWith('/') || r.startsWith('\\') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(r) || r.includes('\\')) return null;
  const out = [];
  for (const part of [...(dir ? String(dir).split('/') : []), ...r.split('/')]) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); continue; }
    out.push(part);
  }
  return out.length ? out.join('/') : null;
}
/** `'cargas/rl.evlm#rl'` -> {path: 'cargas/rl.evlm', sub: 'rl'}. */
export const splitFileRef = (ref) => { const i = String(ref).indexOf('#'); return i < 0 ? { path: String(ref), sub: null } : { path: String(ref).slice(0, i), sub: String(ref).slice(i + 1) || null }; };

/**
 * As referências `component('x.evlm')` de um texto .evlm (ou de um script do EEVL Scripts, que tem as mesmas regras de comentário e de
 * texto), com as regras léxicas do leitor (parser.js), sem montar a árvore: `%` e `#` comentam até o fim da linha fora de um texto; um
 * texto vai de ' a ' (ou de " a "), com a aspa dobrada como escape ('it''s'); uma cerca de três crases ou mais (código C ou EEVL Scripts
 * de um bloco) é pulada inteira enquanto não há parêntese aberto; ' colada a um nome é a transposta do EEVL Scripts. Só conta `component` seguido de `(` e de um texto que termina em
 * `.evlm` (com `#sub` opcional): a palavra component dentro de um texto ou de um comentário não conta.
 */
function lex(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const toks = [];   // {t: 'word'|'str'|'(', v}
  let depth = 0;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const fence = depth === 0 && /^\s*(`{3,})/.exec(line);
    if (fence) {
      const close = new RegExp(`^\\s*\`{${fence[1].length},}\\s*$`);
      let end = li + 1;
      while (end < lines.length && !close.test(lines[end])) end++;
      li = end;
      toks.push({ t: 'other' });
      continue;
    }
    for (let i = 0; i < line.length;) {
      const c = line[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      if (c === '%' || c === '#') break;
      // no EEVL Scripts, ' logo depois de um nome, número ou fecha-parêntese é a transposta (A'), não o começo de um texto
      if (c === "'" && i > 0 && /[\w)\]}.']/.test(line[i - 1])) { toks.push({ t: 'other' }); i++; continue; }
      if (c === "'" || c === '"') {
        let j = i + 1, v = '';
        while (j < line.length) {
          if (line[j] === c) { if (line[j + 1] === c) { v += c; j += 2; continue; } j++; break; }
          v += line[j++];
        }
        toks.push({ t: 'str', v }); i = j; continue;
      }
      const w = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*/.exec(line.slice(i));
      if (w) { toks.push({ t: 'word', v: w[0] }); i += w[0].length; continue; }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
      toks.push({ t: c === '(' ? '(' : 'other', v: c }); i++;
    }
  }
  return toks;
}
export function fileRefs(src, { links = false } = {}) {
  const out = [], toks = lex(src);
  for (let k = 0; k + 2 < toks.length; k++) {
    if (toks[k].t === 'word' && toks[k].v === 'component' && toks[k + 1].t === '(' && toks[k + 2].t === 'str' && FILE_REF.test(toks[k + 2].v.trim())) out.push(toks[k + 2].v.trim());
    // `library('x.evlib')`: a biblioteca de componentes que o modelo usa por referência (docs/evlm/PLANO.md, etapa 14); um link fica para a etapa 15
    else if (toks[k].t === 'word' && toks[k].v === 'library' && toks[k + 1].t === '(' && toks[k + 2].t === 'str' && LIBRARY_REF.test(toks[k + 2].v.trim()) && (links || !isLink(toks[k + 2].v))) out.push(toks[k + 2].v.trim());
  }
  return out;
}
/**
 * Os arquivos de programa que os blocos do modelo guardam na pasta: `file='ctl/principal.c'` (C Code Block, Simulated DSP) e `file='ctl/obs.wasm'` (BlackBox),
 * com as mesmas regras léxicas de fileRefs. Caminhos relativos à RAIZ da pasta (não ao arquivo que os escreve). Devolve [{path, kind: 'c' | 'wasm'}] já normalizados.
 */
export function blockFileRefs(src) {
  const out = [], toks = lex(src);
  for (let k = 0; k + 2 < toks.length; k++) {
    if (toks[k].t !== 'word' || toks[k].v !== 'file' || toks[k + 1].t !== 'other' || toks[k + 1].v !== '=' || toks[k + 2].t !== 'str') continue;
    const m = /\.(c|wasm)$/i.exec(toks[k + 2].v.trim());
    const path = m && joinPath('', toks[k + 2].v.trim());
    if (path && !out.some((o) => o.path === path)) out.push({ path, kind: m[1].toLowerCase() === 'c' ? 'c' : 'wasm' });
  }
  return out;
}

/**
 * A coleta em largura dos arquivos que um texto (e os valores dados de fora) pedem, cada caminho relativo ao arquivo que o escreve.
 * Respeita os limites (FILE_LIMITS: quantas leituras, lidas ou não, quão fundo, quão grande) e diz qual foi ultrapassado (`skipped`), separado do
 * arquivo que não existe (`missing`). Só as referências de verdade contam (fileRefs): uma comentada não gasta o limite.
 */
function collector(text, path, values, { links = false, programs = true } = {}) {
  const files = {}, missing = [], skipped = {}, queue = [];
  let attempts = 0, programAttempts = 0;   // cada leitura tentada conta, lida ou não: 50 referências a arquivos que não existem não fazem 50 leituras
  const known = (p) => p in files || p in skipped || missing.includes(p) || queue.some((q) => q.path === p);
  const want = (ref, from, depth) => {
    // um link é lido pelo endereço como foi escrito (quem lê sabe baixar), e só quando `links` pede; um caminho, relativo a quem o escreve
    const { path: rel } = splitFileRef(ref), p = isLink(ref) ? (links ? String(ref).trim() : null) : joinPath(dirOf(from), rel);
    if (!p || known(p)) return;
    if (depth > FILE_LIMITS.depth) { skipped[p] = 'depth'; return; }
    queue.push({ path: p, depth });
  };
  // os programas dos blocos (`file='ctl/principal.c'`, `file='ctl/obs.wasm'`) e os cabeçalhos que o C inclui: lidos junto, sem entrar na conta dos .evlm; uma ausência não é erro aqui
  // (quem simula diz qual arquivo falta), e um .wasm vai como base64 em texto, porque o mapa é de textos
  const wantProgram = (p, kind) => { if (p && !known(p)) queue.push({ path: p, depth: 0, kind }); };
  const scan = (src, from, depth) => {
    for (const ref of fileRefs(src, { links })) want(ref, from, depth + 1);
    if (programs) for (const b of blockFileRefs(src)) wantProgram(b.path, b.kind);
  };
  scan(text, path, 0);
  for (const v of Object.values(values ?? {})) {
    if (plainObject(v) && typeof v.ref === 'string' && (v.source === 'file' || (v.source === undefined && FILE_REF.test(v.ref)))) want(v.ref, path, 1);
  }
  return {
    next: () => {
      while (queue.length) {
        const q = queue.shift();
        if (q.kind) { if (programAttempts >= PROGRAM_LIMITS.files) { skipped[q.path] = 'count'; continue; } programAttempts++; return q; }
        if (attempts >= FILE_LIMITS.files) { skipped[q.path] = 'count'; continue; }
        attempts++;
        return q;
      }
      return null;
    },
    /** `t`: o texto, null (não existe) ou {error: 'fileTooLarge' | ...} (existe, mas não pôde ser lido). */
    take(q, t) {
      if (q.kind) {
        if (t && typeof t === 'object' && (t.error === 'fileTooLarge' || t.error === 'budget')) { skipped[q.path] = t.error === 'budget' ? 'budget' : 'size'; return; }
        if (typeof t !== 'string') return;
        if (t.length > (q.kind === 'wasm' ? PROGRAM_LIMITS.wasmChars : FILE_LIMITS.chars)) { skipped[q.path] = 'size'; return; }
        files[q.path] = t;
        if (q.kind !== 'wasm') for (const inc of includesOf(t)) { if (inc === 'eevl.h') continue; if (!/\.[ch]$/i.test(inc)) continue; wantProgram(joinPath(dirOf(q.path), inc), 'h'); wantProgram(joinPath('', inc), 'h'); }
        return;
      }
      if (t && typeof t === 'object' && (t.error === 'fileTooLarge' || t.error === 'budget')) { skipped[q.path] = t.error === 'budget' ? 'budget' : 'size'; return; }
      if (typeof t !== 'string') { missing.push(q.path); return; }
      if (t.length > FILE_LIMITS.chars) { skipped[q.path] = 'size'; return; }
      files[q.path] = t;
      scan(t, q.path, q.depth);
    },
    result: () => ({ files, missing, skipped }),
  };
}

/**
 * Os arquivos .evlm que um texto (e os valores dados de fora) pedem, com `read(caminho) -> texto | null | {error}`, que lê da pasta
 * aberta: a pré-passagem que o Worker do EEVL Scripts faz antes do pedido, para o compilador (síncrono) receber o mapa pronto.
 * Devolve {files: {caminho: texto}, missing: [caminho], skipped: {caminho: 'count' | 'depth' | 'size' | 'budget'}}.
 */
export function collectFiles(text, { path = '', values = {}, read, links = false, programs = true }) {
  const c = collector(text, path, values, { links, programs });
  for (let q = c.next(); q; q = c.next()) {
    let t = null;
    try { t = read(q.path); } catch { t = null; }
    c.take(q, t);
  }
  return c.result();
}
/** O mesmo, com `read` assíncrono: a página do EEVL Scripts lê só as dependências na pasta do computador, subpastas incluídas. */
export async function collectFilesAsync(text, { path = '', values = {}, read, links = false, programs = true }) {
  const c = collector(text, path, values, { links, programs });
  for (let q = c.next(); q; q = c.next()) {
    let t = null;
    try { t = await read(q.path); } catch { t = null; }
    c.take(q, t);
  }
  return c.result();
}

/** Os arquivos que não foram lidos por um limite, no formato que o compilador entende (`files[caminho] = {skipped: motivo}`). */
export const withSkipped = ({ files, skipped }) => ({ ...files, ...Object.fromEntries(Object.entries(skipped).map(([p, why]) => [p, { skipped: why }])) });
