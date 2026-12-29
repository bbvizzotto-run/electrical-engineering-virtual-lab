// DOM nodes of a widget symbol (createElementNS, textContent: never innerHTML), for the editors that draw symbols as nodes (the symbol renderer of a
// workspace) and need to redraw one when its run state changes. Same primitives and tones as svg.js. Needs a DOM `doc`, nothing else.
import {tone} from './svg.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';
const n = (v) => String(Math.round(v * 100) / 100);
function mk(doc, tag, attrs) {
  const el = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
function primNode(doc, q) {
  switch (q.k) {
    case 'rect': return mk(doc, 'rect', {x: n(q.x), y: n(q.y), width: n(q.w), height: n(q.h), ...(q.rx ? {rx: n(q.rx)} : {}), fill: tone(q.fill), stroke: tone(q.stroke), 'stroke-width': n(q.sw)});
    case 'line': return mk(doc, 'line', {x1: n(q.x1), y1: n(q.y1), x2: n(q.x2), y2: n(q.y2), stroke: tone(q.stroke), 'stroke-width': n(q.sw), ...(q.dash ? {'stroke-dasharray': q.dash} : {}), ...(q.cap ? {'stroke-linecap': q.cap} : {})});
    case 'circle': return mk(doc, 'circle', {cx: n(q.cx), cy: n(q.cy), r: n(q.r), fill: tone(q.fill), stroke: tone(q.stroke), 'stroke-width': n(q.sw)});
    case 'polyline': return mk(doc, 'polyline', {points: q.pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' '), fill: 'none', stroke: tone(q.stroke), 'stroke-width': n(q.sw), 'stroke-linejoin': 'round', 'stroke-linecap': 'round'});
    case 'text': {
      if (q.text === '') return null;
      const t = mk(doc, 'text', {x: n(q.x), y: n(q.y), 'font-size': n(q.size), 'text-anchor': q.anchor, fill: tone(q.fill), stroke: 'none', 'font-family': q.mono ? 'ui-monospace,Consolas,monospace' : 'inherit', ...(q.weight !== 400 ? {'font-weight': q.weight} : {})});
      t.textContent = q.text;
      return t;
    }
    default: throw new RangeError(`Primitiva desconhecida: ${q.k}`);
  }
}
/** Replace the content of `g` by the primitives of `symbol`. A disabled symbol is dimmed. Returns `g`. */
export function drawWidgetInto(g, symbol, doc = g.ownerDocument) {
  g.replaceChildren(...symbol.prims.map((q) => primNode(doc, q)).filter(Boolean));
  if (symbol.enabled) g.removeAttribute('opacity'); else g.setAttribute('opacity', '0.45');
  return g;
}
