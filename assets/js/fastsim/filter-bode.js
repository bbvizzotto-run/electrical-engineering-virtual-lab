// "Ver Bode" do bloco Filtros: resposta em frequência do filtro como está digitado no inspetor (campos de texto), sem DOM.
// Linear: ignora `lower`/`upper` e a pausa. Contínuo: H(jω). Discretizado: o protótipo contínuo e o filtro discreto na mesma grade (até Nyquist).
// Discreto: só o filtro discreto (prewarp em fc/f0). docs/FAST-SIM.md, "Filtros".
import { evalConstant } from './sample-rate.js';
import { filterResponse, filterBodeGrid, filterCoefficients, normalizeFilter } from '../core/filters.js';

const NUM = ['fc', 'zeta', 'f0', 'f1', 'f2', 'zetaP', 'zetaZ'];
/**
 * Campos do inspetor ({nome: texto}) -> {spec, domain, Ts, method} para core/filters.js, ou {error} com a mensagem (campo que não é constante, filtro inválido).
 * Só entram os campos que valem para o tipo escolhido (os outros podem guardar valores de outro tipo).
 */
export function filterFromFields(raw = {}) {
  const kind = String(raw.kind || 'lpf'), domain = String(raw.domain || 'continuous');
  const poles = String(raw.pole || 'complex'), order = Number(raw.order || 1), band = kind === 'bpf' || kind === 'bsf';
  const need = band ? (poles === 'real' ? ['f1', 'f2'] : poles === 'complex' ? ['f0'] : ['f0', 'zetaP', 'zetaZ']) : order === 2 ? ['fc', 'zeta'] : ['fc'];
  const spec = { kind, order: band ? 2 : order, ...(band ? { poles } : {}) };
  for (const k of need) {
    const v = evalConstant(String(raw[k] ?? '').trim());
    if (v === null) return { error: `'${k}' precisa ser um número ou uma expressão constante` };
    spec[k] = v;
  }
  if (band && poles === 'complex') { const z = evalConstant(String(raw.zetaB ?? '').trim()); if (z === null) return { error: "'zetaB' precisa ser um número ou uma expressão constante" }; spec.zeta = z; }
  let Ts = 0, method = 'tustin';
  if (domain !== 'continuous') {
    Ts = evalConstant(String(raw.Ts ?? '').trim());
    if (Ts === null || !(Ts > 0)) return { error: "'Ts' precisa ser um número positivo (ou uma expressão constante)" };
    method = domain === 'discrete' ? 'prewarp' : String(raw.dmethod || 'tustin');
  }
  try { normalizeFilter(spec); } catch (e) { return { error: String(e.message).replace(/^filtro: /, '') }; }
  return { spec, domain, Ts, method };
}

/**
 * Dados do Bode no formato de `acBodeSpec` (`nodes`, `frequencies`, `magnitudeDb`, `phaseDeg`; nós `continuous` e/ou `discrete`) ou {error}.
 * @param {Record<string, string>} raw campos do inspetor
 */
export function filterBode(raw, { points = 500 } = {}) {
  const f = filterFromFields(raw);
  if (f.error) return { error: f.error };
  try {
    const sampled = f.domain !== 'continuous', frequencies = filterBodeGrid(f.spec, { Ts: sampled ? f.Ts : 0, points });
    const nodes = [], magnitudeDb = {}, phaseDeg = {};
    const add = (name, r) => { nodes.push(name); magnitudeDb[name] = r.magDb; phaseDeg[name] = r.phaseDeg; };
    if (f.domain !== 'discrete') add('continuous', filterResponse(f.spec, frequencies));
    if (sampled) add('discrete', filterResponse(f.spec, frequencies, { Ts: f.Ts, method: f.method }));
    return { nodes, frequencies, magnitudeDb, phaseDeg, domain: f.domain, method: f.method, Ts: f.Ts };
  } catch (e) { return { error: String(e.message).replace(/^filtro: /, '') }; }
}

// ida e volta exata em Float64 (até 17 dígitos): em filtros estreitos 1 + a1 + a2 sofre cancelamento e arredondar os coeficientes deslocaria os polos
const g = (v) => String(Number(v));
/** Coeficientes em z (forma transposta II, a[0] = 1) do filtro amostrado, em texto para copiar; null se o domínio é contínuo ou o campo é inválido. */
export function filterCoefficientText(raw) {
  const f = filterFromFields(raw);
  if (f.error || f.domain === 'continuous') return null;
  try { const { b, a } = filterCoefficients(f.spec, f.Ts, f.method); return `b = [${b.map(g).join(' ')}]\na = [${a.map(g).join(' ')}]`; } catch { return null; }
}
