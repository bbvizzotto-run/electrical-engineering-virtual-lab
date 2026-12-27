// Fios a 45° do unifilar SEP (docs/SEP-DESENHO-UNIFILAR.md, R7). Módulo puro, sem DOM.
// Um segmento é válido se for horizontal, vertical ou a 45° exatos (|dx| = |dy|). Segmentos a 45° só são aceitos em fio de POTÊNCIA entre
// dois componentes da MESMA região SEP (fio de sinal e fios fora da região continuam ortogonais). O roteador automático continua ortogonal:
// o 45° só existe quando alguém o desenha ou o texto o traz, e mover um dos extremos volta o fio para o traçado ortogonal.
export const segmentKind = (a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx === 0 && dy === 0) return 'point';
  if (dy === 0) return 'h';
  if (dx === 0) return 'v';
  return Math.abs(dx) === Math.abs(dy) ? 'd' : 'bad';
};

/** Todo segmento horizontal, vertical ou a 45°. */
export const isOrthogonalOr45 = (pts) => pts.every((q, i) => i === 0 || segmentKind(pts[i - 1], q) !== 'bad');

/** O caminho tem algum segmento a 45°. */
export const hasDiagonal = (pts) => pts.some((q, i) => i > 0 && segmentKind(pts[i - 1], q) === 'd');

const membersOf = (c) => { try { const v = JSON.parse(c.params?.members ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

/**
 * O fio `w` pode ter segmentos a 45°? `portKind(componentId, portId)` diz o tipo da porta ('electrical' | 'bundle' = potência).
 * Exige os dois extremos em pinos de componentes e ambos membros de uma mesma região SEP.
 */
export function mayBeDiagonal(state, w, portKind) {
  const a = w.from?.componentId, b = w.to?.componentId;
  if (!a || !b) return false;
  const power = (e) => ['electrical', 'bundle'].includes(portKind(e.componentId, e.portId));
  if (!power(w.from) || !power(w.to)) return false;
  return state.components.some((c) => c.type === 'sep_region' && (() => { const m = membersOf(c); return m.includes(a) && m.includes(b); })());
}

/**
 * Chanfra os cantos de 90° do traçado ortogonal `pts` (caminho completo, extremos incluídos) com cortes a 45° de até `size` px.
 * O corte de cada canto cabe nas duas pernas (uma perna entre dois cantos é dividida ao meio) e fica em múltiplos de `grid`;
 * canto que não comporta o menor corte fica reto. Os extremos não se movem. Devolve o novo caminho completo.
 */
export function chamferPath(pts, size = 20, grid = 10) {
  const n = pts.length, len = (i) => Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
  const out = [{...pts[0]}];
  for (let k = 1; k < n - 1; k++) {
    const a = pts[k - 1], v = pts[k], b = pts[k + 1], kin = segmentKind(a, v), kout = segmentKind(v, b);
    const corner = (kin === 'h' && kout === 'v') || (kin === 'v' && kout === 'h');
    const room = Math.min(len(k - 1) / (k - 1 === 0 ? 1 : 2), len(k) / (k + 1 === n - 1 ? 1 : 2));
    const cut = Math.min(size, Math.floor(room / grid) * grid);
    if (!corner || cut < grid) { out.push({...v}); continue; }
    const u = (p, q) => ({x: Math.sign(q.x - p.x), y: Math.sign(q.y - p.y)});
    const din = u(a, v), dout = u(v, b);
    out.push({x: v.x - din.x * cut, y: v.y - din.y * cut}, {x: v.x + dout.x * cut, y: v.y + dout.y * cut});
  }
  out.push({...pts[n - 1]});
  return out.filter((p, i) => i === 0 || p.x !== out[i - 1].x || p.y !== out[i - 1].y);   // dois cortes que se encontram na mesma perna dividem o ponto
}

/**
 * Desfaz os chanfros de `pts` (caminho completo): cada trecho de segmentos a 45° entre dois segmentos horizontais/verticais volta a ser
 * um canto de 90° (ou dois, quando o trecho liga duas pernas paralelas). Trecho sem perna de um dos lados (colado ao extremo) vira um cotovelo.
 */
export function unchamferPath(pts, grid = 10) {
  const out = [], n = pts.length;
  const diag = (i) => segmentKind(pts[i], pts[i + 1]) === 'd';
  let i = 0, skip = -1;
  while (i < n) {
    if (i >= n - 1 || !diag(i)) { if (i !== skip) out.push({...pts[i]}); i++; continue; }
    let e = i; while (e < n - 1 && diag(e)) e++;               // a execução diagonal vai de pts[i] a pts[e]
    const a = pts[i], b = pts[e], before = i > 0 ? segmentKind(pts[i - 1], a) : null, after = e < n - 1 ? segmentKind(b, pts[e + 1]) : null;
    if (before === null) out.push({...a});   // the start of the run lies on the line of the leg before it (the corner replaces it)
    if (after !== null) skip = e;               // and so does its end on the leg after it
    if (before === 'h' && after === 'v') out.push({x: b.x, y: a.y});
    else if (before === 'v' && after === 'h') out.push({x: a.x, y: b.y});
    else if (before === 'h' && after === 'h') { const mx = Math.round((a.x + b.x) / 2 / grid) * grid; out.push({x: mx, y: a.y}, {x: mx, y: b.y}); }
    else if (before === 'v' && after === 'v') { const my = Math.round((a.y + b.y) / 2 / grid) * grid; out.push({x: a.x, y: my}, {x: b.x, y: my}); }
    else { if (before !== null) out.push({...a}); out.push({x: b.x, y: a.y}); if (after !== null) out.push({...b}), skip = -1; }   // sem perna de um dos lados: um cotovelo, horizontal primeiro
    i = e;
  }
  return out.filter((p, k) => k === 0 || p.x !== out[k - 1].x || p.y !== out[k - 1].y);
}

/**
 * Fio com 45° que deixou de poder tê-lo (um extremo saiu da região, a região foi apagada, o componente foi colado fora dela) volta ao traçado
 * ortogonal em vez de deixar o documento inválido. `pathOf(wire)` dá o caminho completo ou null; `portKind` como em mayBeDiagonal.
 * Devolve o mesmo `state` (mesma referência) quando nada muda.
 */
export function normalizeDiagonals(state, pathOf, portKind) {
  let changed = false;
  const wires = state.wires.map((w) => {
    const pts = pathOf(w);
    if (!pts || !hasDiagonal(pts) || !isOrthogonalOr45(pts) || mayBeDiagonal(state, w, portKind)) return w;
    changed = true;
    return {...w, vertices: unchamferPath(pts).slice(1, -1)};
  });
  return changed ? {...state, wires} : state;
}
