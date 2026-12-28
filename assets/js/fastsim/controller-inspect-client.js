// Page side of controller-inspect-worker.js: inspects (describe) and compares compiled controller modules in a fresh Worker per task.
import {createWorkerTaskManager} from '../workers/task-manager.js';

export function createControllerInspector({timeoutMs = 20000} = {}) {
  const manager = createWorkerTaskManager({
    timeoutMs,
    createWorker: () => new Worker(new URL('./controller-inspect-worker.js', import.meta.url), {type: 'module'}),
    decode: (data, id) => data?.id !== id ? null : data.type === 'result' ? {type: 'result', result: data.result} : data.type === 'error' ? {type: 'error', error: Object.assign(new Error(data.message), {code: data.code})} : null,
  });
  return {
    /** -> {ok: true, descriptor, size, hash} | {ok: false, code, message, size} */
    describe: (bytes, options) => manager.submit({op: 'describe', bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)}, options),
    /** -> the report of compareControllers (same inputs, bit by bit). */
    compare: (a, b, steps, options) => manager.submit({op: 'compare', a: a.slice().buffer, b: b.slice().buffer, steps}, options),
    dispose: manager.dispose,
  };
}
