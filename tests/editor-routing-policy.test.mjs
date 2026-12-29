import test from 'node:test';
import assert from 'node:assert/strict';
import { GridRouter, assertDomainGeometry, compareLayoutQuality, clusterLabelPins } from '../assets/js/editor/auto-layout.js';
import { ROUTING_COST, crossingCost, labelCost, preferLabels, spiceNetClass } from '../assets/js/editor/routing-policy.js';
import { createRegistry } from '../assets/js/editor/document.js';

test('crossing matrix is symmetric; hard restrictions are never finite', () => {
  for (const a of ['power','mechanical','thermal','signal']) for (const b of ['power','mechanical','thermal','signal']) {
    assert.equal(crossingCost(a,b), crossingCost(b,a));
    if (a === 'mechanical' || b === 'mechanical' || [a,b].includes('power') && [a,b].includes('thermal')) assert.equal(crossingCost(a,b), Infinity);
  }
  assert.equal(labelCost('mechanical',2), Infinity);
  assert.equal(labelCost('power',2),88);
  assert.equal(labelCost('thermal',2),36);
  assert.equal(labelCost('signal',2),24);
  assert.equal(labelCost('interface',2),16);
  assert.equal(preferLabels(96,88),false);
  assert.equal(preferLabels(46,36),true);
  assert.equal(preferLabels(Infinity,36),true);
});
const pkg={id:'fixture',types:{}};
for(const [kind,domain] of [['power','electrical'],['thermal','thermal'],['mechanical','mechanical'],['signal','signal']]) {
  for(const [side,x] of [['right',20],['left',0]]) pkg.types[kind+'_'+side]={prefix:'P',ports:[{id:'p',kind:kind==='signal'?(side==='right'?'signal-out':'signal-in'):'electrical',domain,offset:{x,y:10}}]};
}
const reg=createRegistry([pkg]), sizeOf=()=>({W:20,H:20});
const comp=(id,type,x,y)=>({id,type,domainId:'fixture',position:{x,y},rotation:0,mirror:false,params:{}});
const weights=kind=>({kind,bend:10*ROUTING_COST[kind].bend,near:0});
test('actual grid router detours thermal around electrical, refuses shaft crossing, and allows signal crossing', () => {
  for (const kind of ['thermal','mechanical','signal']) {
    const comps=[comp('A',kind+'_right',0,40),comp('B',kind+'_left',100,40)];
    const r=new GridRouter(reg,comps,{sizeOf,grid:10,margin:30});
    r.addFixed([[{x:60,y:20},{x:60,y:80}]],-1,'power');
    const result=r.routeNet(1,['A.p','B.p'],weights(kind));
    if(kind==='mechanical') { assert.equal(result.ok,false); assert.equal(r.nets.size,0); }
    else {assert.equal(result.ok,true); if(kind==='thermal') assert.equal(result.crossings,0); r.undo(1); assert.equal(r.crossings,0);}
  }
});
test('strict validation rejects forbidden intersections and bent shafts in fallback results', () => {
  const comps=[comp('A','mechanical_right',0,40),comp('B','mechanical_left',100,40),comp('C','power_right',40,0),comp('D','power_left',60,100)];
  const wire=(id,a,b,vertices=[])=>({id,from:{componentId:a,portId:'p'},to:{componentId:b,portId:'p'},vertices});
  const state={components:comps,junctions:[],wires:[wire('W1','A','B'),wire('W2','C','D')]};
  assert.throws(()=>assertDomainGeometry(state,reg),/cruzamento proibido/);
  assert.doesNotThrow(()=>assertDomainGeometry(state,reg,new Set()),'old manual geometry is preserved');
  state.wires=[wire('W1','A','B',[{x:40,y:50},{x:40,y:60},{x:100,y:60}])];
  assert.throws(()=>assertDomainGeometry(state,reg),/eixo mecânico/);
});
test('Spice voltage nodes are classified only for drawing: control chain, interface, ordinary or mixed power', () => {
  const p=(type,portId)=>({kind:'card',c:{type},portId});
  assert.equal(spiceNetClass([p('math_gain','out'),p('logic_not','in1')]),'signal');
  assert.equal(spiceNetClass([p('math_gain','out'),p('switch','cp')]),'interface');
  assert.equal(spiceNetClass([p('resistor','p'),p('math_gain','in1')]),'power');
  assert.equal(spiceNetClass([p('igbt','c'),p('igbt','e')]),'power');
});

test('protected terminal corridor diverts a foreign route without blocking its own pin', () => {
  const comps = [comp('A','power_right',0,40),comp('B','power_left',100,40),
    {...comp('C','power_right',70,10),rotation:90}];
  const r = new GridRouter(reg,comps,{sizeOf,grid:10,margin:50});
  const [i,j]=r.toCell({x:60,y:50}); // second cell of C's downward exit
  assert.ok(r.corridors.has(r.idx(i,j)));
  assert.equal(r.routeNet(1,['A.p','B.p'],{...weights('power'),protectLeads:true}).ok,true);
  assert.equal(r.occ.has(r.idx(i,j)),false);

});

test('hierarchical comparison cannot buy a geometrical defect with a shorter route', () => {
  assert.ok(compareLayoutQuality([0,0,0,0,0,0,0,1000,1000], [0,1,0,0,0,0,0,0,0]) < 0);
  assert.equal(compareLayoutQuality([0,1,2], [0,1,2]),0);
});

test('hybrid labels cluster nearby terminals without joining distant clusters via a chain', () => {
  const pins = [0,80,160,300].map((x,i)=>({x,port:{kind:i===0?'signal-out':'signal-in'}}));
  const groups=clusterLabelPins(pins,p=>({x:p.x,y:0}),120);
  assert.deepEqual(groups.map(g=>g.map(p=>p.x)),[[0,80],[160],[300]]);
  assert.deepEqual(pins.map(p=>p.x),[0,80,160,300]);
});

test('a net may start from wires of a template: the other pins are routed to them, and a blocked template changes nothing', () => {
  const comps = [comp('A','power_right',0,40),comp('B','power_left',200,40),comp('C','power_left',200,140)];
  const seed = [[{x:20,y:50},{x:200,y:50}]];
  const r = new GridRouter(reg,comps,{sizeOf,grid:10,margin:50});
  assert.equal(r.routeNet(1,['A.p','B.p','C.p'],weights('power'),seed).ok,true);
  assert.equal(r.build().junctions.length,1);
  const blocked = new GridRouter(reg,[...comps,comp('D','power_right',100,40)],{sizeOf,grid:10,margin:50});
  assert.equal(blocked.routeNet(1,['A.p','B.p','C.p'],weights('power'),seed).ok,false);
  assert.equal(blocked.occ.size,0); assert.equal(blocked.nets.size,0);
  assert.equal(blocked.routeNet(1,['A.p','B.p','C.p'],weights('power')).ok,true);
});
