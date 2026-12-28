// Níveis de tensão de uma Região SEP para colorir o desenho (como o Anarede): modelo puro, sem DOM. Cada tensão de base distinta (tolerância relativa de 0,5 %) é um nível;
// o nível mais alto recebe o índice 0. A cor em si vem do tema (assets/css/editor-shell.css, `--kv-N`); aqui só se decide qual índice cada rede recebe.
import {formatVoltage} from './region-bases-model.js?v=1.1.183';

export const LEVEL_TOLERANCE = 0.005;
/** Quantas cores o tema define; com mais níveis que isso as cores se repetem (a legenda em kV continua dizendo qual é qual). */
export const LEVEL_COLORS = 8;

/** Níveis distintos, do maior para o menor: `[{Vb, index}]`. Tensões inválidas (não positivas ou não finitas) são ignoradas. */
export function voltageLevels(volts) {
  const sorted = [...volts].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => b - a), out = [];
  for (const v of sorted) if (!out.length || Math.abs(out.at(-1).Vb - v) > LEVEL_TOLERANCE * v) out.push({Vb: v, index: out.length});
  return out;
}
/** Índice do nível de `Vb` em `levels`, ou null se não há tensão (barra sem base definida). */
export function levelIndex(levels, Vb) {
  if (!(Number.isFinite(Vb) && Vb > 0)) return null;
  const hit = levels.find((l) => Math.abs(l.Vb - Vb) <= LEVEL_TOLERANCE * Math.max(l.Vb, Vb));
  return hit ? hit.index : null;
}
/** Valor do atributo `data-kv` de um nível: o índice do tema, ou `none` (cinza) sem tensão de base. */
export const levelAttr = (index) => (index === null || index === undefined ? 'none' : String(index % LEVEL_COLORS));

/**
 * Colore as redes de uma região. `nets`: `[{id, ports: [{componentId, portId}]}]` (as do documento); `members`: ids dos membros; `voltageOf(componentId, portId)`: tensão de base da porta desenhada ou null.
 * Devolve `{levels, nets: Map idDaRede -> índice|null, legend: [{Vb, index, text}], hasNone}`; só entram redes com algum pino de um membro.
 */
export function regionVoltageColors(region, nets, voltageOf) {
  const members = new Set(region.members), own = new Map();
  for (const n of nets) {
    const mine = n.ports.filter((p) => members.has(p.componentId));
    if (!mine.length) continue;
    const v = mine.map((p) => voltageOf(p.componentId, p.portId)).find((x) => Number.isFinite(x) && x > 0);
    own.set(n.id, v ?? null);
  }
  const levels = voltageLevels(own.values()), unit = region.units?.voltage === 'V' ? 'V' : 'kV';
  const colored = new Map([...own].map(([id, v]) => [id, v === null ? null : levelIndex(levels, v)]));
  return {levels, nets: colored, legend: levels.map((l) => ({...l, text: formatVoltage(l.Vb, unit)})), hasNone: [...colored.values()].includes(null)};
}
