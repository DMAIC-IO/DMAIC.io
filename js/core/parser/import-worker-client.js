import { ImportError } from '../import-errors.js';
import { IMPORT_WORKER_URL, scriptUrl } from '../service-worker.js';

/** @returns {Worker} A worker for one import job, using the exact bundled script URL. */
export function createImportWorker() {
  if (!IMPORT_WORKER_URL || typeof Worker !== 'function') throw new Error('The import worker is unavailable');
  return new Worker(scriptUrl(IMPORT_WORKER_URL, globalThis.trustedTypes));
}

/** @typedef {{ readBytes: number, totalBytes: number }} ImportProgress */

/**
 * Run one buffered import. This caller owns the worker until the job settles.
 * @template T
 * @param {Worker} worker
 * @param {object} request context sent to the worker
 * @param {{signal?: AbortSignal, onProgress?: (progress: ImportProgress) => void}} [options]
 * @returns {Promise<T>}
 */
export async function runImportWorker(worker, request, { signal, onProgress } = {}) {
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(new ImportError('cancelled'));
      if (signal?.aborted) { abort(); return; }
      signal?.addEventListener('abort', abort, { once: true });
      worker.addEventListener('message', ({ data }) => {
        if (signal?.aborted) { abort(); return; }
        if (data.progress) {
          try { onProgress?.(data.progress); } catch (error) { reject(error); }
        } else if (data.error) {
          const { code, params } = data.error;
          reject(['limitExceeded', 'cancelled', 'notJson', 'notExport', 'newerVersion'].includes(code)
            ? new ImportError(code, { params })
            : Object.assign(new Error('Import rejected'), { code, params }));
        } else {
          resolve(data.result);
        }
      });
      const failed = () => reject(new Error('The import worker failed'));
      worker.addEventListener('error', failed);
      worker.addEventListener('messageerror', failed);
      worker.postMessage(request);
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    worker.terminate();
  }
}
