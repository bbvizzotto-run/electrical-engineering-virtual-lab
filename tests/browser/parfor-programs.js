// parfor over a model whose C Code Block lives in a file (`file='ctl/principal.c'`): the page compiles the C once, the compute Workers run it with the engine's WebAssembly,
// and Stop ends a block whose C never returns. Driven by scripts/check-parfor-programs-browser.mjs (window.__run(c, stopAfterMs)).
import {createSession} from '../../assets/js/script/exec/host.js';
const MODEL = `evlm 1
model m
  parameters
    k = param(2)
  end
  netlist
    K = constant(y=a, value=k)
    C1 = c_function(inputs={x1: a}, outputs={y1: b}, Ts=1e-4, file='ctl/principal.c')
    P = probe(u=b, name='o')
  end
  simulation = transient(tStop=0.0005, dt=1e-4, decimation=1)
end
`;
const SRC = "y = zeros(1, 2);\nparfor i = 1:2\n  r = simulate('main.evlm', 'k', i);\n  y(i) = r.signals.o(end);\nend\ndisp(y)";
const GAIN = '#include "eevl.h"\n#include "ganho.h"\nvoid eevl_step_fast(void) { y1 = G * x1; }\n';
const LOOP = '#include "eevl.h"\nvoid eevl_step_fast(void) { volatile int k = 1; while (k) { } }\n';
window.__run = (loop, stopAfterMs = 0) => new Promise((resolve) => {
  const out = [], t0 = performance.now();
  let s; const finish = (how) => { resolve({how, text: out.join(''), ms: Math.round(performance.now() - t0)}); try { s.dispose(); } catch { /* ignore */ } };
  s = createSession({onMessage: (m) => { if (m.type === 'out') out.push(m.text); if (m.type === 'error') out.push(`ERR ${m.error?.message}`); if (m.type === 'done') finish('done'); if (m.type === 'stopped') finish('stopped'); }});
  const files = {'main.evlm': MODEL, 'ctl/principal.c': loop ? LOOP : GAIN, 'ctl/ganho.h': '#define G 4.0\n'};
  s.run(SRC, {lang: 'en', folder: 'proj', files, mode: 'fast'});
  if (stopAfterMs) setTimeout(() => s.stop(), stopAfterMs);
});
document.body.dataset.ready = '1';
