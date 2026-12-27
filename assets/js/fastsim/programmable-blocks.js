// The programmable blocks of a model (docs/evlm/PLANO.md, "Contrato dos blocos programáveis"): the components of the given types in the model
// and in the definitions its instances reach, in the drawing and in the netlist form alike.
import {subKeyOf} from './submodel.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/**
 * Every component of the given `types` that can run (the drawing and the netlist form alike): the ones of the model and of the definitions its instances reach. A disabled
 * component is out, and so is what only a disabled instance uses. A type is looked for as the engine does: in the submodels of the level, then in the outer ones.
 */
export function* programmableBlocks(model, types) {
  if (!isObj(model)) return;
  const seen = new Map(), found = new Set(), todo = [[model, []]];   // seen: definition -> the scopes it was read in
  while (todo.length) {
    const [m, outer] = todo.pop(), own = isObj(m.submodels) && Object.keys(m.submodels).length ? m.submodels : null;
    const libs = own ? [own, ...outer.filter((l) => l !== own)] : outer, before = seen.get(m) ?? [];
    if (before.some((x) => x.length === libs.length && x.every((l, i) => l === libs[i]))) continue;
    seen.set(m, [...before, libs]);
    for (const c of [...(m.diagram?.components ?? []), ...(m.netlist?.components ?? [])]) {
      if (!c || c.disabled === true) continue;
      if (types.includes(c.type)) { if (isObj(c.params) && !found.has(c)) { found.add(c); yield c; } continue; }
      const key = subKeyOf(c.type) ?? c.type, def = libs.find((l) => Object.hasOwn(l, key))?.[key];
      if (isObj(def)) todo.push([def, libs]);
    }
  }
}
