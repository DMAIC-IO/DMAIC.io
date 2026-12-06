/**
 * D.Mike — core/chunks.js: manifest and prefetch (need a document). The
 * DOM-free loadChunk / lazyChunk suite runs in node: core/chunks-load.test.js.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { readChunkManifest, prefetchChunks } from '../../js/core/chunks.js';

/** Detached document carrying an optional manifest script. */
function docWithManifest(json) {
  const doc = document.implementation.createHTMLDocument('t');
  if (json !== undefined) {
    const s = doc.createElement('script');
    s.type = 'application/json';
    s.id = 'chunk-manifest';
    s.textContent = json;
    doc.head.append(s);
  }
  return doc;
}

suite('chunks — manifest and prefetch', () => {
  test('readChunkManifest tolerates missing, empty and malformed manifests', () => {
    assertDeepEqual(readChunkManifest(docWithManifest()), []);
    assertDeepEqual(readChunkManifest(docWithManifest('')), []);
    assertDeepEqual(readChunkManifest(docWithManifest('{nope')), []);
    assertDeepEqual(readChunkManifest(docWithManifest('["js/chunks/a.min.js"]')), ['js/chunks/a.min.js']);
  });

  test('prefetchChunks appends one modulepreload link per entry inside schedule()', () => {
    const doc = docWithManifest('["js/chunks/a.min.js","js/chunks/b.min.js"]');
    let scheduled = null;
    prefetchChunks({ doc, schedule: (fn) => { scheduled = fn; } });
    assertEqual(doc.querySelectorAll('link[rel="modulepreload"]').length, 0, 'nothing before idle');
    scheduled();
    const hrefs = [...doc.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute('href'));
    assertDeepEqual(hrefs, ['js/chunks/a.min.js', 'js/chunks/b.min.js']);
  });

  test('prefetchChunks with an empty manifest is a no-op that still marks completion', async () => {
    const doc = docWithManifest();
    await prefetchChunks({ doc, schedule: (fn) => fn() });
    assertEqual(doc.querySelectorAll('link').length, 0);
    assertEqual(doc.documentElement.dataset.chunksPrefetched, '1');
  });

  test('prefetchChunks resolves once every link settled, failures included', async () => {
    const s = document.createElement('script');
    s.type = 'application/json';
    s.id = 'chunk-manifest';
    s.textContent = JSON.stringify(['../js/core/uid.js', '../js/core/does-not-exist-xyz.js']);
    document.head.append(s);
    try {
      await prefetchChunks({ schedule: (fn) => fn() });
      assertEqual(document.documentElement.dataset.chunksPrefetched, '1');
    } finally {
      s.remove();
      document.querySelectorAll('link[rel="modulepreload"]').forEach((l) => l.remove());
      delete document.documentElement.dataset.chunksPrefetched;
    }
  });
});
