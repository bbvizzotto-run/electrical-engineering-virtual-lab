/**
 * Um modelo e os arquivos .evlm que ele pede (`component('cargas/rl.evlm')`) num arquivo só (docs/evlm/README.md, "Um arquivo só"). A página do FastSim faz isso ao abrir, por link
 * ou da pasta: o modelo aberto simula, salva e viaja sem depender de mais nada.
 *
 *   packModel(texto, {path, files}) -> {text, packed: [{path, name, sha256, component?, library?}], left: [referência], changed: [cópia que a biblioteca mudou],
 *                                        libraries: [biblioteca lida e aceita], refused: [{ref, path, reason}]}
 *
 * Cada arquivo vira um submodelo do modelo principal, com nome próprio, e as referências passam a `component('#nome')`. De uma biblioteca `.evlib` (`conv = library('x.evlib')`),
 * entram só os componentes usados (`X = conv.buck(...)`, `component(conv.buck)`), cada um como uma cópia igual à que a paleta faz (`buck`, com `provenance`), e a linha do
 * `library` fica como está, com o arquivo ou o link de onde a biblioteca vem (Decisão 24 de docs/BIBLIOTECAS-COMPONENTES.md). É uma edição do texto, pelas posições do leitor: comentários,
 * espaços e ordem ficam como estavam. O que só vale num modelo principal (simulação, análise, sistema e checks) fica comentado. `left`: o que não foi lido e continua como estava.
 * @module evlm/pack
 */
import { parseEvlm } from './parser.js';
import { sha256Text } from './sha256.js';
import { FILE_REF, LIBRARY_REF, dirOf, isLink, joinPath, splitFileRef } from './files.js';
import { MODEL_LINES } from './language.js';
import { personName } from './work.js';
import { componentHash, parseLibrary } from '../component-library/format.js';

const ROOT_ONLY = new Set(['analysis', 'system', 'simulation']);
const isModel = (i) => i.type === 'model', inner = (m) => m.items.filter(isModel), all = (m) => [m, ...inner(m).flatMap(all)];
/** Os `component('x.evlm')` de um nó da árvore. */
function references(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => references(n, out));
  else if (node && typeof node === 'object') {
    if (node.type === 'call' && node.callee === 'component' && node.args[0]?.type === 'string' && FILE_REF.test(node.args[0].value.trim())) out.push(node.args[0]);
    for (const [k, v] of Object.entries(node)) if (k !== 'span' && v && typeof v === 'object') references(v, out);
  }
  return out;
}
/** Aplica trocas {from, to, text} num trecho, de trás para a frente. */
const change = (text, edits) => [...edits].sort((a, b) => b.from - a.from).reduce((t, e) => t.slice(0, e.from) + e.text + t.slice(e.to), text);
const comment = (t) => t.replace(/^([ \t]*)(?=\S)/gm, '$1% ');
/** Recua cada linha, menos as de dentro de uma cerca (código, tabelas): o conteúdo delas não muda. */
function indent(text) {
  let fence = null;
  return text.split('\n').map((l) => { const open = /^\s*(`{3,})/.exec(l), was = fence; if (open) fence = fence ? (open[1].length >= fence && /^\s*`+\s*$/.test(l) ? null : fence) : open[1].length; return was || !l.trim() ? l : `  ${l}`; }).join('\n');
}

/** As linhas de um bloco sem o recuo do `end` dele (a primeira já vem sem recuo): o componente de uma biblioteca fica recuado como um submodelo. */
function dedent(text) {
  const lines = text.split('\n'), pad = /^[ \t]*/.exec(lines.at(-1))[0].length;
  return lines.map((l, i) => (i === 0 ? l : l.slice(Math.min(pad, /^[ \t]*/.exec(l)[0].length)))).join('\n');
}
const quote = (s) => `'${String(s).replace(/\s*\n\s*/g, ' ').replace(/'/g, "''")}'`;
/** `provenance = source(...)` com as chaves que a linguagem conhece, na ordem dela (a mesma linha que a paleta escreve numa cópia). */
const provenanceText = (p) => `provenance = source(${MODEL_LINES.provenance.source.kw.filter((k) => typeof p[k] === 'string' && p[k]).map((k) => `${k}=${quote(p[k])}`).join(', ')})`;
/** O que a procedência de um submodelo do texto diz: {library, component, sha256, ...} ou null. */
function provenanceOf(node) {
  const v = node.items.find((i) => i.type === 'statement' && i.name === 'provenance')?.value;
  return v?.type === 'call' ? Object.fromEntries(v.kwargs.filter((k) => k.value.type === 'string').map((k) => [k.name, k.value.value])) : null;
}
/** O bloco de um componente como cópia no modelo: com o nome `name` e a procedência no lugar da que ele trazia (como a paleta copia). */
function copyBlock(text, name, provenance) {
  const lines = dedent(text).split('\n');
  lines[0] = lines[0].replace(/^(\s*model\s+)[A-Za-z_]\w*/, `$1${name}`);
  const kept = lines.filter((l, i) => i === 0 || !/^ {2}provenance\s*=/.test(l));
  return [kept[0], `  ${provenanceText(provenance)}`, ...kept.slice(1)].join('\n');
}
/**
 * Os outros componentes da biblioteca que um componente usa, direto ou por outro (`quadruplo` chama `dobro`): vão dentro da cópia, com o nome que têm, para que ela
 * simule igual fora da biblioteca, e entram no *hash* da cópia. Uma palavra igual ao nome do componente conta como uso (o mesmo critério do `x.evlm#sub`); a mais, nunca a menos.
 */
function partsOf(L, c) {
  const others = L.components.filter((x) => x !== c), used = [], words = (x) => new Set(x.text.match(/[A-Za-z_]\w*/g));
  for (let q = [c]; q.length;) { const w = words(q.shift()); for (const o of others) if (!used.includes(o) && w.has(o.name)) { used.push(o); q.push(o); } }
  return used.map((o) => dedent(o.text));
}
/** O bloco de uma cópia com as peças dentro dele, antes do `end` final. */
function withParts(block, parts) {
  if (!parts.length) return block;
  const at = block.lastIndexOf('\nend');
  return `${block.slice(0, at)}\n${parts.map(indent).join('\n')}${block.slice(at)}`;
}
/**
 * O texto de um componente de uma biblioteca lida (format.js, parseLibrary) como ele entra num modelo: o bloco, com as peças da biblioteca que ele usa dentro, e o *hash*
 * desse bloco (o da `provenance` da cópia; sem peças, é o mesmo da paleta). Null se a biblioteca não tem o componente.
 */
export function libraryComponentText(library, name) {
  const c = library?.components?.find((x) => x.name === name);
  if (!c) return null;
  const text = withParts(dedent(c.text), partsOf(library, c));
  return { text, sha256: componentHash(text) };
}
/**
 * As bibliotecas `.evlib` de um modelo e dos submodelos dele (Decisão 24 de docs/BIBLIOTECAS-COMPONENTES.md): a linha do `library(...)` fica como está (o arquivo ou o
 * link de onde a biblioteca veio, que a página mostra na paleta), cada componente usado vira uma cópia no modelo, como a paleta faz (o nome do componente, `buck_2` se
 * o nome já existe, e `provenance = source(...)` com a biblioteca, a versão e o *hash* do componente), e as chamadas passam a usar a cópia. Uma cópia que o modelo já
 * tem é reaproveitada só se é do mesmo componente, da mesma biblioteca e com o mesmo conteúdo (*hash*): duas versões do mesmo componente, de duas linhas `library`
 * com o mesmo id, viram duas cópias e convivem (Decisão 6), nunca uma só. Só as bibliotecas lidas e aceitas (o `sha256=` confere) dão cópias e vão para
 * `result.libraries`, que a página mostra na paleta; uma recusada pelo `sha256=` vai para `result.refused`, e uma que não foi lida, para `left`.
 */
function libraryEdits(src, root, path, files, names, blocks, result, left) {
  const edits = [], loaded = new Map(), chosen = new Map(), valid = new Map(), validRef = new Map();
  let unaccepted = 0;   // linhas library que não foram lidas ou foram recusadas: a origem de uma cópia sem `origin` pode ser uma delas
  const unique = (base) => { let n = base, k = 2; while (names.has(n)) n = `${base}_${k++}`; names.add(n); return n; };
  // as cópias que o modelo já tem (e as que este passo faz): {name, library, component, sha256}
  const copies = inner(root).map((m) => ({ m, o: provenanceOf(m) })).filter(({ o }) => o?.library && o.component).map(({ m, o }) => ({ name: m.name, library: o.library, component: o.component, sha256: o.sha256 ?? '', origin: o.origin ?? '' }));
  const readLib = (p) => {
    if (!loaded.has(p)) {
      const t = typeof files[p] === 'string' ? files[p].replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : null, r = t === null ? null : parseLibrary(t);
      loaded.set(p, r?.ok ? { library: r.library, sha256: sha256Text(files[p]) } : null);
    }
    return loaded.get(p);
  };
  const visit = (m, parent) => {
    const aliases = new Map(parent);
    for (const st of m.items.filter((i) => i.type === 'statement' && i.value?.type === 'call' && i.value.callee === 'library')) {
      const a = st.value.args[0], ref = a?.type === 'string' ? a.value.trim() : '';
      if (!LIBRARY_REF.test(ref)) { aliases.delete(st.name); continue; }
      const p = isLink(ref) ? ref : joinPath(dirOf(path), ref), lib = p && readLib(p);
      // não lida ou recusada, a declaração local esconde mesmo assim o apelido de mesmo nome do modelo de fora: `lib.x` fica como estava, nunca vira o componente da outra biblioteca
      if (!lib) { left.add(ref); aliases.delete(st.name); unaccepted++; continue; }
      // sha256= escrito: só um arquivo com esse conteúdo dá cópias e vai para a paleta; outro é recusado, e o modelo diz por quê ao compilar
      const pin = st.value.kwargs.find((k) => k.name === 'sha256')?.value;
      if (pin?.type === 'string' && pin.value.trim().toLowerCase() !== lib.sha256) { if (!result.refused.some((x) => x.ref === ref)) result.refused.push({ ref, path: p, reason: 'hash' }); aliases.delete(st.name); unaccepted++; continue; }
      // a identidade da origem é a linha: o arquivo ou link e, se houver, o sha256= que o fixa (`a.evlib#sha256=...`); duas linhas para o mesmo arquivo, uma
      // fixada e outra não, são duas origens, e uma recusada nunca é validada pela outra
      const key = pin?.type === 'string' ? `${ref}#sha256=${pin.value.trim().toLowerCase()}` : ref;
      valid.set(p, lib); validRef.set(key, { path: p, lib });
      aliases.set(st.name, { path: p, ref: key, lib });
    }
    const nameFor = (ref) => {
      const dot = ref.indexOf('.'), alias = ref.slice(0, dot), comp = ref.slice(dot + 1), d = aliases.get(alias);
      const L = d?.lib.library, now = L && libraryComponentText(L, comp);
      if (!now) return null;
      const id = `${d.ref}#${comp}`;   // cada origem (a linha, com o pin) é uma: o mesmo id de biblioteca em duas origens não mistura as cópias
      if (!chosen.has(id)) {
        // reaproveitada só se é a mesma origem (ou uma cópia sem origem, feita pela paleta): duas origens com o mesmo conteúdo hoje podem divergir amanhã
        const same = copies.find((x) => x.library === L.id && x.component === comp && x.sha256 === now.sha256 && (!x.origin || x.origin === d.ref));
        if (same) chosen.set(id, same.name);
        else {
          const name = unique(comp), title = L.title?.['pt-BR'] || L.title?.en || Object.values(L.title ?? {}).find(Boolean) || L.name;
          const provenance = { library: L.id, title, version: L.version, component: comp, sha256: now.sha256, ...(L.authors?.length ? { authors: L.authors.map(personName).join('; ') } : {}), ...(L.license ? { license: L.license } : {}), origin: d.ref };
          chosen.set(id, name);
          copies.push({ name, library: L.id, component: comp, sha256: now.sha256, origin: d.ref });
          result.packed.push({ path: d.path, name, sha256: now.sha256, component: comp, library: L.id, file: d.lib.sha256 });
          blocks.push(copyBlock(now.text, name, provenance));
        }
      }
      return chosen.get(id);
    };
    const walk = (n) => {
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (n === null || typeof n !== 'object' || n.type === 'model') return;
      const hit = (ref) => typeof ref === 'string' && ref.includes('.') && aliases.has(ref.slice(0, ref.indexOf('.')));
      if (n.type === 'call' && hit(n.callee) && n.span && src.startsWith(n.callee, n.span[0])) { const x = nameFor(n.callee); if (x) edits.push({ from: n.span[0], to: n.span[0] + n.callee.length, text: x }); }
      if (n.type === 'call' && n.callee === 'component' && n.args[0]?.type === 'name' && hit(n.args[0].name) && n.args[0].span) { const x = nameFor(n.args[0].name); if (x) edits.push({ from: n.args[0].span[0], to: n.args[0].span[1], text: x }); }
      for (const [k, v] of Object.entries(n)) if (k !== 'span' && v && typeof v === 'object') walk(v);
    };
    if (aliases.size) walk(m.items.filter((i) => i.type !== 'model'));
    for (const child of m.items.filter((i) => i.type === 'model')) visit(child, aliases);
  };
  visit(root, new Map());
  result.libraries = [...valid.keys()];
  // aviso de versão nova (etapa 16): cada cópia que o modelo tem é conferida com a origem dela. Com `origin` (o arquivo ou link do library que a fez), só essa origem
  // conta, e só se foi lida e aceita: uma ausente ou recusada pelo sha256= nunca é trocada por outra de mesmo id. Sem `origin` (uma cópia feita pela paleta), conta a
  // biblioteca aceita de mesmo id, e só quando todas as linhas library do modelo foram lidas e aceitas e elas concordam entre si; senão a origem não é inequívoca e nada
  // é oferecido
  for (const copy of copies) {
    let pick = null;
    if (copy.origin) {
      const v = validRef.get(copy.origin), c = v && v.lib.library.id === copy.library ? libraryComponentText(v.lib.library, copy.component) : null;
      if (c) pick = { p: v.path, lib: v.lib, c };
    } else if (!unaccepted) {
      // cópia sem origem (paleta, ou modelo empacotado antes do origin=): todas as bibliotecas aceitas de mesmo id têm de ter o componente e concordar; uma que o
      // tirou ou trocou torna a origem ambígua, e nada é oferecido
      const now = [...valid].filter(([, lib]) => lib.library.id === copy.library).map(([p, lib]) => ({ p, lib, c: libraryComponentText(lib.library, copy.component) }));
      if (now.length && now.every((x) => x.c) && !now.some((x) => x.c.sha256 === copy.sha256) && new Set(now.map((x) => x.c.sha256)).size === 1) pick = now[0];
    }
    if (!pick || pick.c.sha256 === copy.sha256) continue;
    const L = pick.lib.library;
    result.changed.push({ path: pick.p, ref: copy.origin || pick.p, library: L.id, component: copy.component, name: copy.name, was: copy.sha256, now: pick.c.sha256, version: L.version, text: pick.c.text, info: L });
  }
  return edits;
}

export function packModel(text, { path = '', files = {} } = {}) {
  const src = String(text).replace(/\r\n?/g, '\n'), main = parseEvlm(src);
  const result = { text: String(text), packed: [], left: [], changed: [], libraries: [], refused: [] };
  if (!main.model || main.errors.length) return result;
  const parsed = new Map(), names = new Set(all(main.model).map((m) => m.name)), chosen = new Map(), blocks = [], queue = [], left = new Set();
  const read = (p) => {
    if (!parsed.has(p)) { const t = typeof files[p] === 'string' ? files[p].replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') : null, tree = t === null ? null : parseEvlm(t); parsed.set(p, tree?.model && !tree.errors.length ? { text: t, root: tree.model } : null); if (parsed.get(p)) all(tree.model).forEach((m) => names.add(m.name)); }
    return parsed.get(p);
  };
  /** Todos os arquivos que se alcançam são lidos antes de dar nomes: um nome novo não pode esconder nem repetir nenhum outro. */
  const reach = (node, from, seen) => { for (const s of references(node)) { const p = joinPath(dirOf(from), splitFileRef(s.value.trim()).path); if (p && !seen.has(p)) { seen.add(p); const f = read(p); if (f) reach(f.root, p, seen); } } };
  reach(main.model, path, new Set());
  const unique = (base) => { let n = base, k = 2; while (names.has(n)) n = `${base}_${k++}`; names.add(n); return n; };
  /** O nome do submodelo que fica no lugar de uma referência, ou null quando o arquivo (ou o submodelo pedido) não existe. */
  const nameFor = (ref, from) => {
    const { path: rel, sub } = splitFileRef(ref), p = joinPath(dirOf(from), rel), f = p && read(p), node = f && (sub ? all(f.root).slice(1).find((m) => m.name === sub) : f.root);
    if (!node) { left.add(ref); return null; }
    const id = `${p}#${sub ?? ''}`;
    if (!chosen.has(id)) { chosen.set(id, unique(`${node.name}_file`)); queue.push({ path: p, sub, file: f, node, name: chosen.get(id) }); }
    return chosen.get(id);
  };
  const refEdits = (node, from, offset = 0) => references(node).flatMap((s) => { const n = nameFor(s.value.trim(), from); return n ? [{ from: s.span[0] - offset, to: s.span[1] - offset, text: `'#${n}'` }] : []; });
  const lineStart = (t, i) => t.lastIndexOf('\n', i - 1) + 1;
  /** O texto de um modelo de arquivo como submodelo: nome novo, referências novas, e o que é só do principal comentado. */
  const block = ({ path: p, sub, file, node, name }) => {
    const [a, b] = node.span, t = file.text, header = /^model\s+([A-Za-z_]\w*)/.exec(t.slice(a, b));
    const gone = node.items.filter((i) => (i.type === 'statement' && ROOT_ONLY.has(i.name)) || (i.type === 'section' && i.name === 'checks')), kept = { ...node, items: node.items.filter((i) => !gone.includes(i)) };
    const edits = [{ from: header[0].length - header[1].length, to: header[0].length, text: name }, ...refEdits(kept, p, a), ...gone.map((i) => ({ from: i.span[0] - a, to: i.span[1] - a, text: comment(t.slice(...i.span)) }))];
    // 'x.evlm#sub': os outros submodelos do arquivo que ele usa, direto ou por outro, vão dentro dele
    if (sub) {
      const others = all(file.root).slice(1).filter((m) => m !== node && !all(node).includes(m) && !all(m).includes(node)), used = [], words = (m) => new Set(t.slice(...m.span).match(/[A-Za-z_]\w*/g));
      for (let q = [node]; q.length;) { const w = words(q.shift()); for (const m of others) if (!used.includes(m) && w.has(m.name) && !others.some((o) => o !== m && all(o).includes(m) && used.includes(o))) { used.push(m); q.push(m); } }
      if (used.length) edits.push({ from: b - a - 3, to: b - a - 3, text: used.map((m) => indent(change(t.slice(lineStart(t, m.span[0]), m.span[1]), refEdits(m, p, lineStart(t, m.span[0]))).trimStart()) + '\n').join('') });
    }
    const sha256 = sha256Text(files[p]); result.packed.push({ path: p, name, sha256 });
    return `% ${p}${sub ? `#${sub}` : ''} sha256=${sha256}\n${change(t.slice(a, b), edits)}`;
  };
  const edits = refEdits(main.model, path);
  while (queue.length) blocks.push(block(queue.shift()));
  edits.push(...libraryEdits(src, main.model, path, files, names, blocks, result, left));
  result.left = [...left];
  if (!blocks.length && !edits.length) return result;
  const end = lineStart(src, main.model.span[1] - 1);
  result.text = change(src, [...edits, ...(blocks.length ? [{ from: end, to: end, text: blocks.map((x) => `\n${indent(x)}\n`).join('') }] : [])]);
  if (/\r\n/.test(text)) result.text = result.text.replace(/\n/g, '\r\n');
  return result;
}

/**
 * Os arquivos que um modelo traz de fora na seção `files` (`limit_h = remote('https://.../limit.h', name='limit.h', sha256='...')`, docs/evlm/PLANO.md etapa 15),
 * de todos os modelos do texto: [{url, name, sha256, auth, line, span, model, fenced}]. `name` é o do `name=`, ou o fim do endereço; `model` é o nome do modelo que
 * declara; `fenced`, se esse modelo já tem a cópia numa cerca (não precisa baixar de novo).
 */
export function remoteFiles(text) {
  const tree = parseEvlm(String(text).replace(/\r\n?/g, '\n'));
  if (!tree.model || tree.errors.length) return [];
  return remoteIn(tree.model).map(({ node, ...f }) => ({ ...f, model: node.name }));
}
function remoteIn(root) {
  const out = [];
  for (const m of all(root)) {
    for (const sec of m.items.filter((i) => i.type === 'section' && i.name === 'files')) {
      for (const st of sec.statements ?? []) {
        const v = st.value;
        if (v?.type !== 'call' || v.callee !== 'remote' || v.args[0]?.type !== 'string') continue;
        const kw = (k) => { const x = v.kwargs.find((a) => a.name === k)?.value; return x?.type === 'string' ? x.value.trim() : ''; };
        const url = v.args[0].value.trim();
        const name = kw('name') || url.split(/[?#]/, 1)[0].split('/').pop() || '';
        const fenced = m.items.some((i) => i.type === 'fence' && String(i.attrs?.file ?? '') === name);   // a cópia já está no modelo que declara (Decisão 24)
        out.push({ url, name, sha256: kw('sha256').toLowerCase(), auth: kw('auth'), line: st.line, span: st.span, node: m, fenced });
      }
    }
  }
  return out;
}

/** Um arquivo que não vai para dentro do modelo: um binário (`.wasm` e outros que não são texto) fica só na pasta do projeto (decisão do Lucas, 27/12/2026). */
export const isFolderOnly = (name) => !/\.(c|h|cc|cpp|hpp|inc|txt|csv)$/i.test(String(name));
/**
 * O que veio de um endereço de `files` confere com a declaração? `body` é o texto ou os bytes baixados. O `sha256=` é opcional; quando escrito, é o do que foi
 * baixado, byte a byte. -> {ok, sha256, reason: 'missing' | 'hash' | undefined}. Serve a qualquer um que baixe esses arquivos (a página ao abrir, o gerenciador da pasta).
 */
export function checkRemote(decl, body) {
  if (body === undefined || body === null) return { ok: false, sha256: '', reason: 'missing' };
  const sha256 = sha256Text(body);
  return decl?.sha256 && decl.sha256 !== sha256 ? { ok: false, sha256, reason: 'hash' } : { ok: true, sha256 };
}

/**
 * Os arquivos de texto de `files` que foram baixados (`got[endereço] = {text}`) dentro do modelo, como cercas do modelo que os declara (`` ```c file=limit.h ``); a linha
 * `remote(...)` fica como está, com o link de onde o arquivo vem (Decisão 24 de docs/BIBLIOTECAS-COMPONENTES.md), e um arquivo que já tem cerca no modelo que o declara
 * não é trocado. Um binário (`.wasm`) nunca vai para o modelo: fica só na pasta do projeto (`folderOnly`), e quem o usa o baixa e confere com checkRemote. Cada
 * declaração é do seu modelo: dois submodelos com o mesmo `name=` e endereços diferentes recebem cada um o seu arquivo; no mesmo modelo, o mesmo nome com dois
 * endereços é recusado (`collisions`) e fica como estava. Um arquivo que não veio, ou cujo conteúdo não é o do `sha256=` (opcional), também fica (`left`). Um texto
 * com CRLF vai para a cerca com LF, como todo o modelo; o `sha256=` é conferido no que foi baixado.
 * -> {text, packed: [{name, url, sha256, model}], left: [nome], collisions: [{model, name, urls}], folderOnly: [nome]}.
 */
export function packRemoteFiles(text, got = {}) {
  const src = String(text).replace(/\r\n?/g, '\n'), tree = parseEvlm(src), result = { text: String(text), packed: [], left: [], collisions: [], folderOnly: [] };
  if (!tree.model || tree.errors.length) return result;
  const edits = [], byModel = new Map();
  const declared = remoteIn(tree.model);
  for (const f of declared) {
    if (f.fenced) continue;   // a cópia já está no modelo: o link fica para quem quiser atualizar
    const urls = [...new Set(declared.filter((o) => o.node === f.node && o.name === f.name).map((o) => o.url))];
    if (urls.length > 1) { if (!result.collisions.some((c) => c.model === f.node.name && c.name === f.name)) result.collisions.push({ model: f.node.name, name: f.name, urls }); result.left.push(f.name); continue; }
    if (f.auth) { result.left.push(f.name); continue; }   // de repositório privado (etapa 18): fica como link, mesmo que o endereço seja o de um público
    if (isFolderOnly(f.name)) { result.folderOnly.push(f.name); continue; }   // o .wasm fica só na pasta: nunca vai para o modelo
    const g = got[f.url], body = g?.text, { ok, sha256 } = checkRemote(f, body);
    if (!ok) { result.left.push(f.name); continue; }
    const fences = byModel.get(f.node) ?? new Map();
    byModel.set(f.node, fences);
    if (fences.has(f.name)) continue;   // o mesmo arquivo declarado duas vezes no mesmo modelo: uma cerca
    const lines = String(body).replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    const ticks = '`'.repeat(lines.reduce((max, l) => Math.max(max, (/^\s*(`+)\s*$/.exec(l)?.[1].length ?? 0) + 1), 3));
    fences.set(f.name, [`${ticks}${/\.csv$/i.test(f.name) ? 'csv' : 'c'} file=${f.name}`, ...lines, ticks].join('\n'));
    result.packed.push({ name: f.name, url: f.url, sha256, model: f.node.name });
  }
  if (!byModel.size) return result;
  const depth = new Map([[tree.model, 1]]);
  for (const m of all(tree.model)) for (const c of inner(m)) depth.set(c, depth.get(m) + 1);
  for (const [m, fences] of byModel) {
    const end = src.lastIndexOf('\n', m.span[1] - 2) + 1;
    edits.push({ from: end, to: end, text: [...fences.values()].map((x) => { let t = x; for (let i = 0; i < depth.get(m); i++) t = indent(t); return `\n${t}\n`; }).join('') });
  }
  result.text = change(src, edits);
  if (/\r\n/.test(text)) result.text = result.text.replace(/\n/g, '\r\n');
  return result;
}
