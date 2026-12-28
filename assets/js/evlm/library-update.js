/**
 * O aviso de versão nova (docs/evlm/PLANO.md, etapa 16; docs/BIBLIOTECAS-COMPONENTES.md, Decisão 24): o modelo guarda a cópia de cada componente que usa e a linha do
 * `library(...)` de onde ela veio. Ao abrir, a página lê a biblioteca de novo (da pasta ou do link) e, quando um componente mudou desde a cópia (o *hash* da `provenance`
 * difere do atual, por exemplo um commit novo num `@main`), oferece Atualizar, Manter e Ver mudanças. Aqui fica o que não depende da página.
 *
 *   copyText(texto, nome)   -> o bloco da cópia `nome` no modelo, sem o recuo e sem a linha `provenance`, ou null
 *   lineDiff(antes, depois) -> [{op: ' ' | '-' | '+', line}], linha a linha (maior subsequência comum)
 *   diffText(antes, depois) -> o mesmo como texto, `- ` e `+ ` na frente das linhas que mudam, com até 2 linhas iguais de contexto
 * @module evlm/library-update
 */
import { parseEvlm } from './parser.js';

const LIMIT = 4000;   // linhas: acima disso, o diff mostra tudo como trocado em vez de gastar memória

export function copyText(text, name) {
  const src = String(text).replace(/\r\n?/g, '\n'), tree = parseEvlm(src);
  const node = tree.model?.items.find((i) => i.type === 'model' && i.name === name);
  if (!node) return null;
  const lines = src.slice(src.lastIndexOf('\n', node.span[0] - 1) + 1, node.span[1]).split('\n');
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)[0].length));
  return withoutProvenance(lines.map((l) => l.slice(Math.min(pad, /^[ \t]*/.exec(l)[0].length))).join('\n'));
}
/** O bloco sem a linha `provenance = source(...)` do primeiro nível e com o nome trocado por `name` (para comparar a cópia com o componente da biblioteca). */
export function comparable(block, name) {
  const lines = withoutProvenance(String(block)).split('\n');
  lines[0] = lines[0].replace(/^(\s*model\s+)[A-Za-z_]\w*/, `$1${name}`);
  return lines.join('\n');
}
const withoutProvenance = (block) => block.split('\n').filter((l, i) => i === 0 || !/^ {2}provenance\s*=/.test(l)).join('\n');

export function lineDiff(before, after) {
  const a = String(before).split('\n'), b = String(after).split('\n');
  if (a.length * b.length > LIMIT * LIMIT / 4) return [...a.map((line) => ({ op: '-', line })), ...b.map((line) => ({ op: '+', line }))];
  const n = a.length, m = b.length, len = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ op: ' ', line: a[i] }); i++; j++; }
    else if (len[i + 1][j] >= len[i][j + 1]) out.push({ op: '-', line: a[i++] });
    else out.push({ op: '+', line: b[j++] });
  }
  while (i < n) out.push({ op: '-', line: a[i++] });
  while (j < m) out.push({ op: '+', line: b[j++] });
  return out;
}

export function diffText(before, after, { context = 2 } = {}) {
  const d = lineDiff(before, after), keep = d.map((x, k) => x.op !== ' ' || d.slice(Math.max(0, k - context), k + context + 1).some((y) => y.op !== ' '));
  const out = [];
  d.forEach((x, k) => { if (keep[k]) out.push(`${x.op === ' ' ? ' ' : x.op} ${x.line}`); else if (keep[k - 1]) out.push('  …'); });
  return out.join('\n');
}
