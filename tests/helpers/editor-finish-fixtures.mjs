// Small FastSim drawings (editor documents) for the finishing tests: resistors in a row, optional labels, junctions and wires given by hand.
import {componentPorts, transformPoint} from '../../assets/js/editor/document.js';
import {createFastSimRegistry} from '../../assets/js/fastsim/submodel.js';
import {boxOf} from '../../assets/js/editor/auto-layout.js';
import {bodySize} from '../../assets/js/fastsim/netlist-diagram.js';

export const reg = createFastSimRegistry();
export const bodyOf = (c) => { const b = boxOf(c, bodySize(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
export const comp = (id, type, x, y, params = {}) => ({id, type, domainId: 'fastsim', position: {x, y}, rotation: 0, mirror: false,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
export const label = (id, name, x, y) => comp(id, 'label', x, y, {name});
export const pinAt = (components, ref) => { const [id, port] = ref.split('.'), c = components.find((x) => x.id === id); return transformPoint(componentPorts(reg, c).find((p) => p.id === port).offset, c.rotation, c.mirror, c.position); };
const end = (ref) => (ref.startsWith('J') ? {junctionId: ref} : {componentId: ref.split('.')[0], portId: ref.split('.')[1]});
export const wire = (id, a, b, vertices = []) => ({id, from: end(a), to: end(b), vertices});
export const doc = (components, wires, junctions = []) => ({format: 'eevl-editor-document', version: 5, domain: 'fastsim', components, junctions, wires, meta: {},
  counters: {component: {}, wire: wires.length, junction: junctions.length}});
/** `J1` at the given point; wires that start or end at a junction name it `J1`. */
export const junction = (id, x, y) => ({id, position: {x, y}});
