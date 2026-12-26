/**
 * D.Mike service worker — caches the shell at install and the remaining
 * files on request. The build supplies the version and URL lists.
 */
/* global VERSION, SHELL, OFFLINE_FILES */
import { strategyFor } from './strategy.js';
import { cacheName, cachesToDelete } from './caches.js';
import { fetchWithRetry, runLimited } from './retry.js';
import { createHandlers } from './handlers.js';

const SCOPE = self.registration.scope;
const CACHE = cacheName(SCOPE, VERSION);
const LISTED = new Set(OFFLINE_FILES);
const OFFLINE_READY = new URL('.offline-ready', SCOPE).href;
const NETWORK_TIMEOUT_MS = 3000;
const DOWNLOAD_CONCURRENCY = 4;
let download = null;

async function cacheFiles(cache, urls) {
  await runLimited(urls, DOWNLOAD_CONCURRENCY, async (url) => {
    if (await cache.match(url, { ignoreVary: true })) return;
    const request = new Request(url, { cache: 'reload', priority: 'low' });
    const response = await fetchWithRetry(request, {
      fetch: (input) => fetch(input, { signal: AbortSignal.timeout(15000) }),
    });
    await cache.put(url, response);
  });
}

async function downloadOfflineFiles(cache) {
  await cacheFiles(cache, OFFLINE_FILES);
  await cache.put(OFFLINE_READY, new Response(null));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await cacheFiles(cache, SHELL);
    } catch (err) {
      // An incomplete cache must never serve: the previous worker stays.
      await caches.delete(CACHE);
      throw err;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (!port || (event.data !== 'offline-status' && event.data !== 'offline-download')) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      if (event.data === 'offline-download' && !(await cache.match(OFFLINE_READY))) {
        download ??= downloadOfflineFiles(cache).finally(() => { download = null; });
        await download;
      }
      port.postMessage({ ready: Boolean(await cache.match(OFFLINE_READY)) });
    } catch {
      port.postMessage({ ready: false });
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const stale = cachesToDelete(await caches.keys(), SCOPE, VERSION);
    await Promise.all(stale.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const strategy = strategyFor(event.request, { scope: SCOPE, precache: LISTED });
  if (strategy === 'passthrough') return;
  event.respondWith(HANDLERS[strategy](event.request, (work) => event.waitUntil(work)));
});

const HANDLERS = createHandlers({
  caches,
  cacheName: CACHE,
  fetch: (request) => fetch(request),
  timeoutMs: NETWORK_TIMEOUT_MS,
});
