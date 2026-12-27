// Memory ceiling of a compiled controller module (docs/C-CONTROLLER-ABI.md, "Segurança"). A module that declares no maximum can
// grow its memory without limit, and the C compiler of the EEVL (WCC) declares none. `limitMemory` rewrites the module's memory section
// so that the maximum is the ceiling (or the smaller maximum the module declares), without running it; the code section is untouched.
export const PAGE = 65536;
export const DEFAULT_MAX_MEMORY = 16 * 1024 * 1024;

function readLeb(b, at) {
  let value = 0, shift = 0;
  for (;;) {
    if (at >= b.length || shift > 28) throw new RangeError('bad LEB128');
    const x = b[at++]; value += (x & 0x7f) * 2 ** shift; shift += 7;
    if (!(x & 0x80)) return [value, at];
  }
}
function leb(n) { const out = []; do { let x = n & 0x7f; n = Math.floor(n / 128); if (n) x |= 0x80; out.push(x); } while (n); return out; }

/**
 * `bytes`: a .wasm binary. Returns {bytes, changed, minPages, maxPages} where `bytes` declares a maximum of at most `maxBytes`.
 * Throws RangeError('memory-min') when the module needs more memory at the start than the ceiling, and RangeError('memory-shape') for a
 * module with no memory, with more than one, a shared or 64-bit one, or a malformed binary.
 */
export function limitMemory(bytes, {maxBytes = DEFAULT_MAX_MEMORY} = {}) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ceiling = Math.floor(maxBytes / PAGE);
  if (!(ceiling >= 1)) throw new RangeError('memory-min');
  try {
    if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) throw new RangeError('memory-shape');
    let at = 8;
    while (at < bytes.length) {
      const start = at, id = bytes[at++]; let size; [size, at] = readLeb(bytes, at);
      if (id === 5) {
        const body = at; let p = body, count; [count, p] = readLeb(bytes, p);
        if (count !== 1) throw new RangeError('memory-shape');
        const flag = bytes[p++]; if (flag !== 0 && flag !== 1) throw new RangeError('memory-shape');
        let min, max = null; [min, p] = readLeb(bytes, p);
        if (flag === 1) [max, p] = readLeb(bytes, p);
        if (p !== body + size) throw new RangeError('memory-shape');
        if (min > ceiling) throw new RangeError('memory-min');
        const limit = max === null ? ceiling : Math.min(max, ceiling), changed = limit !== max;
        if (!changed) return {bytes, changed: false, minPages: min, maxPages: max};
        const content = [1, 1, ...leb(min), ...leb(limit)], header = [5, ...leb(content.length)];
        const out = new Uint8Array(start + header.length + content.length + (bytes.length - (body + size)));
        out.set(bytes.subarray(0, start)); out.set(header, start); out.set(content, start + header.length); out.set(bytes.subarray(body + size), start + header.length + content.length);
        return {bytes: out, changed: true, minPages: min, maxPages: limit};
      }
      at += size;
    }
  } catch (e) { if (e instanceof RangeError && /^memory-/.test(e.message)) throw e; throw new RangeError('memory-shape'); }
  throw new RangeError('memory-shape');   // no memory section: the module defines no memory of its own (it would have to import it)
}
