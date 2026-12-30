/**
 * D.Mike — service worker registration.
 *
 * The worker caches the app shell and serves additional offline files once
 * the user downloads them using the footer action.
 */

/* global BUILD_RESAMPLING_WORKER_URL, BUILD_IMPORT_WORKER_URL */

const SW_URL = 'sw.js';

/**
 * The bundled resampling worker, js/chunks/resampling-worker-<HASH>.min.js; the
 * build puts the exact name in. Empty in unbundled sources.
 * @type {string}
 */
export const RESAMPLING_WORKER_URL = typeof BUILD_RESAMPLING_WORKER_URL === 'string' ? BUILD_RESAMPLING_WORKER_URL : '';

/** The exact hash-named import worker emitted by the build. */
export const IMPORT_WORKER_URL = typeof BUILD_IMPORT_WORKER_URL === 'string' ? BUILD_IMPORT_WORKER_URL : '';

const SCRIPT_URLS = new Set([SW_URL, RESAMPLING_WORKER_URL, IMPORT_WORKER_URL].filter(Boolean));

/**
 * The CSP enforces Trusted Types (`require-trusted-types-for 'script'`), and
 * register() and new Worker() are script-URL sinks. The CSP allows exactly one
 * policy, `dmaic-sw`, to allow sw.js and the exact names of the bundled workers.
 * The policy is created once per Trusted Types factory.
 */
let swPolicy = null;

/**
 * @param {string} url @param {any} tt the Trusted Types factory, if there is one
 * @returns {string|TrustedScriptURL} `url` as the sink accepts it
 */
export function scriptUrl(url, tt) {
  if (!tt?.createPolicy) return url;
  if (swPolicy?.tt !== tt) {
    swPolicy = {
      tt,
      policy: tt.createPolicy('dmaic-sw', {
        createScriptURL: (value) => {
          if (!SCRIPT_URLS.has(value)) throw new TypeError(`dmaic-sw refuses ${value}`);
          return value;
        },
      }),
    };
  }
  return swPolicy.policy.createScriptURL(url);
}

/**
 * Register sw.js. Never throws and never shows a toast: a missing sw.js in an
 * unbuilt dev tree is normal.
 * @param {{ nav?: Navigator|object, tt?: TrustedTypePolicyFactory|object, url?: string }} [opts]
 * @returns {Promise<ServiceWorkerRegistration|null>}
 */
export function registerServiceWorker({
  nav = globalThis.navigator, tt = globalThis.trustedTypes, url = SW_URL,
} = {}) {
  if (!nav?.serviceWorker) return Promise.resolve(null);
  return Promise.resolve()
    .then(() => nav.serviceWorker.register(scriptUrl(url, tt)))
    .catch((err) => {
      console.warn('[sw] registration failed:', err?.message ?? err);
      return null;
    });
}

/**
 * Wait for the worker to finish installing and activating. Registration
 * itself can succeed before precaching completes or fails.
 * @param {ServiceWorkerRegistration|null} registration
 * @returns {Promise<boolean>}
 */
export async function waitForOfflineWorker(registration) {
  const worker = registration?.active ?? registration?.waiting ?? registration?.installing;
  if (!worker) return false;
  return new Promise((resolve) => {
    const checkState = () => {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      worker.removeEventListener('statechange', checkState);
      resolve(worker.state === 'activated');
    };
    worker.addEventListener('statechange', checkState);
    checkState();
  });
}

/**
 * Ask the active worker about its offline files or start the full download.
 * @param {ServiceWorker} worker
 * @param {'offline-status'|'offline-download'} command
 * @param {(percent: number) => void} [onProgress]
 * @returns {Promise<boolean>}
 */
export async function requestOfflineFiles(worker, command, onProgress) {
  const { port1, port2 } = new MessageChannel();
  let timeout;
  try {
    return await new Promise((resolve) => {
      timeout = setTimeout(() => resolve(false), command === 'offline-status' ? 5000 : 300000);
      port1.onmessage = ({ data }) => {
        if (Number.isInteger(data?.progress) && data.progress >= 0 && data.progress <= 100) {
          onProgress?.(data.progress);
        } else {
          resolve(data?.ready === true);
        }
      };
      worker.postMessage(command, [port2]);
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
    port1.close();
    port2.close();
  }
}
