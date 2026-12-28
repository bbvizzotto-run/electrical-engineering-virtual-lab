// Caso mínimo do erro do motor EMT: fonte de corrente ideal num nó só com indutor (+ R grande em paralelo) dá tensão errada e dependente de dt.
// Esperado |V| = I·|jωL ∥ R| (377 V de pico para L = 10 mH, I = 100 A, 60 Hz, R grande). Uso: node scripts/emt-vs-rms/repro-fonte-corrente-indutor.mjs
import {mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {runModel} from '../../assets/js/fastsim/runner.js';
import {C, makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'lt-')));
const PH=['a','b','c'];
for (const [R, dt, ph] of [[10,5e-5,1],[100,5e-5,1],[1000,5e-5,1],[1000,1e-5,1],[10000,5e-5,1],[1000,5e-5,0],[100,5e-5,0]]) {
  const parts = PH.flatMap((k,i)=>[C('L'+k,'inductor',{p:'m'+k,n:'0'},{L:10e-3}), C('R'+k,'resistor',{p:'m'+k,n:'0'},{R}), C('IS'+k,'icontrolled',{p:'0',n:'m'+k,u:'i'+k},{gain:1}), C('S'+k,'sine',{y:'i'+k},{amp:100,f:60,phase:ph?-i*120:0}), C('V'+k,'voltmeter',{p:'m'+k,n:'0',v:'v'+k}), C('P'+k,'probe',{u:'v'+k},{name:'v'+k})]);
  const r = await runModel({format:'eevl-fastsim-model',version:1,name:'t',simulation:{tStop:0.2,dt,decimation:1,steadyStart:false},netlist:{components:parts}},{},{loader});
  const v=r.signals.va, t=r.t; let mx=0; for(let i=0;i<t.length;i++) if(t[i]>0.15) mx=Math.max(mx,Math.abs(v[i]));
  const Zexp = 1/Math.hypot(1/R, 1/(2*Math.PI*60*10e-3));
  console.log(`R=${R} dt=${dt} trifásico=${ph}: V pico ${mx.toFixed(1)}  esperado ${(Zexp*100).toFixed(1)}`);
}
