/**
 * D.Mike — Resampling runners (resampling-runner.js)
 *
 * A runner drives executeJob() and is the only engine surface the module
 * uses: run(job, { onProgress, signal }) → Promise<ResamplingResult>. The
 * inline runner works on the main thread and awaits a macrotask between
 * chunks. The worker runner computes in a web worker, so the interface stays
 * free, and falls back to the inline runner where no worker starts. Both run
 * the same engine with the same seed and pass
 * tests/engines/resampling-runner-contract.js.
 */

import { executeJob, ResamplingError } from './resampling-engine.js';

function abortError() {
  return new DOMException('Resampling aborted', 'AbortError');
}

const nextMacrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Main-thread runner.
 * @param {{ chunkSize?: number, yieldToEventLoop?: () => Promise<void> }} [opts]
 * @returns {{ run: (job: object, opts?: { onProgress?: (done: number, total: number) => void,
 *                                         signal?: AbortSignal }) => Promise<object> }}
 */
export function createInlineRunner({ chunkSize = 500, yieldToEventLoop = nextMacrotask } = {}) {
  return {
    async run(job, { onProgress, signal } = {}) {
      if (signal && signal.aborted) throw abortError();
      const it = executeJob(job, { chunkSize });
      for (;;) {
        const step = it.next();
        if (step.done) return step.value;
        if (onProgress) onProgress(step.value.done, step.value.total);
        await yieldToEventLoop();
        if (signal && signal.aborted) {
          it.return();
          throw abortError();
        }
      }
    },
  };
}

/**
 * A copy of a job that can be posted: the inputs may be reactive proxies, which
 * the structured clone refuses. Numbers stay as they are (no JSON: NaN, −0).
 * @param {any} v @returns {any}
 */
function plainCopy(v) {
  if (Array.isArray(v)) return Array.from(v, plainCopy);
  if (v === null || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainCopy(x)]));
}

/**
 * Web-worker runner: one worker per job, ended as soon as the job is over or
 * aborted. When the worker does not start (offline without a cached copy, an
 * online-only variant, unbundled sources), the job runs inline instead.
 * @param {{ openWorker: () => Worker|null, chunkSize?: number, fallback?: ReturnType<typeof createInlineRunner> }} opts
 * @returns {ReturnType<typeof createInlineRunner>}
 */
export function createWorkerRunner({ openWorker, chunkSize = 500, fallback = createInlineRunner({ chunkSize }) }) {
  return {
    async run(job, { onProgress, signal } = {}) {
      if (signal && signal.aborted) throw abortError();
      /** @type {Worker|null} */
      let worker = null;
      try { worker = openWorker(); } catch (err) { console.warn('[resampling] no worker, computing inline:', err); }
      if (!worker) return fallback.run(job, { onProgress, signal });

      const w = worker;
      let answered = false;
      let onAbort = () => {};
      try {
        const outcome = await new Promise((resolve, reject) => {
          onAbort = () => reject(abortError());
          signal?.addEventListener('abort', onAbort, { once: true });
          w.addEventListener('message', ({ data }) => {
            if (signal?.aborted) return;
            answered = true;
            if (data.type === 'progress') onProgress?.(data.done, data.total);
            else if (data.type === 'done') resolve({ result: data.result });
            else reject(data.code ? new ResamplingError(data.code, data.message) : new Error(data.message));
          });
          w.addEventListener('error', (event) => {
            event.preventDefault();
            // Without any answer the script did not load; the job itself is fine.
            if (answered) reject(new Error(event.message || 'the resampling worker failed'));
            else resolve(null);
          });
          w.addEventListener('messageerror', () => reject(new Error('the resampling worker sent an unreadable message')));
          w.postMessage({ job: plainCopy(job), chunkSize });
        });
        if (outcome) return outcome.result;
      } finally {
        signal?.removeEventListener('abort', onAbort);
        w.terminate();
      }
      console.warn('[resampling] the worker did not start, computing inline');
      return fallback.run(job, { onProgress, signal });
    },
  };
}
