/**
 * D.Mike — service worker registration.
 *
 * The worker (built to sw.js next to index.html, scope = the deployment
 * directory) makes the app work offline after a reload. Without service
 * worker support — plain http on a non-localhost host, an old browser — the
 * app runs as before; the idle prefetches started in app.js still cover the
 * open page: chunks, module templates, styles, texts and handbooks of the
 * active language, references, example files and the module texts of the
 * other language. Not covered: videos and the Algorithm Lab's algorithm
 * files; after a reload only the worker helps.
 */

/* global BUILD_RESAMPLING_WORKER_URL */

const SW_URL = 'sw.js';

/**
 * The bundled resampling worker, js/chunks/resampling-worker-<HASH>.min.js; the
 * build puts the exact name in. Empty in unbundled sources.
 * @type {string}
 */
export const RESAMPLING_WORKER_URL = typeof BUILD_RESAMPLING_WORKER_URL === 'string' ? BUILD_RESAMPLING_WORKER_URL : '';

/**
 * The CSP enforces Trusted Types (`require-trusted-types-for 'script'`), and
 * register() and new Worker() are script-URL sinks. The CSP allows exactly one
 * policy, `dmaic-sw`, and it lets nothing through but sw.js and the bundled
 * resampling worker. One policy per Trusted Types factory: a second
 * createPolicy with the same name would throw.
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
          if (value !== SW_URL && (value === '' || value !== RESAMPLING_WORKER_URL)) throw new TypeError(`dmaic-sw refuses ${value}`);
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
