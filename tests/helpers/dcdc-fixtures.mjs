// Fixtures of non-isolated DC-DC converters with arbitrary names, as netlists of the FastSim text model (tests of the ladder: docs/FAST-SIM-TEXT.md).
export const comp=(id,type,ports,params={})=>({id,type,params,ports});
const ctl=(gate,extra=[])=>[comp('PW9','pwm',{m:'duty',g:gate},{carrier:'triangle',f:50000}),comp('K9','cmd_knob',{y:'duty'},{caption:'D',min:0.1,max:0.9,step:0.01,initial:0.5}),...extra];
export const FIX={
 buck:(o={})=>[comp('Vs','vdc',{p:'in',n:'0'},{V:48}),comp('Sx','mosfet',{d:'in',s:'sw',g:'gx'}),comp('Dx','diode',{a:'0',k:'sw'}),comp('Lx','inductor',{p:'sw',n:'out'},{L:1e-4}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rx','resistor',{p:'out',n:'0'},{R:5}),...ctl('gx')],
 buckSync:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:48}),comp('Sh','mosfet',{d:'in',s:'sw',g:'gh'}),comp('Sl','mosfet',{d:'sw',s:'0',g:'gl'}),comp('Lx','inductor',{p:'sw',n:'out'},{L:1e-4}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rx','resistor',{p:'out',n:'0'},{R:5}),comp('PW9','pwm',{m:'duty',g:'gh',gn:'gl'},{carrier:'triangle',f:50000}),comp('K9','cmd_knob',{y:'duty'},{caption:'D',min:0.1,max:0.9,step:0.01,initial:0.5})],
 boost:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:12}),comp('Lx','inductor',{p:'in',n:'sw'},{L:1e-4}),comp('Sx','mosfet',{d:'sw',s:'0',g:'gx'}),comp('Dx','diode',{a:'sw',k:'out'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rx','resistor',{p:'out',n:'0'},{R:20}),...ctl('gx')],
 boostSync:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:12}),comp('Lx','inductor',{p:'in',n:'sw'},{L:1e-4}),comp('Sl','mosfet',{d:'sw',s:'0',g:'gl'}),comp('Sh','mosfet',{d:'out',s:'sw',g:'gh'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rx','resistor',{p:'out',n:'0'},{R:20}),comp('PW9','pwm',{m:'duty',g:'gl',gn:'gh'},{carrier:'triangle',f:50000}),comp('K9','cmd_knob',{y:'duty'},{caption:'D',min:0.1,max:0.9,step:0.01,initial:0.5})],
 // non-inverting buck-boost variants: four switches; two switches + two diodes; a reversed diode (not a boost half); two stages with DIFFERENT inductors
 buckBoostNI4:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:24}),comp('Sa','mosfet',{d:'in',s:'sa',g:'ga'}),comp('Sb','mosfet',{d:'sa',s:'0',g:'gb'}),comp('Lx','inductor',{p:'sa',n:'sb'},{L:1e-4}),comp('Sc','mosfet',{d:'sb',s:'0',g:'gc'}),comp('Sd','mosfet',{d:'out',s:'sb',g:'gd'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rl','resistor',{p:'out',n:'0'},{R:10}),comp('PW8','pwm',{m:'duty',g:'gb'},{carrier:'triangle',f:50000}),comp('PW7','pwm',{m:'duty',g:'gc'},{carrier:'triangle',f:50000}),comp('PW6','pwm',{m:'duty',g:'gd'},{carrier:'triangle',f:50000}),...ctl('ga')],
 buckBoostNI2D:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:24}),comp('Sa','mosfet',{d:'in',s:'sa',g:'ga'}),comp('Db','diode',{a:'0',k:'sa'}),comp('Lx','inductor',{p:'sa',n:'sb'},{L:1e-4}),comp('Sc','mosfet',{d:'sb',s:'0',g:'gc'}),comp('Dd','diode',{a:'sb',k:'out'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rl','resistor',{p:'out',n:'0'},{R:10}),comp('PW7','pwm',{m:'duty',g:'gc'},{carrier:'triangle',f:50000}),...ctl('ga')],
 buckBoostNIReversed:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:24}),comp('Sa','mosfet',{d:'in',s:'sa',g:'ga'}),comp('Db','diode',{a:'0',k:'sa'}),comp('Lx','inductor',{p:'sa',n:'sb'},{L:1e-4}),comp('Sc','mosfet',{d:'sb',s:'0',g:'gc'}),comp('Dd','diode',{a:'out',k:'sb'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rl','resistor',{p:'out',n:'0'},{R:10}),comp('PW7','pwm',{m:'duty',g:'gc'},{carrier:'triangle',f:50000}),...ctl('ga')],
 twoStages:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:24}),comp('Sa','mosfet',{d:'in',s:'sa',g:'ga'}),comp('Db','diode',{a:'0',k:'sa'}),comp('L1','inductor',{p:'sa',n:'mid'},{L:1e-4}),comp('L2','inductor',{p:'mid',n:'sb'},{L:1e-4}),comp('Sc','mosfet',{d:'sb',s:'0',g:'gc'}),comp('Dd','diode',{a:'sb',k:'out'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rl','resistor',{p:'out',n:'0'},{R:10}),comp('PW7','pwm',{m:'duty',g:'gc'},{carrier:'triangle',f:50000}),...ctl('ga')],
 buckBoostNI:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:24}),comp('Sa','mosfet',{d:'in',s:'sa',g:'ga'}),comp('Sb','mosfet',{d:'sa',s:'0',g:'gb'}),comp('Lx','inductor',{p:'sa',n:'sb'},{L:1e-4}),comp('Sc','mosfet',{d:'sb',s:'0',g:'gc'}),comp('Dd','diode',{a:'sb',k:'out'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rl','resistor',{p:'out',n:'0'},{R:10}),comp('PW8','pwm',{m:'duty',g:'gb'},{carrier:'triangle',f:50000}),comp('PW7','pwm',{m:'duty',g:'gc'},{carrier:'triangle',f:50000}),...ctl('ga')],
 buckBoost:()=>[comp('Vs','vdc',{p:'in',n:'0'},{V:24}),comp('Sx','mosfet',{d:'in',s:'sw',g:'gx'}),comp('Lx','inductor',{p:'sw',n:'0'},{L:1e-4}),comp('Dx','diode',{a:'out',k:'sw'}),comp('Cx','capacitor',{p:'out',n:'0'},{C:1e-4}),comp('Rx','resistor',{p:'out',n:'0'},{R:10}),...ctl('gx')],
};
export const withMeters=(nl)=>{ // series ammeter before the inductor and a shunt voltmeter at the output, extra load branch
  const out=nl.map(c=>({...c,ports:{...c.ports}}));
  const L=out.find(c=>c.type==='inductor');
  if(L&&L.ports.p!=='in'&&L.ports.p!=='0'){const old=L.ports.p;L.ports.p='mL';out.push(comp('Am','ammeter',{p:old,n:'mL'}));}
  out.push(comp('Vm','voltmeter',{p:'out'},{grounded:1}));
  out.push(comp('R2','resistor',{p:'out',n:'x2'},{R:8}),comp('S2','switch',{p:'x2',n:'0',g:'ex'}),comp('X2','cmd_switch',{y:'ex'},{caption:'extra'}));
  return out;
};
export const LCout=(nl)=>{ // output LC filter: L2 + C2 + load moved after
  const out=nl.map(c=>({...c,ports:{...c.ports}}));
  const R=out.find(c=>c.id==='Rx'),C=out.find(c=>c.id==='Cx');
  R.ports.p='o2'; out.push(comp('L2','inductor',{p:'out',n:'o2'},{L:1e-5}),comp('C2','capacitor',{p:'o2',n:'0'},{C:1e-5}));
  return out;
};

/** The model of a fixture, ready for buildDiagram / regenerateLayout. */
export const modelOf = (components) => ({format: 'eevl-fastsim-model', version: 1, name: 'dcdc', netlist: {components}, simulation: {tStop: 1e-3, dt: 1e-7}});
/** Same circuit, other declaration order and other names for the nets and the parts. */
export function renamed(components, seed = 1) {
  const map = new Map(), name = (n) => (n === '0' ? n : map.get(n) ?? (map.set(n, `z${seed}_${map.size}`), map.get(n)));
  const ids = new Map(components.map((c, i) => [c.id, `Q${seed}${String.fromCharCode(97 + (i % 26))}${i}`]));
  const out = components.map((c) => ({...c, id: ids.get(c.id), ports: Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, name(n)]))}));
  let s = seed >>> 0; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  return out.map((c) => [rnd(), c]).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}
