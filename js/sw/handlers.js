/**
 * D.Mike service worker — fetch handlers per strategy (see strategy.js).
 * Dependencies come in through createHandlers so the handlers run in tests
 * without a worker scope.
 */
import { fetchWithRetry, withTimeout } from './retry.js';

const MATCH = { ignoreVary: true };

/**
 * @param {{ caches: CacheStorage, cacheName: string, fetch: (r: Request) => Promise<Response>, timeoutMs: number, offlineReady?: string }} deps
 *   cacheName is this worker's own cache; timeoutMs bounds every network-first attempt
 * @returns {{ page: Function, 'cache-first': Function, 'network-first': Function }}
 */
export function createHandlers({ caches, cacheName, fetch, timeoutMs, offlineReady }) {
  return {
    /** Serve the installed version once the complete offline cache is ready. */
    async page(request) {
      const saved = await fromFullCache('index.html');
      if (saved) return saved;
      try {
        return await withTimeout(fetch(request), timeoutMs);
      } catch (err) {
        const cached = await (await caches.open(cacheName)).match('index.html', MATCH);
        if (cached) return cached;
        throw err;
      }
    },

    /** Hashed files: the cache (own version first), else the network with retries. */
    async 'cache-first'(request, waitUntil) {
      const cached = await fromCache(request);
      if (cached) return cached;
      return remember(request, await fetchWithRetry(request, { fetch }), waitUntil);
    },

    /**
     * Data files: fresh from the network, the cache when offline. A hanging
     * request, an error status and a redirect (captive portal) count as
     * offline; without a cached copy an error status is passed through.
     */
    async 'network-first'(request, waitUntil) {
      const saved = await fromFullCache(request);
      if (saved) return saved;
      let response;
      try {
        response = await withTimeout(fetch(request), timeoutMs);
        if (response.ok && !response.redirected) return remember(request, response, waitUntil);
      } catch (err) {
        const cached = await fromCache(request);
        if (cached) return cached;
        throw err;
      }
      return (await fromCache(request)) ?? response;
    },
  };

  async function fromFullCache(request) {
    if (!offlineReady) return undefined;
    const cache = await caches.open(cacheName).catch(() => null);
    if (await cache?.match(offlineReady)) return cache.match(request, MATCH);
  }

  /** The own cache first: older version caches hold stale unhashed files. */
  async function fromCache(request) {
    return (await (await caches.open(cacheName)).match(request, MATCH))
      ?? (await caches.match(request, MATCH));
  }

  function remember(request, response, waitUntil) {
    if (waitUntil && response.ok && !response.redirected) {
      const copy = response.clone();
      waitUntil(caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {}));
    }
    return response;
  }
}
