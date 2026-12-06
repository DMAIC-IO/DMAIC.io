/**
 * D.Mike — core/chunks.js: loadChunk / lazyChunk and the rejection guard.
 * DOM-free half of core/chunks.test.js (manifest and prefetch need a document
 * and stay in the browser bridge).
 */
import { suite, test, assert, assertEqual, afterEach } from '../test-utils.js';
import {
  ChunkLoadError, setChunkErrorHandler, loadChunk, lazyChunk, guardChunkRejections,
} from '../../js/core/chunks.js';

suite('chunks — loadChunk / lazyChunk', () => {
  afterEach(() => setChunkErrorHandler(null));

  test('loadChunk resolves to the importer result', async () => {
    assertEqual(await loadChunk(() => Promise.resolve(42)), 42);
  });

  test('loadChunk failure calls the handler and rethrows a ChunkLoadError', async () => {
    const seen = [];
    setChunkErrorHandler((err) => seen.push(err));
    const cause = new TypeError('Failed to fetch dynamically imported module');
    let thrown = null;
    try { await loadChunk(() => Promise.reject(cause)); } catch (e) { thrown = e; }
    assert(thrown instanceof ChunkLoadError, 'rethrows ChunkLoadError');
    assertEqual(thrown.cause, cause);
    assertEqual(seen.length, 1);
    assertEqual(seen[0], thrown);
  });

  test('without a configured handler the failure goes to console.error', async () => {
    const orig = console.error;
    const calls = [];
    console.error = (...a) => calls.push(a);
    try {
      await loadChunk(() => Promise.reject(new Error('x'))).catch(() => {});
    } finally { console.error = orig; }
    assertEqual(calls.length, 1);
  });

  test('repeated failures within the cooldown are reported once', async () => {
    let t = 1000;
    const seen = [];
    setChunkErrorHandler((err) => seen.push(err), { now: () => t });
    const fail = () => loadChunk(() => Promise.reject(new Error('offline'))).catch(() => {});
    await fail();
    t += 1000;
    await fail();
    assertEqual(seen.length, 1, 'second failure within the cooldown is not reported');
    t += 5000;
    await fail();
    assertEqual(seen.length, 2, 'reported again after the cooldown');
  });

  test('guardChunkRejections marks only reported chunk rejections as handled', () => {
    const target = new EventTarget();
    guardChunkRejections(target);
    const rejection = (reason) => {
      const ev = new Event('unhandledrejection', { cancelable: true });
      Object.defineProperty(ev, 'reason', { value: reason });
      target.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    assertEqual(rejection(new ChunkLoadError(new Error('x'))), true);
    assertEqual(rejection(new Error('other')), false);
  });

  test('lazyChunk imports once and returns the same promise', async () => {
    let n = 0;
    const get = lazyChunk(() => { n++; return Promise.resolve({ lib: 1 }); });
    const a = get();
    const b = get();
    assertEqual(a, b);
    assertEqual(await a, await b);
    assertEqual(n, 1);
  });

  test('lazyChunk retries after a failure', async () => {
    setChunkErrorHandler(() => {});
    let n = 0;
    const get = lazyChunk(() => (++n === 1 ? Promise.reject(new Error('offline')) : Promise.resolve('ok')));
    await get().catch(() => {});
    assertEqual(await get(), 'ok');
    assertEqual(n, 2);
  });
});
