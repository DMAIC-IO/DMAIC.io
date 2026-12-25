/**
 * D.Mike — opens the resampling worker (core/resampling-worker.js).
 */
import { scriptUrl, RESAMPLING_WORKER_URL } from './service-worker.js';

/**
 * A new worker with the bundled js/engines/resampling-worker.js. `null` where
 * there is none: unbundled sources (tests) or a browser without workers.
 * @param {{ WorkerClass?: any, tt?: any, url?: string }} [opts]
 * @returns {Worker|null}
 */
export function openResamplingWorker({ WorkerClass = globalThis.Worker, tt = globalThis.trustedTypes, url = RESAMPLING_WORKER_URL } = {}) {
  return url && WorkerClass ? new WorkerClass(scriptUrl(url, tt)) : null;
}
