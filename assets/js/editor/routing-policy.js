// Drawing costs in grid cells; never change simulation port kinds or connectivity.
export const ROUTING_RANK = Object.freeze({mechanical: 0, power: 1, thermal: 2, signal: 3});
export const ROUTING_COST = Object.freeze({
  mechanical: Object.freeze({bend: Infinity, uTurn: Infinity, near: 3, labelBase: Infinity, labelEach: Infinity}),
  power: Object.freeze({bend: 4, uTurn: 12, near: 2, labelBase: 12, labelEach: 36}),
  thermal: Object.freeze({bend: 3, uTurn: 8, near: 1, labelBase: 6, labelEach: 13}),
  signal: Object.freeze({bend: 2, uTurn: 5, near: 1, labelBase: 4, labelEach: 8}),
  interface: Object.freeze({bend: 2, uTurn: 5, near: 1, labelBase: 4, labelEach: 4}),
});
const CROSS = {
  mechanical: {mechanical: Infinity, power: Infinity, thermal: Infinity, signal: Infinity},
  power: {mechanical: Infinity, power: 12, thermal: Infinity, signal: 8},
  thermal: {mechanical: Infinity, power: Infinity, thermal: 6, signal: 5},
  signal: {mechanical: Infinity, power: 8, thermal: 5, signal: 3},
};
export const crossingCost = (a, b) => CROSS[a]?.[b] ?? Infinity;
export function labelCost(kind, count, stubCost = 2 * count) {
  const p = ROUTING_COST[kind];
  return count === 0 ? 0 : p.labelBase + p.labelEach * count + stubCost;
}
export const preferLabels = (wire, label) => Number.isFinite(label) && label + Math.max(3, label * .1) < wire;
export function routingClass(port) {
  if (port.routingRole === 'control') return 'signal';
  if (port.kind === 'bundle') return 'power';
  if (port.kind !== 'electrical') return 'signal';
  return port.domain === 'thermal' ? 'thermal' : port.domain === 'mechanical' ? 'mechanical' : 'power';
}

/** Spice control is graphical only: all these ports remain electrical voltage nodes. Unknown ports are power. */
export function spiceControlPort(type, id) {
  if (type.startsWith('math_') || type.startsWith('logic_')) return true;
  if (type === 'power_controller') return id !== 'gnd';
  if (type === 'voltmeter' || type === 'ammeter') return id === 'out';
  if (type === 'switch') return id === 'cp' || id === 'cn';
  if (type === 'vcontrolled' || type === 'icontrolled') return id === 'u';
  if (type === 'igbt') return id === 'g';
  if (type.includes('mosfet')) return id === 'left1';
  return false;
}
/** Only known control nodes get the cheap label profile; ordinary component terminals remain conservative. */
export function spiceNetClass(ports) {
  const pins = ports.filter(p => p.kind === 'card');
  if (!pins.length || !pins.some(p => spiceControlPort(p.c.type,p.portId))) return 'power';
  if (!pins.every(p => spiceControlPort(p.c.type,p.portId))) return 'power';
  return pins.some(p => !/^(math_|logic_|power_controller$)/.test(p.c.type)) ? 'interface' : 'signal';
}
