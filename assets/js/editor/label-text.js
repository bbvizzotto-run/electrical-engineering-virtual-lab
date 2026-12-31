/**
 * Pure text measures of the labels the view writes beside a component (shared by the view and by the late placement of labels, with no view dependency).
 * @module editor/label-text
 */
/** Rough text box {w, h} of a label (font size px, average glyph width 0.58 em). */
export const labelSize = (text, fontPx = 11) => ({w: Math.ceil(String(text).length * fontPx * 0.58) + 4, h: Math.ceil(fontPx * 1.2)});
/**
 * Break label items (name, value, shown parameters) into lines. Vertical component (taller than wide): one item per line, stacked.
 * Horizontal component: items share a line while the line stays within the component width plus one grid step on each side; the next
 * item starts a new line. Returns {lines:string[], size:{w,h}} (the block box, line height from labelSize).
 */
export function layoutLabelLines(items, bbox, {grid = 10, fontPx = 11} = {}) {
  const list = items.filter(Boolean), lines = [];
  if (bbox.h > bbox.w) lines.push(...list);
  else {
    const maxW = bbox.w + 2 * grid;
    for (const it of list) {
      const last = lines.length - 1;
      if (last >= 0 && labelSize(`${lines[last]} ${it}`, fontPx).w <= maxW) lines[last] += ` ${it}`; else lines.push(it);
    }
  }
  const lh = labelSize('x', fontPx).h;
  return {lines, size: {w: Math.max(0, ...lines.map((l) => labelSize(l, fontPx).w)), h: lines.length * lh}, lineHeight: lh};
}
