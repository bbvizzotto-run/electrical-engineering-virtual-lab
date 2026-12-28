// EEVL Scripts · o que o código de um script não pode alcançar no Worker em que roda. Usado por runtime-worker.js e pelo motor que vai
// dentro de uma aula do Lecture (assets/js/lecture/script-worker.js). Quem chama guarda antes o que ainda vai usar, como `postMessage`.

/** Substitui capacidades de rede/armazenamento/threads por versões que lançam erro. */
export function neutralize() {
  const status = {};
  const off = (name) => function () { throw new Error(`capacidade desativada pelo runtime: ${name}`); };
  const offObject = (name) => new Proxy({}, { get() { throw new Error(`capacidade desativada pelo runtime: ${name}`); } });
  const plan = {
    fetch: off('fetch'),
    XMLHttpRequest: off('XMLHttpRequest'),
    WebSocket: off('WebSocket'),
    EventSource: off('EventSource'),
    importScripts: off('importScripts'),
    indexedDB: offObject('indexedDB'),
    caches: offObject('caches'),
    BroadcastChannel: off('BroadcastChannel'),
    Worker: off('Worker'),
    SharedWorker: off('SharedWorker'),
    postMessage: off('postMessage'),
    // Revisão de segurança da fase 3: outras capacidades alcançáveis num Worker.
    WebTransport: off('WebTransport'),
    WebSocketStream: off('WebSocketStream'),
    FileReaderSync: off('FileReaderSync'),
    WebAssembly: offObject('WebAssembly'),
    MessageChannel: off('MessageChannel'), // o condutor guardou a sua cópia antes (makeChannel)
  };
  for (const [name, value] of Object.entries(plan)) {
    try {
      Object.defineProperty(globalThis, name, { value, writable: false, configurable: false });
      status[name] = 'neutralizado';
    } catch {
      try { globalThis[name] = value; status[name] = 'neutralizado (atribuição)'; } catch (e2) { status[name] = `FALHOU: ${e2.name}`; }
    }
  }
  // navigator.storage (OPFS), navigator.locks e navigator.gpu
  for (const prop of ['storage', 'locks', 'gpu']) {
    try {
      if (typeof navigator !== 'undefined' && prop in navigator) {
        Object.defineProperty(navigator, prop, { value: offObject(`navigator.${prop}`), writable: false, configurable: false });
        status[`navigator.${prop}`] = 'neutralizado';
      }
    } catch (e) { status[`navigator.${prop}`] = `FALHOU: ${e.name}`; }
  }
  return status;
}
