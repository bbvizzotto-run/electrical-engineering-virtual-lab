import { createWorkerTaskManager } from '../../workers/task-manager.js';
import { PARFOR_LIMITS, readPlan, inputBytes, parforError, validateParforWorkers, resultWidths, readEvlmPayload } from './parfor-data.js';

// Host-side ownership makes Stop/dispose terminate all calculation Workers explicitly.
/** How many Workers may run at once: the threads of the device minus one, which stays with the operating system. */
export const parallelThreads = (threads = globalThis.navigator?.hardwareConcurrency) => Math.max(1, (Number.isSafeInteger(threads) && threads > 0 ? threads : 2) - 1);
export function createParforExecutor({ createWorker, workers = PARFOR_LIMITS.workers, threads } = {}) {
  validateParforWorkers(workers);
  // uma região que simula (.evlm na iteração) tem prazo maior por bloco, em Workers próprios
  // `plan.tolerant` (particleswarm, uma região por iteração da busca) mantém os Workers entre regiões, até release()
  const pools = { plain: [], waits: [], plainKept: [], waitsKept: [] };
  const createLane = (timeoutMs, reuse) => createWorkerTaskManager({ createWorker, maxQueue: 0, timeoutMs, reuse,
    encode: (payload, id) => ({ type: 'parfor-task', id, ...payload }),
    decode(data, id) {
      if (data?.type !== 'parfor-task-result' || data.id !== id) return null;
      if (data.error) return { type: 'error', error: Object.assign(parforError(data.error.message || 'iteration failed'), data.error) };
      if (!(data.values instanceof Float64Array)) throw parforError('invalid chunk');
      return { type: 'result', result: data.values };
    },
  });
  let busy = false, disposed = false;
  return {
    async run({ text, bounds, inputs, lang, widths: requestedWidths, workers: requestedWorkers = workers, evlm }, { onReduced } = {}) {
      if (disposed) throw parforError('parallel executor disposed');
      if (busy) throw parforError('parallel region already active');
      validateParforWorkers(requestedWorkers);
      const plan = readPlan(text), count = bounds[2] - bounds[0] + 1, files = readEvlmPayload(evlm);
      const widths=resultWidths(plan,requestedWidths), stride=widths.reduce((a,b)=>a+b,0);
      if (!Number.isSafeInteger(count) || count < 0 || count > PARFOR_LIMITS.iterations || bounds[1] !== 1 || bounds[0] < 1 ||
          inputs.length !== plan.inputs.length || inputs.reduce((sum, value) => sum + inputBytes(value), 0) + count * stride * 8 + files.bytes > PARFOR_LIMITS.bytes) throw parforError('invalid parallel request');
      const waits = plan.waits === true, keep = plan.tolerant === true, lanes = pools[`${waits ? 'waits' : 'plain'}${keep ? 'Kept' : ''}`];
      busy = true;
      try {
        // `workers` is a maximum: the work is split into that many blocks, but only threads-1 Workers run at once; the other blocks follow, in series, as these end
        const activeWorkers = Math.min(requestedWorkers, count), used = Math.min(activeWorkers, parallelThreads(threads)), chunks = [], tails = [];
        if (used < activeWorkers) onReduced?.({ requested: requestedWorkers, used, blocks: activeWorkers });
        for (let block = 0; block < activeWorkers; block++) {
          const lane = block % used;
          const start = bounds[0] + Math.floor(block * count / activeWorkers);
          const end = bounds[0] + Math.floor((block + 1) * count / activeWorkers) - 1;
          if (!lanes[lane]) lanes[lane] = createLane(waits ? PARFOR_LIMITS.waitsTimeoutMs : PARFOR_LIMITS.timeoutMs, keep);
          const run = () => lanes[lane].submit({ text, start, end, inputs, lang, widths, ...(evlm ? { evlm } : {}) }).then(values => {
            if (values.length !== (end - start + 1) * stride) throw parforError('chunk size');
            return values;
          });
          chunks.push(tails[lane] = tails[lane] ? tails[lane].then(run) : run());
        }
        const result = new Float64Array(count * stride); let offset = 0;
        for (const values of await Promise.all(chunks)) { result.set(values, offset); offset += values.length; }
        return result;
      } catch (error) {
        lanes.forEach(lane => lane.cancelAll());
        throw waits && error?.code === 'timeout' ? parforError('Worker task timed out after 10 minutes') : error;
      }
      finally { busy = false; }
    },
    /** Encerra os Workers mantidos entre regiões (fim da execução do script). */
    release() { [...pools.plainKept, ...pools.waitsKept].forEach(lane => lane.release()); },
    dispose() { disposed = true; Object.values(pools).flat().forEach(lane => lane.dispose()); },
  };
}
