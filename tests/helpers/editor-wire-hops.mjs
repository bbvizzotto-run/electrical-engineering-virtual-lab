// Independent geometric oracle for hopPathData; shared by the Spice and FastSim regressions.
import { wirePoints, computeNets } from '../../assets/js/editor/document.js';
import { hopPathData } from '../../assets/js/editor/wire-geometry.js';

const hops = (d) => (d.match(/A5,5/g) ?? []).length;
const segs = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);

/** Contacts of different-net wires without a hop, as the editor draws them (same call as editor-view). */
export function bareContacts(state, reg) {
  const netOf = new Map();
  for (const n of computeNets(state, reg)) for (const w of n.wires) netOf.set(w, n.id);
  const ws = state.wires.map((w) => ({ id: w.id, net: netOf.get(w.id), pts: wirePoints(state, reg, w) })).filter((w) => w.pts);
  const bare = [];
  for (const A of ws) {
    const others = ws.filter((o) => o !== A), diff = others.filter((o) => o.net !== A.net);
    const d = hopPathData(A.pts, others.map((o) => o.pts), 5, diff.map((o) => o.pts));
    // expected: the hops that A alone needs, counted one contact at a time
    let want = 0;
    for (const B of diff) for (const [a, b] of segs(A.pts)) for (const [c, e] of segs(B.pts)) {
      if (a.y === b.y && c.x === e.x && c.x > Math.min(a.x, b.x) + 5 && c.x < Math.max(a.x, b.x) - 5 && a.y >= Math.min(c.y, e.y) && a.y <= Math.max(c.y, e.y)) want++;
      if (a.x === b.x && c.y === e.y) for (const q of [c, e]) if (q.x === a.x && q.y > Math.min(a.y, b.y) + 5 && q.y < Math.max(a.y, b.y) - 5) want++;
    }
    if (hops(d) < want) bare.push(`${A.id}`);
  }
  return bare;
}

