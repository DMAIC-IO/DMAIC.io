/**
 * D.Mike — Resampling in a web worker (resampling-worker.js)
 *
 * The worker's side of createWorkerRunner(): one job in, progress messages and
 * one result or error out. The build bundles this file into
 * js/chunks/resampling-worker-<HASH>.min.js. One worker serves one job; the
 * page ends it with terminate(), so there is no cancel message.
 */
import { executeJob } from './resampling-engine.js';

/**
 * @typedef {{ type: 'progress', done: number, total: number }
 *   | { type: 'done', result: object }
 *   | { type: 'error', code: string|null, message: string }} WorkerMessage
 */

/** The buffers of a result: handed over instead of copied. @param {any} result @returns {ArrayBuffer[]} */
const buffersOf = (result) => [result.replicates, result.test?.distribution].filter((v) => ArrayBuffer.isView(v)).map((v) => v.buffer);

/**
 * Run one job and report through `post`.
 * @param {{ job: object, chunkSize: number }} request
 * @param {(message: WorkerMessage, transfer?: Transferable[]) => void} post
 * @returns {void}
 */
export function serveJob({ job, chunkSize }, post) {
  try {
    const it = executeJob(job, { chunkSize });
    for (;;) {
      const step = it.next();
      if (step.done) {
        post({ type: 'done', result: step.value }, buffersOf(step.value));
        return;
      }
      post({ type: 'progress', done: step.value.done, total: step.value.total });
    }
  } catch (err) {
    // An Error keeps neither its class nor `code` on the way to the page.
    const { code, message } = /** @type {{ code?: string, message?: string }} */ (err ?? {});
    post({ type: 'error', code: code ?? null, message: message ?? String(err) });
  }
}

const scope = /** @type {any} */ (globalThis);
if (typeof scope.DedicatedWorkerGlobalScope === 'function' && scope instanceof scope.DedicatedWorkerGlobalScope) {
  scope.addEventListener('message', (/** @type {MessageEvent} */ event) => {
    serveJob(event.data, (message, transfer = []) => scope.postMessage(message, transfer));
  });
}
