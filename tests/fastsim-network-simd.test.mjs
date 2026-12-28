// Passo da rede do FastSim com SIMD (native/network-simd, assets/wasm/eevl-network-simd.wasm): carregador e paridade bit a bit com o JavaScript.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activeKernels, initKernels, kernelsStatus, useJavaScriptKernels } from '../assets/js/core/wasm-kernels.js';
import { createNetwork } from '../assets/js/fastsim/network.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const root = new URL('../', import.meta.url);
const bytes = readFileSync(new URL('assets/wasm/eevl-kernels.wasm', root)), networkBytes = readFileSync(new URL('assets/wasm/eevl-network-simd.wasm', root));
const simd = async () => { const s = await initKernels({ mode: 'wasm', bytes, networkBytes }); assert.equal(s.simd, true, s.simdReason); };
let seed = 5; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32; };
const same = (a, b, label) => { assert.equal(a.length, b.length, label); for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) assert.fail(`${label}: posição ${i}, ${a[i]} e ${b[i]}`); };

test('carregador: sem o módulo SIMD, os demais kernels continuam', async () => {
  try {
    for (const [value, reason] of [[null, /not requested/], [new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]), /network.*ausente/], [new Uint8Array([1, 2, 3]), /./], [bytes, /./]]) {
      const s = await initKernels({ mode: 'wasm', bytes, networkBytes: value });
      assert.equal(s.engine, 'wasm'); assert.equal(s.simd, false); assert.match(s.simdReason, reason);
      assert.equal(activeKernels().network, null);
    }
    await simd();
    assert.equal(typeof activeKernels().network, 'function'); assert.equal(kernelsStatus().simd, true);
    assert.equal((await initKernels({ mode: 'js', bytes, networkBytes })).engine, 'js'); assert.equal(activeKernels(), null);
  } finally { useJavaScriptKernels(); }
});

test('download do módulo SIMD parado, lento, recusado ou interrompido: o módulo principal vale, e a espera tem prazo', async () => {
  const saved = globalThis.fetch, never = new Promise(() => {}), wait = (ms) => new Promise((r) => setTimeout(r, ms)), copy = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), ok = (b) => ({ arrayBuffer: async () => copy(b) });
  const cases = {
    parado: { load: () => never, simd: false, reason: /not ready/, most: 4000, aborted: true },
    'corpo parado': { load: async () => ({ arrayBuffer: () => never }), simd: false, reason: /not ready/, most: 4000, aborted: true },
    recusado: { load: () => Promise.reject(new TypeError('offline')), simd: false, reason: /offline/, most: 1500 },
    lento: { load: async () => { await wait(300); return ok(networkBytes); }, simd: true, most: 1900 },
    'principal lento': { load: async () => ok(networkBytes), main: 2500, simd: true, most: 4400 },
  };
  try {
    for (const [name, c] of Object.entries(cases)) {
      let signal = null;
      globalThis.fetch = async (url, options) => { if (String(url).includes('network-simd')) { signal = options.signal; return c.load(); } if (c.main) await wait(c.main); return ok(bytes); };
      const k = await import(`../assets/js/core/wasm-kernels.js?download=${encodeURIComponent(name)}`), t0 = performance.now();   // cópia nova: o carregador guarda fetch ao ser importado
      const s = await k.initKernels(), ms = performance.now() - t0;
      assert.equal(s.engine, 'wasm', name); assert.equal(s.simd, c.simd, name); if (c.reason) assert.match(s.simdReason, c.reason);
      assert.ok(ms < c.most, `${name}: ${ms} ms`); assert.equal(signal.aborted, !!c.aborted, name);
      const kernels = k.activeKernels(); assert.equal(typeof kernels.network, c.simd ? 'function' : 'object');
      assert.deepEqual(kernels.gaussJordan([[2, 0], [0, 4]], [[2], [4]], 0), [[1], [1]]);
      assert.equal(k.activeKernels(), kernels);
    }
  } finally { globalThis.fetch = saved; }
});

test('sessão: trecho igual à conta escalar em todas as dimensões, com a memória crescendo', async () => {
  try {
    await simd();
    const number = () => { const q = rnd(); return q < 0.1 ? 0 : q < 0.15 ? -0 : (rnd() - 0.5) * 10 ** Math.floor(rnd() * 12 - 6); }, array = (n) => Float64Array.from({ length: n }, number);
    const sum = (m, w, i, first, a, b) => { let s = m[1][i * w[1] + first]; for (let j = 0; j < a.length; j++) s += m[0][i * w[0] + j] * a[j]; for (let j = 0; j < b.length; j++) s += m[1][i * w[1] + j] * b[j]; return s; };
    const keep = [];
    for (let c = 0; c < 260; c++) {
      const nx = 1 + c % 19, nu = c % 6, ny = (c * 7) % 41, nsl = c % 3 === 0 ? Math.min(nu, 2) : 0, constant = c % 2 === 0, nb = nu + 1, s = activeKernels().network(nx, nu, ny);
      const C = array(ny * nx), D = array(ny * nb), Ad = array(nx * nx), Bd = array(nx * nb), Bs = array(nx * nsl), Bq = array(nx * nsl), x = array(nx), u0 = array(nu), u1 = constant ? u0 : array(nu), u2 = constant ? u0 : array(nu), d = array(nsl), k = array(nsl);
      keep.push(s);
      const O = s.packOutputs(C, D), S = s.packState(Ad, Bd), L = nsl ? s.packSlope(Bs, Bq, nsl) : 0;
      if (c % 20 === 0) s.free(s.packState(array(nx * nx), array(nx * nb))), keep.push(activeKernels().network(300, 300, 300));   // cresce entre a cópia e o uso
      s.start(x, u0); if (!constant) { s.middle(u1); s.end(u2); } if (nsl) s.slope(d, k, nsl);
      s.interval(O, S, L, nsl, true, constant);
      // saídas: D antes de C; estado: Ad antes de Bd
      const out = (x, u) => Float64Array.from({ length: ny }, (_, i) => { let v = D[i * nb + nu]; for (let j = 0; j < nu; j++) v += D[i * nb + j] * u[j]; for (let j = 0; j < nx; j++) v += C[i * nx + j] * x[j]; return v; });
      const xn = Float64Array.from({ length: nx }, (_, i) => sum([Ad, Bd], [nx, nb], i, nu, x, u1));
      if (nsl) for (let i = 0; i < nx; i++) { let a = 0; for (let j = 0; j < nsl; j++) a += Bs[i * nsl + j] * d[j] + Bq[i * nsl + j] * k[j]; xn[i] += a; }
      const y0 = new Float64Array(ny), gx = new Float64Array(nx), y1 = new Float64Array(ny), y = new Float64Array(ny), back = new Float64Array(nu);
      s.initialOutputs(y0); s.result(gx, y1); s.outputs(O, x, u2, y);
      const label = `nx=${nx} nu=${nu} ny=${ny} nsl=${nsl}`;
      same(y0, out(x, u0), `${label} início`); same(gx, xn, `${label} estado`); same(y1, out(xn, u2), `${label} fim`); same(y, out(x, u2), `${label} saídas`);
      s.start(x, u0); s.startInputs(back); same(back, u0, `${label} entradas`);
    }
    for (const s of keep) { s.dispose(); assert.equal(s.used(), 0); }
  } finally { useJavaScriptKernels(); }
});

/** Ponte de diodos com chave, filtro e carga, alimentada por fontes senoidais com indutância. */
function bridge(legs) {
  const el = [];
  for (let k = 0; k < legs; k++) {
    el.push({ id: `V${k}`, kind: 'V', a: `s${k}`, b: 'n', input: k }, { id: `L${k}`, kind: 'L', a: `s${k}`, b: `a${k}`, value: 1e-3 * (1 + 0.1 * k) }, { id: `Rs${k}`, kind: 'R', a: `a${k}`, b: 'n', value: 500 },
      { id: `DT${k}`, kind: 'D', a: `a${k}`, b: 'p', ron: 1e-2, roff: 1e6, vf: 0.8 }, { id: `DB${k}`, kind: 'D', a: '0', b: `a${k}`, ron: 1e-2, roff: 1e6, vf: 0.8 });
  }
  el.push({ id: 'Rn', kind: 'R', a: 'n', b: '0', value: 1e4 }, { id: 'S', kind: 'SW', a: 'p', b: 'q', ron: 1e-2, roff: 1e6 }, { id: 'Rp', kind: 'R', a: 'p', b: '0', value: 200 }, { id: 'Lf', kind: 'L', a: 'q', b: 'o', value: 2e-3 },
    { id: 'DF', kind: 'D', a: '0', b: 'q', ron: 1e-2, roff: 1e6, vf: 0.8 }, { id: 'Cf', kind: 'C', a: 'o', b: '0', value: 1e-4 }, { id: 'RL', kind: 'R', a: 'o', b: '0', value: 5 });
  return createNetwork({ elements: el });
}
function simulate(legs, opts, { events, slopes, sampled, hook } = {}) {
  const net = bridge(legs), dt = 5e-6, st = net.stepper(dt, { maxSwitchIter: 30, ...opts }), x = net.x0(), out = new Float64Array(net.ny), trace = [], u = new Float64Array(legs), sw = new Uint8Array(1);
  const wave = (t, k) => 100 * Math.sin(2 * Math.PI * 400 * t + 2 * Math.PI * k / legs);
  if (slopes) st.setSlopeInputs(Array.from({ length: legs }, (_, k) => k).slice(0, legs - 1));
  if (hook) st.setSubStepHook((h, y0, y1, s, offset) => trace.push(h, offset, s[0], ...(hook === 'all' ? y0 : []), ...y1), { allOutputs: hook === 'all' });
  for (let n = 0; n < 700; n++) {
    const t = n * dt, sample = sampled ? (tau) => { for (let k = 0; k < legs; k++) u[k] = wave(t + tau, k); } : undefined;
    for (let k = 0; k < legs; k++) {
      u[k] = wave(t + dt / 2, k);
      if (slopes && k < legs - 1) { const a = wave(t, k), b = wave(t + dt, k); st.du[k] = b - a; st.dk[k] = 2 * (a + b) - 4 * u[k]; }
    }
    const next = Math.floor(n / 9) % 2;
    if (events) { const list = next !== sw[0] ? [{ tau: dt * ((n * 37 % 100) / 100), switchIndex: 0, newState: next }] : []; const r = st.stepEvents(x, u, sw, list, out, sample); trace.push(r.iterations); sw[0] = next; }
    else { sw[0] = next; const r = st.step(x, u, sw, out); trace.push(r.iterations); }
    trace.push(...x, ...out, ...u, ...st.diodeStates);
  }
  assert.ok(trace.every(Number.isFinite));
  assert.ok(Math.max(...out.map(Math.abs)) > 1);
  return trace;
}

test('integrador: mesma trajetória com diodos, eventos, entradas com forma, gancho e localização', async () => {
  try {
    for (const legs of [2, 3]) for (const opts of [{}, { locateDiodes: true }, { locateDiodes: true, preciseDiodes: true }]) for (const mode of [{}, { slopes: true }, { events: true }, { events: true, sampled: true }, { events: true, sampled: true, slopes: true, hook: 'all' }, { slopes: true, hook: 'ends' }]) {
      useJavaScriptKernels();
      const js = simulate(legs, opts, mode);
      await simd();
      same(simulate(legs, opts, mode), js, `${legs} ${JSON.stringify(opts)} ${JSON.stringify(mode)}`);
      same(simulate(legs, { ...opts, simd: false }, mode), js, 'simd: false');
    }
  } finally { useJavaScriptKernels(); }
});

test('exemplos do FastSim: mesmos sinais com e sem SIMD', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-simd-')), loader = makeLoader(dir);
  try {
    for (const [name, tStop] of [['inverter-motor', 0.01], ['rectifier-12-pulse', 0.01], ['rectifier-12-pulse-scr', 0.005], ['dab-battery', 0.0005], ['buck-submodel', 0.01]]) {
      const run = async () => { const m = JSON.parse(readFileSync(new URL(`experiments/fast-sim/examples/${name}.json`, root), 'utf8')); m.simulation.tStop = tStop; m.scripts = { ...m.scripts, post: '' }; const r = await runModel(m, {}, { loader }); return [r.t, ...Object.keys(r.signals).sort().flatMap((k) => r.signals[k])].flatMap((a) => Array.from(a)); };
      useJavaScriptKernels(); const js = await run();
      await simd(); same(await run(), js, name);
    }
  } finally { useJavaScriptKernels(); rmSync(dir, { recursive: true, force: true }); }
});

/** Tamanho da memória linear do módulo, lido por uma instância à parte da que o carregador guarda: conta as chamadas do próprio módulo. */
async function instrumented(run) {
  const real = WebAssembly.instantiate, log = { alloc: 0, free: 0, live: new Map(), peak: 0, bytes: () => 0, fail: false };
  WebAssembly.instantiate = async (...args) => {
    const r = await real(...args), ex = r.instance.exports;
    if (!ex.network_alloc) return r;
    let used = 0; log.bytes = () => ex.memory.buffer.byteLength;
    return { instance: { exports: { ...ex,
      network_alloc: (n) => { const p = log.fail ? 0 : ex.network_alloc(n); if (p) { log.alloc++; assert.ok(!log.live.has(p)); log.live.set(p, n); used += n; log.peak = Math.max(log.peak, used); } return p; },
      network_free: (p, n) => { assert.equal(log.live.get(p), n, 'liberação dupla ou com outro tamanho'); log.live.delete(p); used -= n; log.free++; ex.network_free(p, n); } } } };
  };
  try { await simd(); return await run(log); } finally { WebAssembly.instantiate = real; useJavaScriptKernels(); }
}

test('memória: matrizes que saem do cache são liberadas na hora, sem coleta de lixo, e a sessão no fim', async () => {
  const steps = 1500, net = createNetwork({ elements: [{ id: 'V', kind: 'V', a: 'p', b: '0', input: 0 }, ...Array.from({ length: 8 }, (_, k) => [
    { id: `S${k}`, kind: 'SW', a: 'p', b: `a${k}`, ron: 0.01, roff: 1e5 }, { id: `L${k}`, kind: 'L', a: `a${k}`, b: `b${k}`, value: 1e-3 * (k + 1) }, { id: `R${k}`, kind: 'R', a: `b${k}`, b: '0', value: 2 }]).flat()] });
  const run = (opts) => {
    const st = net.stepper(1e-5, { cacheLimit: 4, eventCacheLimit: 4, ...opts }), x = net.x0(), out = new Float64Array(net.ny), sw = new Uint8Array(8), u = [10], trace = [], used = [];
    for (let n = 0; n < steps; n++) {
      if (n % 100 === 0) { st.setSlopeInputs(n % 200 ? [] : [0]); st.du[0] = n % 200 ? 0 : 0.5; }   // troca as matrizes de inclinação de topologias vivas
      for (let k = 0; k < 8; k++) sw[k] = (n * 37 >> k) & 1;
      if (n % 3 === 0) st.stepEvents(x, u, sw, [{ tau: 1e-5 * (0.1 + 0.8 * rnd()), switchIndex: n % 8, newState: 1 - sw[n % 8] }], out); else st.step(x, u, sw, out);
      trace.push(...x, ...out); used.push(st.simdUsed());
    }
    return { st, trace, used };
  };
  useJavaScriptKernels(); seed = 77; const js = run();
  await instrumented(async (log) => {
    let bytes = 0;
    for (let round = 0; round < 6; round++) {
      seed = 77; const r = run();
      same(r.trace, js.trace, `rodada ${round}`);
      assert.ok(log.alloc > 1500, String(log.alloc));
      assert.ok(log.live.size <= 1 + 3 * (4 + 4), `${log.live.size} blocos vivos`);
      assert.equal(r.st.simdUsed(), [...log.live.values()].reduce((a, b) => a + b, 0));
      r.st.dispose(); r.st.dispose();
      assert.equal(log.live.size, 0); assert.equal(log.alloc, log.free);
      if (round === 0) bytes = log.bytes(); else assert.equal(log.bytes(), bytes, 'a memória é reaproveitada entre simulações');
    }
    // depois de encerrado, o integrador continua, sem SIMD
    seed = 77; const r = run(); r.st.dispose(); const x = net.x0(), y = new Float64Array(net.ny); r.st.setSlopeInputs([]); r.st.step(x, [10], new Uint8Array(8).fill(1), y);
    assert.ok(y.every(Number.isFinite)); assert.equal(log.live.size, 0);
  });
});

test('sem memória no módulo ou acima do limite: a simulação segue sem SIMD, com o mesmo resultado', async () => {
  useJavaScriptKernels();
  const mode = { events: true, sampled: true, slopes: true, hook: 'all' }, js = simulate(3, {}, mode), direct = simulate(3, {}, { slopes: true });
  await instrumented(async (log) => {
    for (const simdBudget of [0, 200, 700, 1500, 4000, 20000]) {
      same(simulate(3, { simdBudget }, mode), js, `limite ${simdBudget}`);
      same(simulate(3, { simdBudget }, { slopes: true }), direct, `limite ${simdBudget}, sem eventos`);
    }
    log.fail = true;
    same(simulate(3, {}, mode), js, 'alocação recusada');
  });
});

test('memória linear esgotada de verdade: pack devolve 0, e a sessão continua', async () => {
  try {
    await simd();
    const s = activeKernels().network(3, 1, 4, Infinity), zero = { length: 0 };
    const big = activeKernels().network(30000, 9000, 4, Infinity);   // Ad e Bd pediriam cerca de 9 GB; os vetores da sessão cabem
    assert.ok(s && big); assert.equal(big.packState(zero, zero), 0);
    const C = Float64Array.from({ length: 12 }, rnd), D = Float64Array.from({ length: 8 }, rnd), x = [1, 2, 3], y = new Float64Array(4);
    s.outputs(s.packOutputs(C, D), x, [2], y);
    same(y, Float64Array.from({ length: 4 }, (_, i) => { let v = D[2 * i + 1]; v += D[2 * i] * 2; for (let j = 0; j < 3; j++) v += C[3 * i + j] * x[j]; return v; }), 'depois da falha');
    s.dispose(); big.dispose();
  } finally { useJavaScriptKernels(); }
});

test('motor: erro, interrupção e fim da simulação liberam a memória', async () => {
  const { simulateSteps } = await import('../assets/js/fastsim/engine.js');
  const dir = mkdtempSync(join(tmpdir(), 'eevl-simd-mem-')), loader = makeLoader(dir);
  try {
    await instrumented(async (log) => {
      const model = () => { const m = JSON.parse(readFileSync(new URL('experiments/fast-sim/examples/inverter-motor.json', root), 'utf8')); m.simulation.tStop = 0.002; m.scripts = { ...m.scripts, post: '' }; return m; };
      await runModel(model(), {}, { loader });
      assert.ok(log.alloc > 0); assert.equal(log.live.size, 0, 'fim');
      const abort = new AbortController(); let calls = 0;
      await assert.rejects(runModel(model(), {}, { loader, signal: abort.signal, onProgress: () => { if (++calls === 3) abort.abort(); } }));
      assert.equal(log.live.size, 0, 'interrupção');
    });
    assert.equal(typeof simulateSteps, 'function');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('início recusado por um diodo: um só gancho por trecho aceito, e o estado e as entradas são os do JavaScript', async () => {
  const net = createNetwork({ elements: [{ id: 'V', kind: 'V', a: 'p', b: '0', input: 0 }, { id: 'R', kind: 'R', a: 'p', b: 'q', value: 10 }, { id: 'D', kind: 'D', a: 'q', b: 'o', ron: 1e-2, roff: 1e6, vf: 0.7 }, { id: 'C', kind: 'C', a: 'o', b: '0', value: 1e-3 }] });
  const run = () => {
    const dt = 1e-4, st = net.stepper(dt, { maxSwitchIter: 10 }), x = net.x0(), u = [100], out = new Float64Array(net.ny), hooks = [];
    st.setSlopeInputs([0]); st.setSubStepHook((h, y0, y1) => hooks.push([h, ...y0, ...y1]), { allOutputs: true });
    const r = st.stepEvents(x, u, [], [], out, (tau) => { u[0] = 100 + 1000 * tau + 1e4 * tau * tau; });
    return { hooks, x: [...x], u, out: [...out], iterations: r.iterations, diode: [...st.diodeStates] };
  };
  try {
    useJavaScriptKernels(); const js = run();
    assert.equal(js.iterations, 2); assert.deepEqual(js.diode, [1]); assert.equal(js.hooks.length, 1);
    await simd(); assert.deepStrictEqual(run(), js);
  } finally { useJavaScriptKernels(); }
});
