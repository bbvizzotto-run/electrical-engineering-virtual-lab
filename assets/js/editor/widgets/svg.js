// SVG text of a widget symbol (widgetSymbol): vector, with theme custom properties and fallbacks, so the same string draws on the Canvas (page theme)
// and in a standalone export. Pure string building, without DOM; every text and number is escaped / formatted here.

/** Tone -> CSS custom property of the page theme (assets/css/main.css) with a light-theme fallback for a standalone file. */
export const TONES = Object.freeze({
  ink: 'var(--ink,#16324a)', muted: 'var(--muted,#5b7183)', line: 'var(--line,#c4d3de)', surface: 'var(--paper,#ffffff)', soft: 'var(--soft,#eef4f8)',
  accent: 'var(--blue,#1d6fb8)', ok: 'var(--green,#1f9d6b)', red: 'var(--w-red,#c0392b)', none: 'none',
});
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => String(Math.round(v * 100) / 100);
export const tone = (t) => TONES[t] ?? TONES.ink;

function prim(q) {
  switch (q.k) {
    case 'rect': return `<rect x="${n(q.x)}" y="${n(q.y)}" width="${n(q.w)}" height="${n(q.h)}"${q.rx ? ` rx="${n(q.rx)}"` : ''} fill="${tone(q.fill)}" stroke="${tone(q.stroke)}" stroke-width="${n(q.sw)}"/>`;
    case 'line': return `<line x1="${n(q.x1)}" y1="${n(q.y1)}" x2="${n(q.x2)}" y2="${n(q.y2)}" stroke="${tone(q.stroke)}" stroke-width="${n(q.sw)}"${q.dash ? ` stroke-dasharray="${esc(q.dash)}"` : ''}${q.cap ? ` stroke-linecap="${esc(q.cap)}"` : ''}/>`;
    case 'circle': return `<circle cx="${n(q.cx)}" cy="${n(q.cy)}" r="${n(q.r)}" fill="${tone(q.fill)}" stroke="${tone(q.stroke)}" stroke-width="${n(q.sw)}"/>`;
    case 'polyline': return `<polyline points="${q.pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" fill="none" stroke="${tone(q.stroke)}" stroke-width="${n(q.sw)}" stroke-linejoin="round" stroke-linecap="round"/>`;
    case 'text': return q.text === '' ? '' : `<text x="${n(q.x)}" y="${n(q.y)}" font-size="${n(q.size)}" text-anchor="${q.anchor}" fill="${tone(q.fill)}" stroke="none"${q.weight !== 400 ? ` font-weight="${q.weight}"` : ''} font-family="${q.mono ? 'ui-monospace,Consolas,monospace' : 'inherit'}">${esc(q.text)}</text>`;
    default: throw new RangeError(`Primitiva desconhecida: ${q.k}`);
  }
}

/** SVG group of a symbol, at (x, y) (default 0, 0). A disabled widget is dimmed. `attrs`: extra attributes of the group (name -> value), escaped here. */
export function widgetSvg(symbol, {x = 0, y = 0, attrs = {}} = {}) {
  const extra = Object.entries(attrs).map(([k, v]) => ` ${/^[a-z][a-z0-9-]*$/i.test(k) ? k : 'data-x'}="${esc(v)}"`).join('');
  return `<g class="eevl-widget eevl-widget-${esc(symbol.type)}${symbol.enabled ? '' : ' is-disabled'}" transform="translate(${n(x)} ${n(y)})"${symbol.enabled ? '' : ' opacity="0.45"'}${extra}>`
    + `<rect x="0" y="0" width="${n(symbol.width)}" height="${n(symbol.height)}" fill="transparent" stroke="none"/>${symbol.prims.map(prim).join('')}</g>`;
}
/** A standalone SVG document of one symbol (for the vector export and the tests). */
export function widgetSvgDocument(symbol) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(symbol.width)}" height="${n(symbol.height)}" viewBox="0 0 ${n(symbol.width)} ${n(symbol.height)}">${widgetSvg(symbol)}</svg>`;
}
