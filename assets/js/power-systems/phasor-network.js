/** Pure balanced positive-sequence RMS network, canonical per-unit quantities.
 * Current injection is positive INTO the network at a bus. Branch currents
 * are positive INTO the branch from their respective terminal. See docs/SEP-PHASOR.md.
 */
import * as c from '../core/complex.js';
import { czeros, cinv } from '../core/cmatrix.js';
import { requireReferenceIslands, solveFixedVoltages } from './nodal-linear.js';

const zero = () => c.make(0, 0);
const one = () => c.make(1, 0);
function complex(z, name) {
  if (!z || !Number.isFinite(z.re) || !Number.isFinite(z.im)) throw new TypeError('Invalid complex ' + name);
  return c.make(z.re, z.im);
}
function id(x, name) {
  if (typeof x !== 'string' || !x.length) throw new TypeError('Invalid ' + name);
  return x;
}
/** A series impedance z, total shunt admittance yShunt, and complex off-nominal
 * tap a on the from side (internal voltage Vfrom/a). All quantities in pu.
 */
export function branchAdmittance({ z, yShunt = zero(), tap = one() }) {
  const y = c.div(one(), complex(z, 'z'));
  const a = complex(tap, 'tap');
  const yh = c.scale(complex(yShunt, 'yShunt'), 0.5);
  const yy = c.add(y, yh);
  return {
    ff: c.div(c.div(yy, a), c.conj(a)),
    ft: c.div(c.scale(y, -1), c.conj(a)),
    tf: c.div(c.scale(y, -1), a),
    tt: yy
  };
}

/** Build a dense Ybus and terminal stamps; does not mutate input.
 * Buses: [{id, shunt?}]. Branches: [{id, from, to, z, yShunt?, tap?, enabled?}].
 * An open branch is excluded, including its shunt. Explicit bus shunts remain.
 */
export function buildYbus({ buses, branches }) {
  if (!Array.isArray(buses) || !buses.length || !Array.isArray(branches)) throw new TypeError('Invalid network');
  const index = new Map();
  const ids = buses.map((b, i) => {
    const key = id(b.id, 'bus id');
    if (index.has(key)) throw new RangeError('Duplicate bus: ' + key);
    index.set(key, i);
    return key;
  });
  const Y = czeros(ids.length, ids.length);
  const add = (i, j, value) => { Y[i][j] = c.add(Y[i][j], value); };
  buses.forEach((b, i) => add(i, i, complex(b.shunt ?? zero(), 'bus shunt')));
  const seen = new Set(), stamps = [];
  for (const b of branches) {
    const key = id(b.id, 'branch id');
    if (seen.has(key)) throw new RangeError('Duplicate branch: ' + key);
    seen.add(key);
    const f = index.get(b.from), t = index.get(b.to);
    if (f === undefined || t === undefined || f === t) throw new RangeError('Invalid branch terminals: ' + key);
    if (b.enabled !== undefined && typeof b.enabled !== 'boolean') throw new TypeError('Invalid enabled: ' + key);
    const stamp = branchAdmittance(b);
    if (b.enabled === false) continue;
    add(f, f, stamp.ff); add(f, t, stamp.ft); add(t, f, stamp.tf); add(t, t, stamp.tt);
    stamps.push({ id: key, f, t, ...stamp });
  }
  return { ids, index, Y, stamps };
}

/** Solve YV = I with fixed complex bus voltages and other bus injections.
 * Fixed voltages establish the energized islands; multiple fixed voltages
 * are allowed, and every connected island must have at least one.
 * This is a linear current-injection solve, NOT AC power flow (PQ/PV).
 */
export function solvePhasorNetwork(network, { voltages, injections = new Map(), solverOptions } = {}) {
  if (!(voltages instanceof Map) || !(injections instanceof Map)) throw new TypeError('Expected voltage and injection Maps');
  const { ids, index, Y, stamps } = buildYbus(network);
  for (const key of [...voltages.keys(), ...injections.keys()]) {
    if (!index.has(key)) throw new RangeError('Unknown bus: ' + key);
  }
  const voltage = ids.map(k => voltages.has(k) ? complex(voltages.get(k), 'voltage ' + k) : null);
  const I = ids.map(k => injections.has(k) ? complex(injections.get(k), 'injection ' + k) : zero());
  requireReferenceIslands(ids, stamps, ids.flatMap((k,i)=>voltages.has(k)?[i]:[]));
  const { V, net:netInjection, residual } = solveFixedVoltages(Y, voltage, I, solverOptions);
  const power = (v, i) => c.mul(v, c.conj(i));
  return {
    buses: ids.map((key, i) => ({
      id: key, voltage: V[i], netInjection: netInjection[i],
      referenceInjection: voltages.has(key) ? c.sub(netInjection[i], I[i]) : null,
      power: power(V[i], netInjection[i])
    })),
    branches: stamps.map(({ id, f, t, ff, ft, tf, tt }) => {
      const fromCurrent = c.add(c.mul(ff, V[f]), c.mul(ft, V[t]));
      const toCurrent = c.add(c.mul(tf, V[f]), c.mul(tt, V[t]));
      const fromPower = power(V[f], fromCurrent), toPower = power(V[t], toCurrent);
      return { id, fromCurrent, toCurrent, fromPower, toPower, loss: c.add(fromPower, toPower) };
    }),
    residual
  };
}

/** Network solver that builds and inverts the free-bus block once per network state and reuses it while the state repeats (switches, faults, taps, shunts, relays:
 * each distinct state is one cache entry). The solution is the same linear solve as solvePhasorNetwork: V_free = Yff⁻¹ (I_free − Yfk V_known).
 * `extra` (Map bus → complex) is a shunt admittance that changes at every call (ZIP loads follow the voltage): it is taken as a diagonal correction D of the
 * factored matrix and solved by the chord iteration x ← Z(rhs − D x), which converges fast while D is small; when it does not, the entry is refactored with the
 * current `extra` as its reference. The result has the shape of solvePhasorNetwork. */
// 1 enabled (true or absent), 0 open, -1 invalid: an invalid value must neither hit the cache nor look like a valid state (buildYbus rejects it)
const enabledKey = (b) => (b.enabled === undefined || b.enabled === true ? 1 : b.enabled === false ? 0 : -1);
const ZERO = Object.freeze({ re: 0, im: 0 }), ONE = Object.freeze({ re: 1, im: 0 });
export function createNetworkSolver({ cacheLimit = 256 } = {}) {
  if (!Number.isInteger(cacheLimit) || cacheLimit < 1) throw new RangeError('Invalid cacheLimit: expected a positive integer');
  // same scheme as the FastSim network (fastsim/network.js): one entry per network state, hit/miss counters in stats()
  let last = null;
  const maxEntries = Math.max(1, cacheLimit), cache = new Map(), st = { cacheHits: 0, cacheMisses: 0, buildMs: 0, refactors: 0 };
  const num = (x) => (x === 0 ? 0 : x);   // -0 and 0 give the same key
  const signature = (network, known) => {
    const parts = [known];   // JSON below: ids may hold any character, so the key is a structure, not a joined string
    for (const b of network.buses) { const s = b.shunt ?? zero(); parts.push(b.id, num(s.re), num(s.im)); }
    for (const b of network.branches) {
      const y = b.yShunt ?? zero(), t = b.tap ?? one();
      parts.push(b.id, b.from, b.to, enabledKey(b), num(b.z.re), num(b.z.im), num(y.re), num(y.im), num(t.re), num(t.im));
    }
    return JSON.stringify(parts);
  };
  const build = (network, known, extra) => {
    const withExtra = extra && extra.size ? { buses: network.buses.map(b => extra.has(b.id) ? { ...b, shunt: c.add(complex(b.shunt ?? zero(), 'bus shunt'), extra.get(b.id)) } : b), branches: network.branches } : network;
    const { ids, index, Y, stamps } = buildYbus(withExtra);
    const knownSet = new Set(known), n = ids.length;
    const isKnown = ids.map(k => knownSet.has(k));
    requireReferenceIslands(ids, stamps, ids.flatMap((k, i) => isKnown[i] ? [i] : []));
    const free = [], kn = [];
    ids.forEach((_, i) => (isKnown[i] ? kn : free).push(i));
    const nf = free.length;
    const Zc = nf ? cinv(free.map(i => free.map(j => Y[i][j]))) : [];
    const Zre = new Float64Array(nf * nf), Zim = new Float64Array(nf * nf);
    for (let i = 0; i < nf; i++) for (let j = 0; j < nf; j++) { Zre[i * nf + j] = Zc[i][j].re; Zim[i * nf + j] = Zc[i][j].im; }
    const Yre = new Float64Array(n * n), Yim = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { Yre[i * n + j] = Y[i][j].re; Yim[i * n + j] = Y[i][j].im; }
    const ref = new Map(); if (extra) for (const [k, v] of extra) ref.set(k, c.make(v.re, v.im));
    return { ids, index, stamps, free, kn, n, nf, Zre, Zim, Yre, Yim, ref, x: null, snap: snapshot(network, known) };
  };
  // allocation-free test that the network is the one an entry was built for: the same buses, branches, values and fixed-voltage buses (the string key is only built on a miss)
  const snapshot = (network, known) => {
    const nums = [], names = [], knownSet = new Set(known);
    for (const b of network.buses) { const s = b.shunt ?? zero(); names.push(b.id); nums.push(knownSet.has(b.id) ? 1 : 0, s.re, s.im); }
    for (const b of network.branches) { const y = b.yShunt ?? zero(), t = b.tap ?? one(); names.push(b.id, b.from, b.to); nums.push(enabledKey(b), b.z.re, b.z.im, y.re, y.im, t.re, t.im); }
    return { names, nums: Float64Array.from(nums), nb: network.buses.length, nbr: network.branches.length };
  };
  const matches = (e, network, voltages) => {
    const { names, nums, nb, nbr } = e.snap;
    if (network.buses.length !== nb || network.branches.length !== nbr) return false;
    let a = 0, k = 0;
    for (const b of network.buses) {
      const s = b.shunt ?? ZERO;
      if (names[a++] !== b.id || nums[k++] !== (voltages.has(b.id) ? 1 : 0) || nums[k++] !== s.re || nums[k++] !== s.im) return false;
    }
    for (const b of network.branches) {
      const y = b.yShunt ?? ZERO, t = b.tap ?? ONE;
      if (names[a++] !== b.id || names[a++] !== b.from || names[a++] !== b.to || nums[k++] !== enabledKey(b) || nums[k++] !== b.z.re || nums[k++] !== b.z.im
        || nums[k++] !== y.re || nums[k++] !== y.im || nums[k++] !== t.re || nums[k++] !== t.im) return false;
    }
    return true;
  };
  const solve = (network, { voltages, injections = new Map(), extra = null } = {}) => {
    if (!(voltages instanceof Map) || !(injections instanceof Map)) throw new TypeError('Expected voltage and injection Maps');
    let e = last && matches(last, network, voltages) ? last : null;
    if (e) st.cacheHits++;
    else {
      const known = [];
      for (const b of network.buses) if (voltages.has(b.id)) known.push(b.id);
      const sig = signature(network, known);
      e = cache.get(sig);
      if (e) { st.cacheHits++; cache.delete(sig); cache.set(sig, e); }
      else {
        st.cacheMisses++; const t0 = performance.now();
        e = build(network, known, extra); st.buildMs += performance.now() - t0;
        e.sig = sig; cache.set(sig, e);
        if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
      }
    }
    last = e;
    for (const key of voltages.keys()) if (!e.index.has(key)) throw new RangeError('Unknown bus: ' + key);
    for (const key of injections.keys()) if (!e.index.has(key)) throw new RangeError('Unknown bus: ' + key);
    const { ids, free, kn, n, nf } = e;
    const Vre = new Float64Array(n), Vim = new Float64Array(n), Ire = new Float64Array(n), Iim = new Float64Array(n), Dre = new Float64Array(n), Dim = new Float64Array(n);
    ids.forEach((k, i) => {
      if (voltages.has(k)) { const v = complex(voltages.get(k), 'voltage ' + k); Vre[i] = v.re; Vim[i] = v.im; }
      if (injections.has(k)) { const v = complex(injections.get(k), 'injection ' + k); Ire[i] = v.re; Iim[i] = v.im; }
    });
    const refAt = (k) => e.ref.get(k);
    let dMax = 0;
    ids.forEach((k, i) => {
      const cur = extra?.get(k), r = refAt(k);
      if (cur || r) { const a = cur ?? zero(), b = r ?? zero(); Dre[i] = a.re - b.re; Dim[i] = a.im - b.im; dMax = Math.max(dMax, Math.abs(Dre[i]) + Math.abs(Dim[i])); }
    });
    // right-hand side of the free buses: I − Yfk Vk (Yre/Yim hold the reference matrix)
    const Rre = new Float64Array(nf), Rim = new Float64Array(nf);
    const rhs = () => {
      for (let a = 0; a < nf; a++) {
        const i = free[a]; let sr = Ire[i], si = Iim[i];
        for (const j of kn) { const yr = e.Yre[i * n + j], yi = e.Yim[i * n + j]; sr -= yr * Vre[j] - yi * Vim[j]; si -= yr * Vim[j] + yi * Vre[j]; }
        Rre[a] = sr; Rim[a] = si;
      }
    };
    rhs();
    const xr = new Float64Array(nf), xi = new Float64Array(nf), tr = new Float64Array(nf), ti = new Float64Array(nf);
    if (e.x && dMax > 0) { xr.set(e.x.re); xi.set(e.x.im); }
    let converged = false;
    for (let it = 0; it < 30; it++) {
      for (let a = 0; a < nf; a++) { const i = free[a]; tr[a] = Rre[a] - (Dre[i] * xr[a] - Dim[i] * xi[a]); ti[a] = Rim[a] - (Dre[i] * xi[a] + Dim[i] * xr[a]); }
      let change = 0;
      for (let a = 0; a < nf; a++) {
        let sr = 0, si = 0; const row = a * nf;
        for (let b = 0; b < nf; b++) { const zr = e.Zre[row + b], zi = e.Zim[row + b]; sr += zr * tr[b] - zi * ti[b]; si += zr * ti[b] + zi * tr[b]; }
        change = Math.max(change, Math.abs(sr - xr[a]) + Math.abs(si - xi[a]));
        xr[a] = sr; xi[a] = si;
      }
      if (dMax === 0 || change < 1e-15) { converged = true; break; }
    }
    if (!converged) {   // the correction is too large for this reference: refactor around the current extra and solve exactly
      st.refactors++; const t1 = performance.now();
      const known = []; for (const b of network.buses) if (voltages.has(b.id)) known.push(b.id);
      const fresh = build(network, known, extra); st.buildMs += performance.now() - t1;
      fresh.sig = e.sig; cache.set(e.sig, fresh); last = fresh;
      return solve(network, { voltages, injections, extra });
    }
    e.x = { re: xr.slice(), im: xi.slice() };
    free.forEach((i, a) => { Vre[i] = xr[a]; Vim[i] = xi[a]; });
    const V = ids.map((_, i) => c.make(Vre[i], Vim[i]));
    const net = ids.map((_, i) => {
      let sr = Dre[i] * Vre[i] - Dim[i] * Vim[i], si = Dre[i] * Vim[i] + Dim[i] * Vre[i];
      for (let j = 0; j < n; j++) { const yr = e.Yre[i * n + j], yi = e.Yim[i * n + j]; sr += yr * Vre[j] - yi * Vim[j]; si += yr * Vim[j] + yi * Vre[j]; }
      return c.make(sr, si);
    });
    const I = ids.map((_, i) => c.make(Ire[i], Iim[i]));
    const residual = free.reduce((r, i) => Math.max(r, c.abs(c.sub(net[i], I[i]))), 0);
    const power = (v, i) => c.mul(v, c.conj(i));
    return {
      buses: ids.map((key, i) => ({ id: key, voltage: V[i], netInjection: net[i], referenceInjection: voltages.has(key) ? c.sub(net[i], I[i]) : null, power: power(V[i], net[i]) })),
      branches: e.stamps.map(({ id, f, t, ff, ft, tf, tt }) => {
        const fromCurrent = c.add(c.mul(ff, V[f]), c.mul(ft, V[t]));
        const toCurrent = c.add(c.mul(tf, V[f]), c.mul(tt, V[t]));
        const fromPower = power(V[f], fromCurrent), toPower = power(V[t], toCurrent);
        return { id, fromCurrent, toCurrent, fromPower, toPower, loss: c.add(fromPower, toPower) };
      }),
      residual
    };
  };
  return { solve, stats: () => ({ topologies: cache.size, ...st }), clear: () => { cache.clear(); last = null; } };
}
