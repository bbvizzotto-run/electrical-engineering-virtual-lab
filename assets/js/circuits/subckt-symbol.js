// Símbolo de um componente `.evlib` de Spice (docs/COMPONENTES-PERSONALIZADOS.md, D11): a mesma seção `external` que o FastSim lê, ao lado da cerca
// ```spice. O bloco `spice_subckt` desenha dela o tamanho, o título, as linhas, setas, círculos e traços e os textos simples; o comportamento elétrico
// continua no `.subckt`. Fica de fora, com o nome em `lost`: glyph (é do FastSim), texto com LaTeX (`$...$`), desenho com `when=` (o bloco Spice não tem
// tipos para escolher), desenho de outra vista (`view=`), imagem, título com mais de 80 caracteres (`label`) e os últimos desenhos que passariam do
// tamanho que o bloco guarda (SYMBOL_PARAM_MAX). O resultado é sempre um símbolo que o bloco aceita (readSymbolParam). Os lados de `pin(side=...)` valem para os pinos do `.subckt` de mesmo nome (esquerda,
// direita ou embaixo; o bloco não tem pinos no alto). Módulo sem DOM.
//
//   spiceSymbolOf(componentText, names) -> {symbol: {label?, width?, height?, drawings?} | null, sides: {pino: 'l'|'r'|'b'}, lost: [nomes]}
//   symbolParam(symbol) -> texto JSON para o parâmetro `symbol` do bloco ('' sem símbolo)
//   (a conferência do parâmetro, readSymbolParam, é do bloco: editor/domains/analog-subckt-block.js)
import { parseEvlm } from '../evlm/parser.js';
import { expandEvlm } from '../evlm/expand.js';
import { symbolFromExternal } from '../evlm/symbol-drawings.js';
import { SYMBOL_KINDS, SYMBOL_LABEL_MAX, SYMBOL_PARAM_MAX, readSymbolParam } from '../editor/domains/analog-subckt-block.js?v=1.1.183';

const SIDE = { left: 'l', right: 'r', bottom: 'b' };

const plain = (v) => (v?.type === 'string' ? v.value : v?.type === 'name' ? v.name : undefined);

/** O símbolo e os lados dos pinos que a seção `external` de um componente dá; `names`: os pinos do `.subckt`, como o bloco os chama. */
export function spiceSymbolOf(componentText, names = []) {
  const src = `evlm 1\nmodel w\n${componentText}\nend\n`, parsed = parseEvlm(src);
  const node = parsed.model?.items?.find((i) => i.type === 'model');
  const ext = node?.items?.find((i) => i.type === 'section' && i.name === 'external');
  const out = { symbol: null, sides: {}, lost: [] };
  if (parsed.errors.length || !ext) return out;
  // os pinos: só o lado, para os pinos do .subckt de mesmo nome
  const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
  for (const s of ext.statements) {
    if (s.value?.type !== 'call' || s.value.callee !== 'pin') continue;
    const side = SIDE[plain(s.value.kwargs?.find((k) => k.name === 'side')?.value)], name = lower.get(String(s.name).toLowerCase());
    if (name && side) out.sides[name] = side; else out.lost.push(s.name);
  }
  // o resto passa pelo mesmo leitor do FastSim
  const rest = ext.statements.filter((s) => !(s.value?.type === 'call' && s.value.callee === 'pin')).map((s) => src.slice(s.span[0], s.span[1]));
  if (!rest.length) return out;
  const x = expandEvlm(`evlm 1\nmodel c\nexternal\n${rest.join('\n')}\nend\nend\n`, { tolerant: true });
  const ir = x.ir?.models?.c?.external ?? x.ir?.root?.external ?? [];
  const read = symbolFromExternal(ir);
  out.lost.push(...read.lost);
  const sym = read.symbol, drawings = [];
  for (const d of sym.drawings ?? []) {
    const ok = d.type === 'note' ? !String(d.params?.text ?? '').includes('$') && !d.when && !d.view
      : d.type === 'drawing' && SYMBOL_KINDS.has(d.params?.kind) && !d.when && !d.view;
    if (ok) drawings.push(d); else out.lost.push(d.id);
  }
  if (sym.label && sym.label.length > SYMBOL_LABEL_MAX) out.lost.push('label');
  const label = sym.label && sym.label.length <= SYMBOL_LABEL_MAX ? sym.label : '';
  const build = (list) => ({ ...(label ? { label } : {}), ...(sym.width ? { width: sym.width } : {}), ...(sym.height ? { height: sym.height } : {}), ...(list.length ? { drawings: list } : {}) });
  // the drawings that fit in what the block carries, in the order of the text; the others are named in `lost`
  let kept = drawings;
  while (kept.length && symbolParam(build(kept)).length > SYMBOL_PARAM_MAX) kept = kept.slice(0, -1);
  out.lost.push(...drawings.slice(kept.length).map((d) => d.id));
  const symbol = build(kept);
  out.symbol = Object.keys(symbol).length ? symbol : null;
  if (out.symbol && !readSymbolParam(symbolParam(out.symbol))) { out.lost.push('symbol'); out.symbol = null; }   // never a parameter the block would refuse
  return out;
}

export const symbolParam = (symbol) => (symbol ? JSON.stringify(symbol) : '');
