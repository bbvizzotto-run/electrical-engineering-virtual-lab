/**
 * Late placement of labels (docs/VISUAL-EDITOR.md, "Colocação tardia de rótulos"): once the circuit is drawn, the text that the view writes beside each
 * component (name, value) is placed with the SAME rule as the view (`layoutLabelLines` + `chooseLabelPlacement`, in document order), and the generated
 * one-wire net labels whose body sits on that text are moved or turned. Pure functions on a state; the domain gives the text of a component (`textItems`).
 * @module editor/late-labels
 */
import {layoutLabelLines, chooseLabelPlacement} from './view/interaction.js?v=1.1.183';
import {endpointPosition} from './document.js?v=1.1.183';

const overlap = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/** The polyline of a wire in world coordinates, or null when an end cannot be resolved. */
function wirePath(state, registry, w) {
  const a = endpointPosition(state, registry, w.from), b = endpointPosition(state, registry, w.to);
  return a && b ? [a, ...(w.vertices ?? []), b] : null;
}

/**
 * The text zones of every component: the boxes where the view may write its name and value (the two sides it tries for the shape of the body, `gap` apart,
 * sized by the same `layoutLabelLines`). The view picks one of them depending on what else is around (and on the true width of the symbol, which only a
 * browser knows), so a generated label is kept out of both: the text then has a free place whichever side it takes.
 * `textItems(component)` -> string[] (empty: the component writes nothing, as a net label that draws its own name).
 * @returns {{id:string, zones:{side:string, box:object}[]}[]}
 */
export function textZones(state, registry, {bodyOf, textItems, grid = 10, gap = 4}) {
  const out = [];
  for (const c of state.components) {
    const items = textItems(c);
    if (!items.length) continue;
    const bbox = bodyOf(c), {lines, size} = layoutLabelLines(items, bbox, {grid});
    if (!lines.length) continue;
    const cx = bbox.x + bbox.w / 2, cy = bbox.y + bbox.h / 2;
    const sides = bbox.h > bbox.w
      ? [['right', {x: bbox.x + bbox.w + gap, y: cy - size.h / 2}], ['left', {x: bbox.x - gap - size.w, y: cy - size.h / 2}]]
      : [['bottom', {x: cx - size.w / 2, y: bbox.y + bbox.h + gap}], ['top', {x: cx - size.w / 2, y: bbox.y - gap - size.h}]];
    out.push({id: c.id, zones: sides.map(([side, at]) => ({side, box: {...at, w: size.w, h: size.h}}))});
  }
  return out;
}

/** What the generated labels sit on: [{label, text}] pairs of a helper body and a text zone of ANOTHER component that it overlaps. */
export function labelsOnText(state, zones, helpers, bodyOf) {
  const hits = [];
  for (const c of state.components) {
    if (!helpers.has(c.id)) continue;
    const b = bodyOf(c);
    for (const z of zones) if (z.id !== c.id && z.zones.some((q) => overlap(b, q.box))) hits.push({label: c.id, text: z.id});
  }
  return hits;
}
