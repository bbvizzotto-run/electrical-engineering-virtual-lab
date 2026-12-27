// "Subcircuito SPICE" block of the analog package (EEVL Spice): a black box for a `.subckt` of a library file of the project folder.
// ONE palette item for any subcircuit: its pins come from the `.subckt` header and the user chooses the side of the box (left, right,
// bottom) of each one. No DOM, no eval/Function (docs/VISUAL-EDITOR.md, "Subcircuito SPICE").
//
// Netlist: `X<name> <pin nodes> <subckt> [K=V ...]` + `.include "<file>"` (the definition stays in the library file; it is NOT copied), or, for
// a component of an `.evlib` library (docs/EVLIB.md), + the `.subckt` the block carries in `definition` (written once per definition).
// Round trip: `* @block <X> spice_subckt subckt=<name> pins=<a:l,b:r,...> [libraryFile=<uri>] [sparams=<uri>] [origin=<uri>]` + the X card
// (+ the definition, read back from the netlist itself); text ->
// diagram keeps the instance as this block (not flattened into its cards) only when `@block` describes it and the card agrees with it
// (same node count, same subcircuit name); otherwise it is an ordinary instance, expanded.
import {chipSymbol, CHIP_WIDTH} from '../block-symbols.js?v=1.1.183';
import {DRAWING_KINDS, readDrawingPoints} from '../drawing.js?v=1.1.183';

export const SUBCKT_BLOCK_TYPE = 'spice_subckt';
export const isSubcktBlockType = (id) => id === SUBCKT_BLOCK_TYPE;
export const SUBCKT_SIDES = Object.freeze(['l', 'r', 'b']);
export const SUBCKT_MAX_PINS = 32;
const DOMAIN = 'analog';
const PIN_RE = /^[A-Za-z0-9_.$+\-#]{1,24}$/;
const SUBCKT_RE = /^[A-Za-z][A-Za-z0-9_.$]{0,63}$/;
const FILE_RE = /^[^"\\/;$\x00-\x1f]+$/;                // as folderCard (analog.js): the file goes into a netlist line
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_]*=[^\s=;"]+$/;

/** "a:l,b:r" (comma or space separated) -> [{name, side}] or {error}. A pin without side goes to the left. */
export function parsePins(text) {
  if (typeof text !== 'string') return {error: 'pins must be text'};
  const items = text.trim().split(/[\s,]+/).filter(Boolean);
  if (!items.length) return {error: 'at least one pin'};
  if (items.length > SUBCKT_MAX_PINS) return {error: `at most ${SUBCKT_MAX_PINS} pins`};
  const pins = [], seen = new Set();
  for (const it of items) {
    const i = it.lastIndexOf(':'), name = i < 0 ? it : it.slice(0, i), side = i < 0 ? 'l' : it.slice(i + 1);
    if (!PIN_RE.test(name)) return {error: `invalid pin name "${name}"`};
    if (!SUBCKT_SIDES.includes(side)) return {error: `pin ${name}: side must be l, r or b`};
    if (seen.has(name.toLowerCase())) return {error: `repeated pin "${name}"`};
    seen.add(name.toLowerCase());
    pins.push({name, side});
  }
  if (pins.filter((p) => p.side === 'b').length > 1) return {error: 'only one pin may be at the bottom'};
  return {pins};
}
/** Largest `.subckt` text a block carries. */
export const DEFINITION_MAX = 64 * 1024;
/** One `.subckt <name> ... .ends` and nothing after it (nested definitions inside it are fine). */
export function isDefinition(text, name = null) {
  if (typeof text !== 'string' || text.length > DEFINITION_MAX) return false;
  const lines = text.split('\n');
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const w = lines[i].trim().split(/\s+/), h = w[0].toLowerCase();
    if (i === 0 && (h !== '.subckt' || !SUBCKT_RE.test(w[1] ?? '') || (name !== null && w[1].toLowerCase() !== String(name).toLowerCase()))) return false;
    if (h === '.subckt') depth++; else if (h === '.ends') depth--;
    if (depth === 0) return i === lines.length - 1;
  }
  return false;
}
export const pinsText = (pins) => pins.map((p) => `${p.name}:${p.side}`).join(',');
/** Default sides of the pins of a `.subckt` header: inputs / supplies on the left, outputs on the right, ground at the bottom (one pin). */
export function defaultPins(names) {
  const right = /^(out|output|o|vout|y|q|qn|qb|ready|pg|gate|sw)\w*$/i, bottom = /^(gnd|ground|vss|vee|0)$/i;
  let used = false;
  return names.map((name) => {
    if (!used && bottom.test(name)) { used = true; return {name, side: 'b'}; }
    return {name, side: right.test(name) ? 'r' : 'l'};
  });
}
/** The ports of a `.subckt` header as pin names the block accepts: other characters become `_`, and none repeats. */
export function pinNames(ports) {
  const seen = new Set();
  return ports.map((p, i) => { let n = String(p).replace(/[^A-Za-z0-9_.$+\-#]/g, '_').slice(0, 24) || 'p' + (i + 1); while (seen.has(n.toLowerCase())) n += '_'; seen.add(n.toLowerCase()); return n; });
}
const FALLBACK = parsePins('a:l,b:r').pins;
const pinsOf = (params = {}) => { const r = parsePins(params.pins ?? 'a:l,b:r'); return r.pins ?? FALLBACK; };
/** Instance parameters "K=V K2=V2" -> text with one space, or null when invalid. */
export const normalizeSparams = (text) => {
  const t = String(text ?? '').trim();
  if (!t) return '';
  const items = t.split(/\s+/);
  return items.every((x) => PARAM_RE.test(x)) ? items.join(' ') : null;
};

/* ---------------- symbol (docs/COMPONENTES-PERSONALIZADOS.md, D11) ---------------- */
// A component of an `.evlib` library may carry the symbol of its `external` section (circuits/subckt-symbol.js writes it): size, title, lines, arrows,
// circles, strokes and plain texts, as JSON in the hidden `symbol` parameter. Limits as in evlm/symbol-drawings.js (sizes 20..1000 px, 200 drawings).
/** Drawing kinds of the Canvas (editor/drawing.js) the block draws: all but `box` (in `external`, `box` is the frame, never a drawing inside it) and `image` (a file). */
export const SYMBOL_KINDS = new Set(DRAWING_KINDS.filter((k) => k !== 'box' && k !== 'image'));
const SYMBOL_TONES = ['ink', 'muted', 'accent'];
/** Largest JSON text the block carries (the limit of `origin`); the reader leaves out, and names, the drawings that would pass it. */
export const SYMBOL_PARAM_MAX = 24000;
/** Longest title. */
export const SYMBOL_LABEL_MAX = 80;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPoints = (t) => readDrawingPoints(t) !== null;   // as the Canvas keeps and checks them: JSON text of [{x, y}]
/** The symbol of the `symbol` parameter, checked field by field (a hand-edited file draws nothing else), or null. */
export function readSymbolParam(text) {
  if (typeof text !== 'string' || !text || text.length > SYMBOL_PARAM_MAX || /[\r\n]/.test(text)) return null;
  let s;
  try { s = JSON.parse(text); } catch { return null; }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const size = (v) => v === undefined || (isNum(v) && v >= 20 && v <= 1000);
  if (!size(s.width) || !size(s.height) || (s.label !== undefined && (typeof s.label !== 'string' || s.label.length > SYMBOL_LABEL_MAX))) return null;
  if (s.drawings !== undefined && (!Array.isArray(s.drawings) || s.drawings.length > 200)) return null;
  for (const d of s.drawings ?? []) {
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !d.position || !isNum(d.position.x) || !isNum(d.position.y)) return null;
    if (!['note', 'drawing'].includes(d.type) || !d.params || typeof d.params !== 'object') return null;
    if (d.type === 'drawing' && (!SYMBOL_KINDS.has(d.params.kind) || (d.params.points !== undefined && (typeof d.params.points !== 'string' || !isPoints(d.params.points))))) return null;
    if (d.type === 'note' && (typeof d.params.text !== 'string' || d.params.text.includes('$'))) return null;
    if (d.tone !== undefined && !SYMBOL_TONES.includes(d.tone)) return null;
    if (d.when !== undefined || d.view !== undefined || (d.rotation !== undefined && !isNum(d.rotation))) return null;
  }
  return s;
}

/* ---------------- parameters ---------------- */
export function subcktBlockParamSchema() {
  return {
    subckt: {type: 'string', default: 'SUBCKT', validate: (s) => typeof s === 'string' && SUBCKT_RE.test(s)},
    pins: {type: 'string', default: 'a:l,b:r', validate: (s) => parsePins(s).error === undefined},
    libraryFile: {type: 'string', default: '', optional: true, omitDefault: true, validate: (s) => s === '' || (typeof s === 'string' && FILE_RE.test(s))},
    sparams: {type: 'string', default: '', optional: true, omitDefault: true, validate: (s) => normalizeSparams(s) !== null},
    // carried by the block, not typed: the `.subckt` text (it goes into the netlist, not into `* @block`) and where the component came from
    definition: {type: 'string', default: '', optional: true, since: true, omitDefault: true, hiddenInspector: true, notInBlock: true, validate: (s) => s === '' || isDefinition(s)},
    origin: {type: 'string', default: '', optional: true, since: true, omitDefault: true, hiddenInspector: true, validate: (s) => typeof s === 'string' && s.length <= 24000 && !/[\r\n]/.test(s)},
    symbol: {type: 'string', default: '', optional: true, since: true, omitDefault: true, hiddenInspector: true, validate: (s) => s === '' || readSymbolParam(s) !== null}
  };
}
export function checkSubcktBlockParams(params = {}) {
  const fail = (param, key, args, message) => ({param, key, args: args ?? {}, message});
  if (!SUBCKT_RE.test(String(params.subckt ?? ''))) return fail('subckt', 'block.err.compile', {message: 'invalid subcircuit name'}, 'Invalid subcircuit name.');
  const r = parsePins(params.pins ?? 'a:l,b:r');
  if (r.error) return fail('pins', 'block.err.compile', {message: r.error}, r.error);
  if (params.libraryFile && !FILE_RE.test(params.libraryFile)) return fail('libraryFile', 'block.err.compile', {message: 'invalid file name'}, 'Invalid file name.');
  if (params.definition && !isDefinition(params.definition, params.subckt)) return fail('subckt', 'block.err.compile', {message: 'the block carries the definition of another subcircuit'}, 'The block carries the definition of another subcircuit.');
  if (normalizeSparams(params.sparams) === null) return fail('sparams', 'block.err.compile', {message: 'parameters must be K=V'}, 'Parameters must be K=V.');
  return null;
}

/* ---------------- ports and symbol ---------------- */
const idOf = (i) => 'p' + (i + 1);
/**
 * The box of a component that carries its symbol (`symbol`): the size it writes (body at least as tall as the pins ask, on the grid), its title (none, when it
 * draws something and writes no title) and the pins on its edges as in the chip (left at x = 0 and right at the far edge, 20 px apart from y = 0; the bottom
 * one in the middle). `drawings` go inside, from the body's corner (`origin`); a pin has its name written only when nothing is drawn.
 */
function drawnSymbol(params, sym) {
  const pins = pinsOf(params), left = pins.filter((p) => p.side === 'l'), right = pins.filter((p) => p.side === 'r'), bottom = pins.find((p) => p.side === 'b');
  const n = Math.max(left.length, right.length, 1), X0 = 10, top = -30, size = 10, drawings = sym.drawings ?? [];
  const W = Math.max(40, 20 * Math.ceil((sym.width ?? CHIP_WIDTH - 20) / 20)), need = 20 * (n - 1) + 50, H = Math.max(need, 10 * Math.ceil((sym.height ?? need) / 10));
  const X1 = X0 + W, bot = top + H, el = [{tag: 'path', attrs: {d: `M${X0} ${top}H${X1}V${bot}H${X0}Z`, fill: 'none'}}], leads = [], g = {left: [], right: [], bottom: null};
  const title = sym.label ?? (drawings.length ? '' : String(params.subckt ?? 'SUBCKT'));
  if (title) el.push({tag: 'text', text: title.length > 16 ? title.slice(0, 15) + '…' : title, x: (X0 + X1) / 2, y: top + 10, size, bold: true});
  const named = !drawings.length;
  left.forEach((p, i) => { const y = 20 * i; g.left.push({x: 0, y, side: 'l'}); leads.push(`M0 ${y}H${X0}`); if (named) el.push({tag: 'text', text: p.name, x: X0 + 3 + p.name.length * 3, y, size}); });
  right.forEach((p, i) => { const y = 20 * i; g.right.push({x: X1 + 10, y, side: 'r'}); leads.push(`M${X1} ${y}H${X1 + 10}`); if (named) el.push({tag: 'text', text: p.name, x: X1 - 3 - p.name.length * 3, y, size}); });
  if (bottom) { const x = (X1 + 10) / 2; g.bottom = {x, y: bot + 10, side: 'b'}; leads.push(`M${x} ${bot}V${bot + 10}`); if (named) el.push({tag: 'text', text: bottom.name, x, y: bot - 7, size}); }
  if (leads.length) el.push({tag: 'path', attrs: {d: leads.join(''), fill: 'none'}});
  return {elements: el, bbox: {x: 0, y: top, w: X1 + 10, h: (bottom ? bot + 10 : bot) - top}, pins: g, drawings, origin: {x: X0, y: top}};
}
/** Drawing ({elements, bbox, pins}; block-symbols.js chipSymbol): the title is the subcircuit name; a component that carries its symbol, drawnSymbol. */
export function subcktBlockSymbol(params = {}) {
  const sym = params.symbol ? readSymbolParam(params.symbol) : null;
  if (sym) return drawnSymbol(params, sym);
  const pins = pinsOf(params), title = String(params.subckt ?? 'SUBCKT');
  const bottom = pins.find((p) => p.side === 'b');
  return chipSymbol({title: title.length > 12 ? title.slice(0, 11) + '…' : title, left: pins.filter((p) => p.side === 'l').map((p) => p.name),
    right: pins.filter((p) => p.side === 'r').map((p) => p.name), bottom: bottom?.name ?? null});
}
export const subcktBlockLocalBox = (params = {}) => ({...subcktBlockSymbol(params).bbox});
/** Ports in netlist (pin) order: ids p1..pn, label = the pin name. */
export function subcktBlockPortsOf(params = {}) {
  const pins = pinsOf(params), g = subcktBlockSymbol(params).pins;
  let l = 0, r = 0;
  return pins.map((p, i) => {
    const q = p.side === 'b' ? g.bottom : p.side === 'r' ? g.right[r++] : g.left[l++];
    return {id: idOf(i), kind: 'electrical', domain: DOMAIN, label: p.name, side: q.side, offset: {x: q.x, y: q.y}};
  });
}

/* ---------------- realization ---------------- */
/** SPICE lines: [X card, the `.subckt` the block carries, or `.include "<file>"` when it names a library file]. */
export function subcktBlockLines(name, nodes, params = {}) {
  const err = checkSubcktBlockParams(params);
  if (err) throw new RangeError(err.message);
  const pins = pinsOf(params);
  if (!Array.isArray(nodes) || nodes.length !== pins.length) throw new TypeError('Invalid node list');
  const sp = normalizeSparams(params.sparams);
  const lines = [`${name} ${nodes.join(' ')} ${params.subckt}${sp ? ' ' + sp : ''}`];
  if (params.definition) lines.push(params.definition);
  else if (params.libraryFile) lines.push(`.include "${params.libraryFile}"`);
  return lines;
}
/** Short text under the symbol: the instance parameters. */
export const subcktBlockValueText = (c) => { const s = String(c.params?.sparams ?? '').trim(); return s.length > 28 ? s.slice(0, 27) + '…' : s; };
export function subcktBlockDescriptorSpec() {
  const box = subcktBlockLocalBox({});
  return {
    id: SUBCKT_BLOCK_TYPE, nameKey: 'editor.analog.' + SUBCKT_BLOCK_TYPE, name: 'SPICE subcircuit', category: 'power',
    netlist: {kind: 'card', prefix: 'X', letter: 'X', block: true, subckt: true},
    ports: subcktBlockPortsOf({}), portsFor: (params) => subcktBlockPortsOf(params), center: {x: CHIP_WIDTH / 2, y: 0},
    symbol: {renderer: 'block', shape: 'controller', bbox: box, width: CHIP_WIDTH},
    parameterSchema: subcktBlockParamSchema(), check: (params) => checkSubcktBlockParams(params),
    solver: {analyses: Object.freeze(['dc', 'ac', 'tran'])}
  };
}

/* ---------------- text -> diagram ---------------- */
/**
 * An `X` card (tokens) described by `@block` (params) -> {params, nodes} or {reason}: the nodes come before the subcircuit name, the
 * instance parameters (K=V) after it; the count of nodes and the name must agree with the description. `defOf(name)`: the cards of a `.subckt`
 * written in the netlist itself, which the block then carries (a block of a library file keeps its `.include`).
 */
export function matchSubcktBlockInstance(params, tokens, defOf = () => null) {
  const pins = parsePins(params.pins ?? '');
  if (pins.error) return {reason: pins.error};
  const eq = tokens.findIndex((t, i) => i > 0 && t.includes('=')), end = eq < 0 ? tokens.length : eq;
  if (end < 3) return {reason: 'the card has no subcircuit name'};
  const sub = tokens[end - 1], nodes = tokens.slice(1, end - 1);
  if (sub.toLowerCase() !== String(params.subckt ?? '').toLowerCase()) return {reason: `the instance names "${sub}", not "${params.subckt}"`};
  if (nodes.length !== pins.pins.length) return {reason: `the instance has ${nodes.length} nodes; the block has ${pins.pins.length} pins`};
  const sp = normalizeSparams(tokens.slice(end).join(' '));
  if (sp === null) return {reason: 'the instance parameters are not K=V'};
  const own = params.libraryFile ? null : defOf(sub)?.join('\n') ?? null;
  return {params: {...params, sparams: sp, ...(own !== null && isDefinition(own, sub) ? {definition: own} : {})}, nodes};   // the card is the truth for the instance parameters
}
