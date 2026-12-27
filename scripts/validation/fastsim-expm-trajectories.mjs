#!/usr/bin/env node
/**
 * Trajetórias do FastSim com três exponenciais na discretização, para conferir as referências de `data/reference-examples.json` (docs/validation/fastsim-expm.md):
 *   antiga      `assets/js` do commit anterior a `expmTaylor` (git archive): duas exponenciais com Padé(6)
 *   nova        a árvore atual, com `expmTaylor`
 *   referência  a árvore atual com a exponencial em aritmética dupla-dupla (cerca de 32 dígitos), escrita aqui, sem código do núcleo
 *   perturbada  a referência com cada elemento multiplicado por 1 ± 2^-52 (sinal sorteado): o desvio que um só arredondamento já causa no modelo
 * Todas no JavaScript, com o mesmo modelo, passo e grade de gravação. Desvio de um sinal: RMS(sinal − referência) / RMS(referência), no mesmo instante, sem alinhar eventos.
 * Se o RMS da referência não passa de ZERO (1e-9, na unidade do sinal), o desvio relativo não tem sentido: o absoluto é registrado à parte.
 *
 * Com vários `--dt` (fatores do passo do modelo, do maior para o menor), também mede o erro do próprio passo.
 *
 * node scripts/validation/fastsim-expm-trajectories.mjs [--old <commit>] [--seeds 3] [--dt 1,0.5] [--json arquivo] [exemplos...]
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), EX = join(ROOT, 'experiments/fast-sim/examples');
const args = process.argv.slice(2), opt = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args.splice(i, 2)[1]; };
const OLD = opt('--old', '77e72ec'), SEEDS = Number(opt('--seeds', '3')), DTS = opt('--dt', '1').split(',').map(Number), JSON_OUT = opt('--json', null);
const EXAMPLES = args.length ? args : ['inverter-motor.json', 'rectifier-12-pulse.json', 'motor-afundamento-emt.evlm'];

/* Aritmética dupla-dupla (Dekker, Knuth) e exponencial por Taylor com ‖X‖ ≤ 1/4 e quadraturas, toda em dupla-dupla. */
const SPLIT = 134217729;
export function expmReference(A) {
  const n = A.length, nn = n * n, norm = Math.max(...A.map((r) => r.reduce((s, v) => s + Math.abs(v), 0)));
  const s = norm > 0 ? Math.max(0, Math.ceil(Math.log2(norm)) + 2) : 0, scale = 2 ** -s;
  const mat = () => ({ h: new Float64Array(nn), l: new Float64Array(nn) });
  const X = mat(); A.forEach((r, i) => r.forEach((v, j) => { X.h[i * n + j] = v * scale; }));   // potência de 2: exato
  const mul = (P, Q, R) => {
    R.h.fill(0); R.l.fill(0);
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      const ah = P.h[i * n + k], al = P.l[i * n + k]; if (ah === 0 && al === 0) continue;
      let t = SPLIT * ah; const a1 = t - (t - ah), a2 = ah - a1;
      for (let j = 0; j < n; j++) {
        const bh = Q.h[k * n + j], bl = Q.l[k * n + j], o = i * n + j;
        t = SPLIT * bh; const b1 = t - (t - bh), b2 = bh - b1, p = ah * bh, e = ((a1 * b1 - p) + a1 * b2 + a2 * b1) + a2 * b2 + (ah * bl + al * bh);
        const rh = R.h[o], q = rh + p, v = q - rh, f = (rh - (q - v)) + (p - v) + R.l[o] + e;
        R.h[o] = q + f; R.l[o] = f - (R.h[o] - q);
      }
    }
    return R;
  };
  const divide = (P, d) => { for (let i = 0; i < nn; i++) {   // d inteiro pequeno
    const h = P.h[i] / d, p = h * d; let t = SPLIT * h; const h1 = t - (t - h), h2 = h - h1, e = h1 * d - p + h2 * d, l = ((P.h[i] - p) - e + P.l[i]) / d;
    P.h[i] = h + l; P.l[i] = l - (P.h[i] - h); } };
  const add = (P, Q) => { for (let i = 0; i < nn; i++) { const a = P.h[i], b = Q.h[i], q = a + b, v = q - a, f = (a - (q - v)) + (b - v) + P.l[i] + Q.l[i]; P.h[i] = q + f; P.l[i] = f - (P.h[i] - q); } };
  let E = mat(), T = mat(), W = mat(); for (let i = 0; i < n; i++) { E.h[i * n + i] = 1; T.h[i * n + i] = 1; }
  for (let k = 1; k <= 24; k++) { mul(T, X, W); [T, W] = [W, T]; divide(T, k); add(E, T); }   // resto < 0,25^25/25! ≈ 6e-41
  for (let k = 0; k < s; k++) { mul(E, E, W); [E, W] = [W, E]; }
  return A.map((_, i) => Array.from(E.h.subarray(i * n, i * n + n)));
}

export const ZERO = 1e-9;
const finite = (v, what) => { for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i])) throw new Error(`${what}: valor não finito no ponto ${i}`); };
/** A mesma grade de tempo, a menos do arredondamento de k·dt (passos diferentes chegam ao mesmo instante por produtos diferentes). */
function sameGrid(a, b, what) {
  if (a.length !== b.length) throw new Error(`grades de tempo com ${a.length} e ${b.length} pontos (${what})`);
  finite(a, 'tempo'); finite(b, 'tempo');
  const tolerance = 1e-12 * Math.max(Math.abs(b.at(-1) ?? 0), Number.MIN_VALUE);
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > tolerance) throw new Error(`grades de tempo diferentes no ponto ${i}: ${a[i]} e ${b[i]} s (${what})`);
}
/**
 * Maior desvio entre duas gravações `{t, sig: {nome: valores}, times: {nome: instantes}}` (`times`: só os sinais discretos, com grade própria); `b` é a referência. As contas são feitas em sinais divididos pelo maior módulo dos dois, para não transbordar.
 * @returns {{max:number, name:string, absolute:{max:number, name:string}}} relativo, e absoluto dos sinais de referência quase nula
 * @throws se as grades de tempo ou os sinais diferem, ou se há valor não finito
 */
export function deviation(a, b) {
  sameGrid(a.t, b.t, 'comum');
  const extra = Object.keys(a.sig).find((k) => !(k in b.sig)); if (extra !== undefined) throw new Error(`sinal ${extra}: ausente na referência`);
  const relative = { max: 0, name: '' }, absolute = { max: 0, name: '' };
  for (const [k, v] of Object.entries(b.sig)) {
    const u = a.sig[k]; const ta = a.times?.[k], tb = b.times?.[k];
    if (!u || u.length !== v.length || v.length !== (tb ?? b.t).length || !ta !== !tb) throw new Error(`sinal ${k}: gravação diferente`);
    if (tb) sameGrid(ta, tb, k);
    finite(u, `sinal ${k}`); finite(v, `sinal ${k}`);
    let peak = 0; for (let i = 0; i < v.length; i++) peak = Math.max(peak, Math.abs(u[i]), Math.abs(v[i]));
    if (peak === 0) continue;
    let size = 0, d = 0; for (let i = 0; i < v.length; i++) { const p = u[i] / peak, q = v[i] / peak; size += q * q; d += (p - q) ** 2; }
    size = Math.sqrt(size / v.length); d = Math.sqrt(d / v.length);
    const near0 = size * peak <= ZERO, value = near0 ? d * peak : d / size, best = near0 ? absolute : relative;
    if (!Number.isFinite(value)) throw new Error(`sinal ${k}: desvio não finito`);
    if (value > best.max) { best.max = value; best.name = k; }
  }
  return { ...relative, absolute };
}

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), 'eevl-expm-'));
  try {
    const tree = (name) => { const d = join(tmp, name); mkdirSync(d); cpSync(join(ROOT, 'package.json'), join(d, 'package.json')); return d; };
    const old = tree('old'), now = tree('new'), ref = tree('ref');
    execFileSync('tar', ['-x', '-C', old], { input: execFileSync('git', ['archive', OLD, 'assets/js', 'assets/vendor'], { cwd: ROOT, maxBuffer: 1 << 30 }) });
    for (const d of [now, ref]) for (const p of ['assets/js', 'assets/vendor']) cpSync(join(ROOT, p), join(d, p), { recursive: true });
    const control = join(ref, 'assets/js/core/control.js'), src = readFileSync(control, 'utf8'), call = 'const E = expmTaylor(M),';
    if (src.split(call).length !== 2) throw new Error('c2dWithSlope mudou: atualize este script');
    writeFileSync(control, src.replace(call, 'const E = globalThis.__expmReference(M),'));

    let calls = 0, noise = null;
    globalThis.__expmReference = (M) => { calls++; const E = expmReference(M); return noise ? E.map((r) => r.map((v) => v * (1 + (noise() < 0.5 ? -1 : 1) * 2 ** -52))) : E; };
    const random = (seed) => { let q = seed * 7919 + 1; return () => { q = (Math.imul(q, 1103515245) + 12345) >>> 0; return q / 2 ** 32; }; };
    const { makeLoader } = await import(pathToFileURL(join(ROOT, 'tests/helpers/harness.mjs')));
    let loads = 0;
    const simulate = async (dir, file, factor) => {
      const { runModel } = await import(pathToFileURL(join(dir, 'assets/js/fastsim/runner.js'))), { runEvlm } = await import(pathToFileURL(join(dir, 'assets/js/evlm/run.js')));
      const out = join(tmp, `l${loads++}`); mkdirSync(out);
      const loader = makeLoader(out), text = readFileSync(join(EX, file), 'utf8');
      let r;
      const run = async (m, p) => {
        const s = m.simulation, dt = Number(s.dt); if (!(dt > 0)) throw new Error('dt não numérico');
        const scaled = (name) => Math.round((Number(s[name]) || 1) / factor);   // mesma grade de gravação e mesmos períodos mecânico e térmico
        m.simulation = { ...s, dt: dt * factor, decimation: scaled('decimation'), ...('mechDecimation' in s ? { mechDecimation: scaled('mechDecimation') } : {}), ...('thermalDecimation' in s ? { thermalDecimation: scaled('thermalDecimation') } : {}) };
        r = await runModel(m, p, { loader }); return r;
      };
      if (file.endsWith('.json')) await run(JSON.parse(text), {}); else { const e = await runEvlm(text, { run }); if (!r) throw new Error(JSON.stringify(e.problems)); }
      const sig = {}, times = {};
      for (const [k, v] of Object.entries(r.signals)) (Array.isArray(v) ? v : [v]).forEach((a, i) => { if (!ArrayBuffer.isView(a)) return; const name = Array.isArray(v) ? `${k}(${i + 1})` : k; sig[name] = a; if (r.times?.[k]) times[name] = r.times[k]; });
      return { t: r.t, sig, times };
    };
    const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
    const describe = (d) => `${d.max.toExponential(2)}  (${d.name})${d.absolute.max ? `; sinais quase nulos, absoluto ${d.absolute.max.toExponential(2)}  (${d.absolute.name})` : ''}`;
    const results = [];
    for (const file of EXAMPLES) { const references = []; for (const factor of DTS) {
      const reference = await simulate(ref, file, factor), used = calls, before = await simulate(old, file, factor), after = await simulate(now, file, factor), noisy = [];
      for (let k = 1; k <= SEEDS; k++) { noise = random(k); noisy.push(await simulate(ref, file, factor)); noise = null; }
      calls = 0;
      const runs = { antiga: before, nova: after, ...Object.fromEntries(noisy.map((r, i) => [`perturbada ${i + 1}`, r])) };
      references.push(reference);
      const row = { file, factor, exponentials: used, deviations: Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, deviation(r, reference)])), signals: {} };
      const tail = (a) => a.subarray(Math.floor(a.length / 2));
      for (const k of Object.keys(reference.sig)) row.signals[k] = Object.fromEntries(Object.entries({ referência: reference, ...runs }).map(([n, r]) => { const a = r.sig[k], h = tail(a); return [n, { final: a.at(-1), mean: h.reduce((s, v) => s + v, 0) / h.length, rms: rms(h) }]; }));
      results.push(row);
      console.log(`\n${file}, dt × ${factor} (${used} exponenciais na referência)`);
      for (const [k, d] of Object.entries(row.deviations)) console.log(`  ${k.padEnd(13)} ${describe(d)}`);
    }
    for (let i = 0; i + 1 < DTS.length; i++) {   // erro do passo, só com a referência: contra o menor passo
      const d = deviation(references[i], references.at(-1)); results.push({ file, factor: DTS[i], finest: DTS.at(-1), stepDeviation: d });
      console.log(`  passo × ${DTS[i]} contra × ${DTS.at(-1)}, exponencial de referência: ${describe(d)}`);
    } }
    if (JSON_OUT) writeFileSync(JSON_OUT, `${JSON.stringify({ old: OLD, node: process.version, results }, null, 1)}\n`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
