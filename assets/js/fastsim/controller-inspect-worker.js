// Worker that inspects and compares compiled controller modules away from the page (compiling Wasm needs a Worker under the page CSP, and a
// module over 4 KB cannot be compiled synchronously on the main thread). Messages: {id, payload: {op: 'describe', bytes} | {op: 'compare', a, b, steps?}}
// -> {id, type: 'result', result} | {id, type: 'error', message, code}. `describe` answers {ok, descriptor, hash, size} or {ok: false, code, message}.
import {describeController, compareControllers, ControllerError} from './c-controller.js';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
self.onmessage = async ({data}) => {
  const {id, payload} = data ?? {};
  try {
    if (payload.op === 'describe') {
      const bytes = new Uint8Array(payload.bytes);
      let result;
      try { result = {ok: true, descriptor: describeController(bytes), size: bytes.length, hash: self.crypto?.subtle ? hex(await self.crypto.subtle.digest('SHA-256', bytes)) : ''}; }
      catch (e) { if (!(e instanceof ControllerError)) throw e; result = {ok: false, code: e.code, message: e.message, size: bytes.length}; }
      self.postMessage({id, type: 'result', result});
    } else if (payload.op === 'compare') {
      self.postMessage({id, type: 'result', result: compareControllers(new Uint8Array(payload.a), new Uint8Array(payload.b), {steps: payload.steps})});
    } else throw new Error('unknown operation');
  } catch (e) { self.postMessage({id, type: 'error', message: String(e?.message ?? e), code: e?.code}); }
};
