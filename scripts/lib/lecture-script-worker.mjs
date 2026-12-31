// Development only: the engine of the scripts of a lesson, in Node. In the browser it is a Worker: see assets/js/lecture/script-run.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const LECTURE_ENGINE = JSON.parse(readFileSync(new URL('../../data/lecture-script-engine.json', import.meta.url), 'utf8')).engine;

/** A Worker of the package in a context of its own, with what script-run.js uses. A loop without end cannot be stopped here: see the browser check. */
export class PackageWorker {
  static texts = new Map();
  constructor(address) { this.text = PackageWorker.texts.get(address); PackageWorker.last = this; }
  terminate() { this.ended = true; }
  async postMessage(message) {
    const scope = { console, performance, URL, TextEncoder, TextDecoder, Blob, setTimeout, clearTimeout,
      fetch: () => 'network', postMessage: data => setTimeout(() => this.ended || this.onmessage({ data: structuredClone(data) })) };
    scope.self = vm.createContext(scope);
    vm.runInContext(await this.text, scope);
    this.scope = scope;
    scope.onmessage({ data: message });
  }
}
export async function withWorker(use, Worker = PackageWorker) {
  const before = [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL];
  let count = 0;
  globalThis.Worker = Worker;
  URL.createObjectURL = blob => { PackageWorker.texts.set(`blob:${count += 1}`, blob.text()); return `blob:${count}`; };
  URL.revokeObjectURL = address => PackageWorker.texts.delete(address);
  try { await use(); assert.equal(PackageWorker.texts.size, 0); } finally { [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL] = before; }
}
