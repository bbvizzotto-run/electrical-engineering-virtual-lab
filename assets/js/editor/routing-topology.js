// Recognize bridge arms from terminal connectivity, not from component names, order or geometry.
// Port polarity is supplied by the component family: active switches conduct from top to bottom,
// whereas rectifier diodes/thyristors conduct from bottom to top. These roles concern drawing only.
const TERMINALS = Object.freeze({
  mosfet: ['d','s','switch'], igbt: ['c','e','switch'],
  diode: ['k','a','rectifier'], thyristor: ['k','a','rectifier']
});

/** Finds disjoint groups of two or more half-bridge arms sharing the same ordered rails.
 * A leg must contain exactly one compatible upper and one lower device for its midpoint.
 * No guesses about ambiguous or parallel semiconductor connections are made.
 * Output: {top, bottom, family, legs:[{mid,upper,lower,upperPorts,lowerPorts}]}.
 */
export function findPowerBridges(components, roles = TERMINALS) {
  const devices = components.flatMap(c => {
    const terminals = Object.hasOwn(roles,c.type) ? roles[c.type] : null;
    if (!terminals || c.disabled || c.bypass) return [];
    const [topPort,bottomPort,family] = terminals;
    const p=c.ports?.[topPort], n=c.ports?.[bottomPort];
    if(p===undefined||n===undefined||String(p)===String(n))return [];
    return [{id:c.id,top:String(p),bottom:String(n),ports:[topPort,bottomPort],family}];
  });
  const groups = new Map();
  for (const upper of devices) for (const lower of devices) {
    if (upper===lower || upper.family!==lower.family || upper.bottom!==lower.top || upper.top===lower.bottom) continue;
    const key=JSON.stringify([upper.family,upper.top,lower.bottom]);
    if(!groups.has(key))groups.set(key,{top:upper.top,bottom:lower.bottom,family:upper.family,legs:[]});
    groups.get(key).legs.push({mid:upper.bottom,upper:upper.id,lower:lower.id,upperPorts:upper.ports,lowerPorts:lower.ports});
  }
  const candidates=[...groups.values()].filter(g=>g.legs.length>=2 && new Set(g.legs.map(l=>l.mid)).size===g.legs.length &&
    new Set(g.legs.flatMap(l=>[l.upper,l.lower])).size===2*g.legs.length);
  // A series stack can share a rail but not a device. Reject overlapping interpretations.
  const counts=new Map();
  for(const g of candidates)for(const l of g.legs)for(const id of [l.upper,l.lower])counts.set(id,(counts.get(id)??0)+1);
  const out=candidates.filter(g=>g.legs.every(l=>counts.get(l.upper)===1&&counts.get(l.lower)===1));
  for(const g of out) {
    // If a transformer or other multi-port component names the phases, its port order is a useful,
    // deterministic phase order. Otherwise retain the original order of the upper devices.
    const mids=new Set(g.legs.map(l=>l.mid));
    const phaseOrder=components.map(c=>[...new Set(Object.values(c.ports??{}).map(String).filter(n=>mids.has(n)))])
      .sort((a,b)=>b.length-a.length)[0]??[];
    if(phaseOrder.length===g.legs.length)g.legs.sort((a,b)=>phaseOrder.indexOf(a.mid)-phaseOrder.indexOf(b.mid));
  }
  return out;
}
