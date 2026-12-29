import test from 'node:test';
import assert from 'node:assert/strict';
import {findPowerBridges} from '../assets/js/editor/routing-topology.js';
import {parseExample} from './helpers/fastsim-examples.mjs';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {createFastSimRegistry, getSubSpec} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {sameTopology} from '../assets/js/fastsim/text-model.js';
import {fromJSON, createRegistry, FORMAT, portsOf} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, PLACEMENT_VARIANTS, symbolBodyBox} from '../assets/js/editor/domains/analog-sync.js';
import {analyzeWires, wireQualityScore} from '../assets/js/editor/wire-quality.js';

const device=(id,d,s)=>({id,type:'mosfet',ports:{d,s}});
test('bridge detection is by ordered rail connectivity, not component name, and rejects ambiguity',()=>{
  const parts=[device('whichever','P','B'),device('second','A','N'),device('third','B','N'),device('fourth','P','A'),
    {id:'TX',type:'transformer',ports:{p1:'A',p2:'B'}}];
  const groups=findPowerBridges(parts);
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].legs.map(l=>[l.mid,l.upper,l.lower]),[['A','fourth','second'],['B','whichever','third']]);
  assert.deepEqual(findPowerBridges([...parts].reverse()),groups);
  assert.deepEqual(findPowerBridges([...parts,device('parallel','P','A')]),[]);
  assert.deepEqual(findPowerBridges(parts.filter(c=>c.id!=='third')),[]);
});
for(const [name,bends,crossings,labels] of [
  ['dab-battery.json',29,2,0],
  ['rectifier-12-pulse-scr.json',20,6,0],
  ['rectifier-12-pulse.json',18,6,0]
])test('FastSim topology candidate improves '+name+' without changing the circuit',()=>{
  const model=parseExample(name).model,subs=model.submodels??{};
  delete model.layout;delete model.wiring;
  const r=buildDiagram({model,subs}),reg=createFastSimRegistry(subs);
  assert.equal(r.stats.bridgeGroups,2);
  assert.equal(r.stats.topologyTrial.selected,true);
  assert.ok(r.stats.bends<=bends,JSON.stringify(r.stats));
  assert.ok(r.stats.crossings<=crossings,JSON.stringify(r.stats));
  assert.ok((r.stats.labelsAddedByClass?.power??0)<=labels);
  assert.equal(r.stats.pinsOnWire,0);
  assert.ok(r.stats.defects.every(v=>v===0),'no wire over a pin or a body, no crossing next to a pin: '+r.stats.defects);
  assert.deepEqual(r.warnings,[]);
  // Compare component types and pin partition; the editor fills in structural defaults
  // (for example the script's display dimensions) which are absent in the source fixture.
  const connectivity=nl=>({...nl,components:nl.components.map(c=>({...c,params:{}}))});
  assert.ok(sameTopology(connectivity(toNetlist({diagram:r.diagram},reg)),connectivity(toNetlist({netlist:model.netlist},reg))));
  const box=c=>{const s=getSpec(c.type,c.params)??getSubSpec(c.type);return boxOf(c,{W:s.W,H:s.bodyH??s.H,y0:s.bodyY});};
  const bridgeRight=Math.max(...r.diagram.components.filter(c=>['mosfet','thyristor','diode'].includes(c.type)).map(c=>box(c).x1));
  const outputIds=name.startsWith('dab')?['C9','AM3','R1','V2']:name.includes('scr')?['L1','C1','R1']:['C1','R1'];
  for(const id of outputIds)assert.ok(box(r.diagram.components.find(c=>c.id===id)).x0>bridgeRight,id+' must be outside the bridge');
  assert.doesNotThrow(()=>fromJSON(r.diagram,reg));
});
test('Spice can seed bridge arms vertically without changing voltage-node connectivity',()=>{
  const text='Full bridge\nV1 a b SIN(0 10 60)\nD1 a p DM\nD2 b p DM\nD3 0 a DM\nD4 0 b DM\nR1 p 0 100\n.model DM D\n.end';
  const reg=createRegistry([analogDomain]);
  const seed=parseNetlistText(text,{registry:reg,placement:{...PLACEMENT_VARIANTS[0],order:true,topology:true}});
  const base=parseNetlistText(text,{registry:reg,topology:false}),auto=parseNetlistText(text,{registry:reg});
  for(const r of [seed,base,auto])assert.ok(r.ok,JSON.stringify(r.diagnostics));
  const pins=id=>portsOf(reg,seed.state.components.find(c=>c.id===id));
  for(const id of ['D1','D2','D3','D4']){
    const [a,b]=pins(id);assert.equal(a.position.x,b.position.x);
  }
  assert.equal(pins('D1')[0].position.x,pins('D3')[0].position.x);
  assert.equal(pins('D2')[0].position.x,pins('D4')[0].position.x);
  const body=id=>symbolBodyBox(reg,seed.state.components.find(c=>c.id===id));
  assert.ok(body('R1').x>Math.max(...['D1','D2','D3','D4'].map(id=>body(id).x+body(id).w)));
  const signature=r=>{
    const doc=fromJSON({format:FORMAT,...r.state},reg);
    const cards=buildNetlist(doc).text.split('\n').filter(l=>/^[VDR]\d/i.test(l)).sort();
    const seen=new Map([['0',0]]);
    return cards.map(l=>{const [id,...parts]=l.split(/\s+/);return [id,...parts.slice(0,2).map(n=>{if(!seen.has(n))seen.set(n,seen.size);return seen.get(n);})];});
  };
  assert.deepEqual(signature(seed),signature(base));
  assert.deepEqual(signature(auto),signature(base));
  const score=r=>wireQualityScore(analyzeWires(r.state,reg,{bodyOf:c=>symbolBodyBox(reg,c)}));
  assert.ok(score(auto)<=score(base));
});

test('late label and meter repair moves or rotates the obstacle instead of the main circuit',async()=>{
  const {createDocument}=await import('../assets/js/editor/document.js');
  const {createCommandStack}=await import('../assets/js/editor/commands.js');
  const {reorientRepair}=await import('../assets/js/editor/wire-clearance.js');
  const reg=createRegistry([analogDomain]), bodyOf=c=>symbolBodyBox(reg,c);
  for(const type of ['netlabel','voltmeter']){
    const doc=createDocument({domain:'analog',registry:reg}),cs=createCommandStack(doc);
    const a=cs.addComponent({type:'resistor',position:{x:0,y:100}});
    const b=cs.addComponent({type:'resistor',position:{x:300,y:100}});
    const id=cs.addComponent({type,position:{x:140,y:100},...(type==='netlabel'?{params:{name:'OUT'}}:{})});
    cs.addWire({from:{componentId:a,portId:'b'},to:{componentId:b,portId:'a'}});
    const original=doc.state;
    const hit=s=>analyzeWires(s,reg,{bodyOf}).throughBody.filter(x=>x.component===id).length;
    assert.ok(hit(original),type+' fixture crosses the wire');
    const r=reorientRepair(original,reg,{bodyOf,onlyComponents:new Set([id]),rounds:2,acceptCandidate:(c,p)=>hit(c)<hit(p)});
    assert.equal(hit(r.state),0,type);
    assert.deepEqual(r.state.components.filter(c=>c.id!==id),original.components.filter(c=>c.id!==id));
    assert.deepEqual(r.state.wires,original.wires);
  }
});

test('the usual bridge drawing does not depend on the order of the parts or of the terminals',()=>{
  const load=name=>JSON.parse(JSON.stringify(parseExample(name).model.netlist)),part=(nl,id)=>nl.components.find(c=>c.id===id);
  const swap=(name,id,a,b)=>{const nl=load(name),p=part(nl,id).ports;[p[a],p[b]]=[p[b],p[a]];return nl;};
  const reversed=name=>{const nl=load(name);nl.components.reverse();return nl;};
  const without=(name,...ids)=>{const nl=load(name);nl.components=nl.components.filter(c=>!ids.includes(c.id));return nl;};
  const mirrored=()=>{const nl=load('dab-battery.json'),p=part(nl,'TR1').ports;[p.p1,p.s1]=[p.s1,p.p1];[p.p2,p.s2]=[p.s2,p.p2];return nl;};
  const D='dab-battery.json',R='rectifier-12-pulse.json';
  for(const [what,netlist,crossings] of [
    ['DAB, primary terminals swapped',swap(D,'TR1','p1','p2'),2],['DAB, secondary terminals swapped',swap(D,'TR1','s1','s2'),2],
    ['DAB, transformer turned round',mirrored(),2],['DAB, reversed list',reversed(D),2],['DAB without voltage sensors',without(D,'VM1','VM2'),2],
    ['12 pulses, reversed list',reversed(R),6],['12 pulses, two phases swapped',swap(R,'TR2','a','c'),6],['12 pulses without load',without(R,'C1','R1','VM1'),6]
  ]){
    const r=buildDiagram({model:{netlist}});
    assert.equal(r.stats.topologyTrial.selected,true,what);
    assert.equal(r.stats.crossings,crossings,what);
    assert.deepEqual(r.stats.defects,[0,0,0,0,0,0,0],what);
    assert.equal(r.stats.labelsAddedByClass?.power??0,0,what);
  }
});
