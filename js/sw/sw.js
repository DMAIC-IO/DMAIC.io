/**
 * D.Mike service worker — installs a full cache for every update after
 * the first successful offline download.
 */
/* global VERSION, SHELL, OFFLINE_FILES, DATA_PACK */
import { isVersionedAsset, strategyFor } from './strategy.js';
import { cacheName, cachesToDelete, previousCaches } from './caches.js';
import { fetchWithRetry, runLimited } from './retry.js';
import { createHandlers } from './handlers.js';
import { offlineJsonUrls } from './offline-data.js';

const SCOPE = self.registration.scope;
const CACHE = cacheName(SCOPE, VERSION);
const LISTED = new Set(OFFLINE_FILES);
const PACKED_DATA = new Set(DATA_PACK ? offlineJsonUrls(OFFLINE_FILES, SHELL) : []);
const OFFLINE_READY = new URL('.offline-ready', SCOPE).href;
const NETWORK_TIMEOUT_MS = 3000;
const DOWNLOAD_CONCURRENCY = 4;
let download = null;
let downloadProgress = null;
const downloadPorts = new Set();

function fetchDownload(url, timeoutMs = 15000) {
  const request = new Request(url, { cache: 'reload', priority: 'low' });
  return fetchWithRetry(request, {
    fetch: (input) => fetch(input, { signal: AbortSignal.timeout(timeoutMs) }),
  });
}

async function cacheFiles(cache, urls, onCached = undefined) {
  await runLimited(urls, DOWNLOAD_CONCURRENCY, async (url) => {
    if (!(await cache.match(url, { ignoreVary: true }))) await cache.put(url, await fetchDownload(url));
    onCached?.();
  });
}

async function downloadOfflineFiles(cache, onProgress = undefined) {
  const cached = new Set((await cache.keys()).map((request) => request.url));
  const remaining = OFFLINE_FILES.filter((url) => !cached.has(new URL(url, SCOPE).href));
  let completed = OFFLINE_FILES.length - remaining.length;
  const report = () => onProgress?.(Math.min(99, Math.floor(completed * 100 / Math.max(1, OFFLINE_FILES.length))));
  const onCached = () => { completed++; report(); };
  report();
  const missing = remaining.filter((url) => PACKED_DATA.has(url));
  if (missing.length) {
    const data = await (await fetchDownload(DATA_PACK, 120000)).json();
    await runLimited(missing, DOWNLOAD_CONCURRENCY, async (url) => {
      if (typeof data?.[url] !== 'string') throw new Error(`Missing offline data: ${url}`);
      await cache.put(url, new Response(data[url], {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }));
      onCached();
    });
  }
  await cacheFiles(cache, remaining.filter((url) => !PACKED_DATA.has(url)), onCached);
  await cache.put(OFFLINE_READY, new Response(null));
  onProgress?.(100);
}

async function requestDownload(cache, port) {
  downloadPorts.add(port);
  if (downloadProgress !== null) port.postMessage({ progress: downloadProgress });
  download ??= downloadOfflineFiles(cache, (progress) => {
    if (progress === downloadProgress) return;
    downloadProgress = progress;
    for (const listener of downloadPorts) listener.postMessage({ progress });
  }).finally(() => {
    download = null;
    downloadProgress = null;
  });
  try {
    await download;
  } finally {
    downloadPorts.delete(port);
  }
}

async function findPreviousOfflineCache() {
  const names = previousCaches(await caches.keys(), SCOPE, VERSION);
  for (const name of names.reverse()) {
    const cache = await caches.open(name);
    if (await cache.match(OFFLINE_READY)) return cache;
  }
  return null;
}

async function copyVersionedAssets(source, target) {
  await runLimited(OFFLINE_FILES.filter(isVersionedAsset), DOWNLOAD_CONCURRENCY, async (url) => {
    const response = await source.match(url, { ignoreVary: true });
    if (response) await target.put(url, response);
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const previous = await findPreviousOfflineCache();
      if (previous) await copyVersionedAssets(previous, cache);
      await cacheFiles(cache, SHELL);
      if (previous) await downloadOfflineFiles(cache);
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
        await requestDownload(cache, port);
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
  offlineReady: OFFLINE_READY,
});
