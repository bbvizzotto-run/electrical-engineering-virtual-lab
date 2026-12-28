// Real-browser check of the unifilar round trip (docs/FAST-SIM-TEXT.md, "Perfil unifilar"): a text without drawing opens with grouped ports and a
// Separar, which is moved in the editor; the change goes to the text, and the text opened again gives the same drawing. And the grouped port of a submodel (D12):
// one bundle pin on the instance, wired to the grouped port of a source, and one port with conductors inside; saved and opened again, the same.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-uni-roundtrip-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page, T = 'window.__fastSimTest';
const TEXT = ['evlm 1', 'model rede', '  netlist', '    VS = vsine3p(S=bus, Sn=gnd, Vpk=311, f=60, view=uni)', '    RL = resistor3ph(P=bus, R=10, view=uni)',
  '    RA = resistor(p=bus.A, n=gnd, R=5)', '    VB = voltmeter(p=bus.B, v=vb, grounded=1)', "    PB = probe(u=vb, name='vb')", '  end', '  simulation = transient(tStop=0.05, dt=0.00002)', 'end', ''].join('\n');
try {
  await size(1700, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  const open = async (text) => { await ev(`${T}.openModelText(${JSON.stringify(text)}, 'rede.evlm');true`); await sleep(600); };
  const drawing = () => ev(`(()=>{const s=${T}.doc.state;return {components:s.components.map(c=>[c.id,c.type,c.position,c.rotation,c.mirror,c.params.view??null]).sort((a,b)=>a[0]<b[0]?-1:1),wires:s.wires.map(w=>JSON.stringify([w.from,w.to,w.vertices])).sort()}})()`);
  const text = async () => { await ev(`${T}.generateText();true`); await sleep(300); return ev(`${T}.evlmDoc.text`); };

  await open(TEXT);
  const first = await drawing();
  assert.deepEqual(first.components.filter((c) => c[5] === 'uni').map((c) => c[0]), ['RL', 'VS']);
  const split = first.components.find((c) => c[1] === 'demux');
  assert.ok(split, 'a Separar brings out the conductors');
  await shot('uni-1-aberto');

  // the first save of a text without wires keeps the netlist; the drawing goes to a printed copy, which opens the same
  const printed = await ev(`${T}.printEvlmModel(${T}.buildModel()).text`);
  assert.match(printed, /demux\(/);
  await open(printed);
  assert.deepEqual(await drawing(), first, 'the printed text opens with the same drawing');

  await ev(`(()=>{const c=${T}.doc.getComponent(${JSON.stringify(split[0])});${T}.stack.moveComponents([c.id],20,40);return true})()`);
  await sleep(200);
  const moved = await drawing(), saved = await text();
  assert.notDeepEqual(moved, first, 'the Separar moved');
  assert.match(saved, new RegExp(`${split[0]} = demux\\([^)]*x=${split[2].x + 20}, y=${split[2].y + 40}`));
  await open(saved);
  assert.deepEqual(await drawing(), moved, 'saved and opened again: the same drawing');
  await shot('uni-2-reaberto');
  // the grouped port of a submodel (docs/COMPONENTES-PERSONALIZADOS.md, D12)
  const SUBTEXT = ['evlm 1', 'model rede', '  netlist', '    VS = vsine3p(S=bus, Sn=gnd, Vpk=311, f=60, view=uni)', '    LD = carga(bus=bus, nn=gnd)', '  end',
    '  simulation = transient(tStop=0.05, dt=0.00002)', '  model carga', '    ports', "      bus = electrical(size=3, conductors='ABC')", '      nn = electrical()', '    end', '    netlist',
    '      RA = resistor(p=bus.A, n=nn, R=2)', '      RB = resistor(p=bus.B, n=nn, R=3)', '      RC = resistor(p=bus.C, n=nn, R=4)', '    end', '  end', 'end', ''].join('\n');
  await open(SUBTEXT);
  const wired = () => ev(`${T}.doc.state.wires.some(w=>[w.from,w.to].some(e=>e.componentId==='LD'&&e.portId==='bus')&&[w.from,w.to].some(e=>e.componentId==='VS'&&e.portId==='S'))`);
  assert.equal(await wired(), true, 'one wire from the bundle pin of the instance to the grouped port of the source (the editor joins only bundles of the same set)');
  await shot('uni-3-submodelo');
  const outer = await drawing(), saved2 = await text();
  assert.match(saved2, /bus = electrical\(size=3, conductors='ABC'\)/);
  assert.match(saved2, /LD = carga\(bus=bus, nn=gnd/);
  await ev(`${T}.openSub('carga');true`); await sleep(400);
  const inside = await ev(`(()=>{const s=${T}.doc.state,p=s.components.filter(c=>c.type==='port').map(c=>[c.params.name,c.params.conductors]).sort(),sp=s.components.find(c=>c.type==='demux');return {p,sp:sp?.params.conductors,wired:!!sp&&s.wires.some(w=>[w.from,w.to].some(e=>e.componentId===sp.id&&e.portId==='u'))}})()`);
  assert.deepEqual(inside, {p: [['bus', 'ABC'], ['nn', '']], sp: 'ABC', wired: true}, 'inside, one port with conductors, wired to the Separar of its conductors');
  await shot('uni-4-dentro');
  await ev(`${T}.goToDepth(0);true`); await sleep(200);
  await open(saved2);
  assert.deepEqual(await drawing(), outer, 'saved and opened again: the same drawing');
  assert.deepEqual(runtimeErrors, []);
  console.log('Unifilar round trip in the browser: ok');
} finally { await page.close(); }
