import test from 'node:test';
import assert from 'node:assert/strict';
import { GridRouter, autoLayout, domainViolations,drawingViolations,settleDrawing, layoutMetricsByClass, assertDomainGeometry, compareLayoutQuality, clusterLabelPins } from '../assets/js/editor/auto-layout.js';
import { ROUTING_COST, crossingCost, labelCost, preferLabels, spiceNetClass } from '../assets/js/editor/routing-policy.js';
import { createRegistry, fromJSON } from '../assets/js/editor/document.js';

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

// Public path, components placed by the user (the reproduction of the review of PR #1008 and its variants).
const at=(domain,kind,x,y)=>({prefix:'Q',ports:[{id:'p',kind,domain,offset:{x,y}}]});
const fixed=createRegistry([{id:'fixture',types:{
  shaftR:at('mechanical','electrical',20,10),shaftL:at('mechanical','electrical',0,10),
  power_down:at('electrical','electrical',10,20),power_up:at('electrical','electrical',10,0),
  thermal_down:at('thermal','electrical',10,20),thermal_up:at('thermal','electrical',10,0),
  signal_down:at('signal','signal-out',10,20),signal_up:at('signal','signal-in',10,0)
}}]);
const layoutOf=(kind,positions,options={})=>autoLayout({registry:fixed,positions,netlist:{components:[['A','shaftR','m'],['B','shaftL','m'],['C',kind+'_down','e'],['D',kind+'_up','e']]
  .map(([id,type,net])=>({id,type,params:{},ports:{p:net}}))},options:{sizeOf,domain:'fixture',orient:false,...options}});
const crossingsOf=r=>layoutMetricsByClass(fromJSON(r.document,fixed).state,fixed).crossings;
test('a shaft out of line has no valid drawing: the error names it, and what is drawn to show it is still not crossed', () => {
  for(const kind of ['power','thermal','signal']) {
    const r=layoutOf(kind,{A:{x:0,y:40},B:{x:180,y:100},C:{x:80,y:0},D:{x:80,y:200}});
    assert.deepEqual(r.diagnostics.filter(d=>d.severity!=='info').map(d=>[d.code,d.severity,d.params]),[['shaft-impossible','error',{count:1,details:'m',components:'A, B'}]],kind);
    assert.deepEqual(r.stats.domainViolations.map(v=>v.code),['shaft-bent']);
    assert.throws(()=>assertDomainGeometry(fromJSON(r.document,fixed).state,fixed),{code:'domain-geometry'});
    // in line, it is straight and the other wire goes around it
    const ok=layoutOf(kind,{A:{x:0,y:40},B:{x:180,y:40},C:{x:80,y:0},D:{x:80,y:200}});
    assert.deepEqual(ok.diagnostics.filter(d=>d.severity!=='info'),[],kind); assert.deepEqual(crossingsOf(ok),{},kind);
    assert.doesNotThrow(()=>assertDomainGeometry(fromJSON(ok.document,fixed).state,fixed));
  }
});
test('only the shaft of a gearbox may have corners, and nothing may cross it either', () => {
  const at=(gear)=>createRegistry([{id:'fixture',types:Object.fromEntries([['shaftR',[20,10]],['shaftL',[0,10]],['power_down',[10,20]],['power_up',[10,0]]].map(([t,[x,y]])=>
    [t,{prefix:'Q',...(gear&&t==='shaftR'?{gear:true}:{}),ports:[{id:'p',kind:'electrical',domain:t.startsWith('shaft')?'mechanical':'electrical',offset:{x,y}}]}]))}]);
  const comps=[['A','shaftR',0,40],['B','shaftL',180,100],['C','power_down',80,0],['D','power_up',80,200]].map(([id,type,x,y])=>comp(id,type,x,y));
  const w=(id,a,b,vertices)=>({id,from:{componentId:a,portId:'p'},to:{componentId:b,portId:'p'},vertices});
  const state={components:comps,junctions:[],wires:[w('W1','C','D',[]),w('W2','A','B',[{x:180,y:50}])]};
  const found=(gear)=>domainViolations(state,at(gear)).map(v=>[v.code,v.classes.join('/')]).sort();
  assert.deepEqual(found(false),[['forbidden-crossing','power/mechanical'],['shaft-bent','mechanical']]);
  assert.deepEqual(found(true),[['forbidden-crossing','power/mechanical']]);
  // the layout: with the gearbox there is a drawing, with corners in the shaft and no crossing
  const run=(gear)=>autoLayout({registry:at(gear),positions:{A:{x:0,y:40},B:{x:180,y:100},C:{x:80,y:0},D:{x:80,y:200}},
    netlist:{components:[['A','shaftR','m'],['B','shaftL','m'],['C','power_down','e'],['D','power_up','e']].map(([id,type,net])=>({id,type,params:{},ports:{p:net}}))},options:{sizeOf,domain:'fixture',orient:false}});
  assert.deepEqual(run(true).diagnostics.filter(d=>d.severity!=='info'),[]); assert.deepEqual(run(true).stats.domainViolations,[]);
  assert.equal(run(false).diagnostics.at(-1).code,'shaft-impossible');
});
test('fixed components that enclose a pin: the circuit is drawn with its connections and the result says that a rule is broken', () => {
  // four shafts in a square, one part in each corner: C is inside, D is outside
  const pins={r:[20,10],l:[0,10],t:[10,0],b:[10,20]}, corner=(a,b)=>({prefix:'Q',ports:[a,b].map(id=>({id,kind:'electrical',domain:'mechanical',offset:{x:pins[id][0],y:pins[id][1]}}))});
  const reg4=createRegistry([{id:'fixture',types:{tl:corner('r','b'),tr:corner('l','b'),bl:corner('r','t'),br:corner('l','t'),
    power_down:at('electrical','electrical',10,20),power_up:at('electrical','electrical',10,0)}}]);
  const positions={TL:{x:0,y:0},TR:{x:200,y:0},BL:{x:0,y:200},BR:{x:200,y:200},C:{x:100,y:60},D:{x:100,y:300}};
  const ports={TL:{r:'top',b:'left'},TR:{l:'top',b:'right'},BL:{r:'bottom',t:'left'},BR:{l:'bottom',t:'right'},C:{p:'e'},D:{p:'e'}};
  const type={TL:'tl',TR:'tr',BL:'bl',BR:'br',C:'power_down',D:'power_up'};
  const netlist={components:Object.keys(positions).map(id=>({id,type:type[id],params:{},ports:ports[id]}))};
  const run=(options={})=>autoLayout({registry:reg4,netlist,positions,options:{sizeOf,domain:'fixture',orient:false,...options}});
  const r=run(), notice=r.diagnostics.find(d=>d.code==='domain-impossible');
  assert.equal(notice?.severity,'error',JSON.stringify([r.warnings,r.diagnostics,r.document.wires]));
  assert.equal(notice.params.count,r.stats.domainViolations.length); assert.ok(notice.params.count>0);
  assert.ok(r.stats.domainViolations.every(v=>v.code==='forbidden-crossing'&&v.classes.includes('mechanical')));
  assert.equal(r.stats.warnings,r.warnings.length); assert.match(r.warnings.join(),/regras por domínio/);
  for(const c of r.document.components) assert.deepEqual(c.position,positions[c.id]);
  // the comparator without priorities is checked too
  assert.ok(run({priority:false}).stats.domainViolations.length>0);
});
test('an older drawing may keep its forbidden crossings, there or elsewhere, but an edit cannot add another between the same nets', () => {
  // four shafts in a square and a power wire that leaves it: one crossing, which no path avoids
  const pins={r:[20,10],l:[0,10],t:[10,0],b:[10,20]}, corner=(a,b)=>({prefix:'Q',ports:[a,b].map(id=>({id,kind:'electrical',domain:'mechanical',offset:{x:pins[id][0],y:pins[id][1]}}))});
  const reg4=createRegistry([{id:'fixture',types:{tl:corner('r','b'),tr:corner('l','b'),bl:corner('r','t'),br:corner('l','t'),power_down:at('electrical','electrical',10,20),power_up:at('electrical','electrical',10,0)}}]);
  const parts=(d)=>[['TL','tl',0,0],['TR','tr',300,0],['BL','bl',0,200],['BR','br',300,200],['C','power_down',100,60],['D','power_up',100,d]].map(([id,type,x,y])=>comp(id,type,x,y));
  const w=(id,a,p,b,q,vertices=[])=>({id,from:{componentId:a,portId:p},to:{componentId:b,portId:q},vertices});
  const shafts=[w('W1','TL','r','TR','l'),w('W2','TL','b','BL','t'),w('W3','TR','b','BR','t'),w('W4','BL','r','BR','l')];
  const drawing=(vertices,d=300)=>({format:'eevl-editor-document',version:5,domain:'fixture',components:parts(d),junctions:[],wires:[...shafts,w('W5','C','p','D','p',vertices)],meta:{},counters:{component:{},wire:5,junction:0}});
  const three=[{x:110,y:240},{x:150,y:240},{x:150,y:180},{x:200,y:180},{x:200,y:260},{x:110,y:260}], one=[], elsewhere=[{x:110,y:160},{x:200,y:160},{x:200,y:260},{x:110,y:260}];
  const count=(doc)=>drawingViolations(fromJSON(doc,reg4).state,reg4).filter(v=>v.code==='forbidden-crossing').length;
  assert.deepEqual([one,three,elsewhere].map(v=>count(drawing(v))),[1,3,1]);
  const settle=(before,after)=>settleDrawing({registry:reg4,before,after,options:{sizeOf,domain:'fixture'}});
  const r=settle(drawing(one),drawing(three));
  assert.equal(r.status,'refused'); assert.deepEqual(r.diagnostics.map(d=>[d.code,d.params.count]),[['domain-impossible',2]]);
  assert.equal(settle(drawing(one),drawing(elsewhere)).status,'kept','one to one, in another place');
  assert.equal(settle(drawing(one),drawing([],140)).status,'kept','one to none');
  assert.equal(settle(drawing(three),drawing(one)).status,'kept','three to one');
  assert.equal(settle(drawing([],140),drawing(one)).status,'refused','none to one');
});
test('a crossing at a corner or at a junction is met by several segments and counted once', () => {
  const comps=[['A','shaftR',0,40],['B','shaftL',180,40],['C','power_down',80,0],['D','power_up',80,200]].map(([id,type,x,y])=>comp(id,type,x,y));
  const w=(id,from,to,vertices=[])=>({id,from,to,vertices}), pin=(c)=>({componentId:c,portId:'p'});
  const count=(junctions,wires)=>drawingViolations({components:comps,junctions,wires:[w('W1',pin('A'),pin('B')),...wires]},fixed).map(v=>v.at);
  assert.deepEqual(count([],[w('W2',pin('C'),pin('D'),[{x:90,y:50},{x:90,y:120}])]),[{x:90,y:50}]);
  assert.deepEqual(count([{id:'J1',position:{x:90,y:50}}],[w('W2',pin('C'),{junctionId:'J1'}),w('W3',{junctionId:'J1'},pin('D'))]),[{x:90,y:50}]);
});
test('only failures of a drawing are candidates to discard: a defect of the program is not swallowed', () => {
  const positions={A:{x:0,y:40},B:{x:180,y:40},C:{x:80,y:200},D:{x:80,y:300}};
  let calls=0;
  assert.throws(()=>layoutOf('power',positions,{sizeOf:()=>{if(++calls>12)throw new TypeError('defect');return {W:20,H:20};}}),TypeError);
});
