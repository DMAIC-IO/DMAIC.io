/**
 * Tests for js/core/module-resources.js — Templates (XHR document), CSS
 * (<link>) und UI-Texte eines Moduls in neuer Form nachladen.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { ModuleResources, readModuleResources, fetchDocument, loadStylesheet } from '../../js/core/module-resources.js';
import { I18n } from '../../js/core/i18n.js';
import { ModuleRegistry } from '../../js/core/module-registry.js';

const FIX = (file) => new URL(`../fixtures/module-resources/probe/${file}`, import.meta.url).href;

const MANIFEST = {
  probe: {
    templates: FIX('templates.html'),
    style: FIX('style.css'),
    files: {
      'i18n/ui.de.json': FIX('ui.de.json'), 'i18n/ui.en.json': FIX('ui.en.json'),
      'i18n/context-help.de.json': FIX('context-help.de.json'), 'i18n/context-help.en.json': FIX('context-help.en.json'),
      'i18n/help.de.json': FIX('help.de.json'), 'i18n/help.en.json': FIX('help.en.json'),
      'data/references.json': FIX('references.json'),
    },
  },
};

function makeI18n(lang = 'de') {
  const i18n = new I18n(lang);
  i18n._cache.set('de', {}); i18n._cache.set('en', {});
  return i18n;
}

/**
 * Alpines `initInterceptors` (vendor/alpinejs/csp.js) im Kleinen: steigt über
 * aufzählbare eigene Eigenschaften in Objekte hinab, überspringt `__v_skip`
 * und nur die direkte Selbstreferenz. Gibt die erreichte Tiefe zurück; über
 * `limit` heißt: ein Kreis, Alpine liefe in den Stapelüberlauf.
 */
function interceptorDepth(obj, limit = 200, depth = 0) {
  if (depth > limit) return depth;
  let max = depth;
  for (const { value, enumerable } of Object.values(Object.getOwnPropertyDescriptors(obj))) {
    if (!enumerable || value === undefined) continue;
    if (typeof value === 'object' && value !== null && value.__v_skip) continue;
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && value !== obj && !(value instanceof Element)) {
      max = Math.max(max, interceptorDepth(value, limit, depth + 1));
      if (max > limit) return max;
    }
  }
  return max;
}

function cleanup() {
  document.querySelectorAll('template[data-tpl^="js/modules/probe/"]').forEach((t) => t.remove());
  document.querySelectorAll(`link[href="${FIX('style.css')}"]`).forEach((l) => l.remove());
  delete document.documentElement.dataset.moduleResourcesPrefetched;
  delete document.documentElement.dataset.moduleTextsPrefetched;
}

/**
 * Loaders that count their calls and fail while `net.offline` is set — the
 * network is gone, only what is already in memory may answer.
 */
function offlineLoaders(net) {
  const guard = (load) => (...args) => {
    net.calls++;
    return net.offline ? Promise.reject(new Error('offline')) : load(...args);
  };
  return {
    fetchDocument: guard(fetchDocument),
    fetchJson: guard(async (url) => (await fetch(url)).json()),
    loadStylesheet: guard((url, opts) => loadStylesheet(url, document, opts)),
  };
}

/** Margin of a probe element, i.e. whether the probe stylesheet applies. */
function probeMargin() {
  const probe = document.createElement('section');
  probe.className = 'probe-view';
  document.body.append(probe);
  const margin = getComputedStyle(probe).marginLeft;
  probe.remove();
  return margin;
}

suite('ModuleResources', () => {
  test('ist nicht reaktiv (__v_skip): Alpine steigt nicht über die Registry in i18n/stateManager hinab', () => {
    const i18n = makeI18n();
    const resources = new ModuleResources({ manifest: MANIFEST, i18n });
    assertEqual(resources.__v_skip, true);
    // Verdrahtung wie in bootKernel: stateManager → Registry → Resources → i18n → stateManager.
    const registry = new ModuleRegistry();
    registry.setResources(resources);
    const stateManager = { _moduleRegistry: registry };
    i18n.connect(null, stateManager);
    // Ein Viewmodel, das den Modulkontext als Feld hält (ishikawa, doe-planner, survey-builder).
    const data = { vm: { deps: { context: { stateManager, i18n } } } };
    assertTrue(interceptorDepth(data) < 20, 'kein Kreis über ModuleResources');
  });

  test('readModuleResources liest den JSON-Block, sonst {}', () => {
    const doc = document.implementation.createHTMLDocument('');
    assertDeepEqual(readModuleResources(doc), {});
    const s = doc.createElement('script');
    s.type = 'application/json'; s.id = 'module-resources'; s.textContent = '{"a":{"templates":"t","files":{}}}';
    doc.head.append(s);
    assertDeepEqual(readModuleResources(doc), { a: { templates: 't', files: {} } });
    s.textContent = 'kaputt';
    assertDeepEqual(readModuleResources(doc), {});
  });

  test('fetchDocument liefert ein Dokument mit den Templates; Umlaute und <tr> bleiben', async () => {
    const doc = await fetchDocument(FIX('templates.html'));
    const view = doc.querySelector('template[data-tpl="js/modules/probe/resources/view.html"]');
    assertTrue(Boolean(view));
    assertTrue(Boolean(view.content.querySelector('tr.probe-row')), '<tr> im Template erhalten');
    assertEqual(view.content.querySelector('td').textContent, 'Größe');
  });

  test('prepare: Templates im Dokument, Stylesheet aktiv, UI-Texte der aktiven Sprache', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.prepare('probe');
    assertTrue(Boolean(document.querySelector('template[data-tpl="js/modules/probe/resources/view.html"]')));
    assertTrue(Boolean(document.querySelector('template[data-tpl="js/modules/probe/resources/tile.html"]')));
    const probe = document.createElement('section');
    probe.className = 'probe-view';
    document.body.append(probe);
    assertEqual(getComputedStyle(probe).marginLeft, '3px');
    probe.remove();
    assertEqual(i18n.t('modules.probe.col'), 'Spalte');
    assertEqual(i18n._resolve('modules.probe.col', 'en'), undefined, 'nur die aktive Sprache');
    cleanup();
  });

  test('loadTexts: Texte eines Moduls in einer nicht aktiven Sprache, ohne Templates', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.loadTexts('probe', 'en');
    assertTrue(typeof i18n._resolve('modules.probe.col', 'en') === 'string');
    assertEqual(i18n._resolve('modules.probe.col', 'de'), undefined);
    assertEqual(document.querySelector('template[data-tpl^="js/modules/probe/"]'), null);
  });

  test('prepare lädt je Modul nur einmal', async () => {
    cleanup();
    let docs = 0;
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(),
      loaders: { fetchDocument: (url) => { docs++; return fetchDocument(url); } } });
    await Promise.all([res.prepare('probe'), res.prepare('probe')]);
    await res.prepare('probe');
    assertEqual(docs, 1);
    assertEqual(document.querySelectorAll('template[data-tpl="js/modules/probe/resources/view.html"]').length, 1);
    cleanup();
  });

  test('prepare: Fehlschlag wird nicht gespeichert', async () => {
    cleanup();
    let fail = true;
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(),
      loaders: { fetchDocument: (url) => (fail ? Promise.reject(new Error('net')) : fetchDocument(url)) } });
    let threw = false;
    try { await res.prepare('probe'); } catch { threw = true; }
    assertTrue(threw);
    fail = false;
    await res.prepare('probe');
    assertTrue(Boolean(document.querySelector('template[data-tpl="js/modules/probe/resources/view.html"]')));
    cleanup();
  });

  test('prepare für ein unbekanntes Modul wirft', async () => {
    const res = new ModuleResources({ manifest: {}, i18n: makeI18n() });
    let msg = '';
    try { await res.prepare('nope'); } catch (e) { msg = e.message; }
    assertEqual(msg, '[module-resources] nope: nicht in #module-resources');
  });

  test('loadLanguage lädt die UI-Texte vorbereiteter Module nach', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.prepare('probe');
    await res.loadLanguage('en');
    assertEqual(i18n._resolve('modules.probe.col', 'en'), 'Column');
    cleanup();
  });

  test('has und url', () => {
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n() });
    assertTrue(res.has('probe'));
    assertEqual(res.has('nope'), false);
    assertEqual(res.url('probe', 'i18n/ui.en.json'), FIX('ui.en.json'));
    assertEqual(res.url('probe', 'i18n/fehlt.json'), undefined);
  });

  test('prepare während eines laufenden setLanguage: Texte der Zielsprache sind danach da', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    i18n.addLanguageHook((lang) => res.loadLanguage(lang));
    let release;
    i18n.addLanguageHook(() => new Promise((r) => { release = r; }));
    const switching = i18n.setLanguage('en');
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    const preparing = res.prepare('probe');
    await preparing;
    release();
    await switching;
    assertEqual(i18n.t('modules.probe.col'), 'Column');
    cleanup();
  });

  test('erneutes prepare nach Teil-Fehlschlag hängt das Stylesheet nicht doppelt an', async () => {
    cleanup();
    let fail = true;
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(),
      loaders: { fetchDocument: (url) => (fail ? Promise.reject(new Error('net')) : fetchDocument(url)) } });
    try { await res.prepare('probe'); } catch { /* erwartet */ }
    fail = false;
    await res.prepare('probe');
    assertEqual(document.querySelectorAll(`link[href="${FIX('style.css')}"]`).length, 1);
    cleanup();
  });

  test('prepare mischt die Kontexthilfe der aktiven Sprache ein, ohne $schema', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.prepare('probe');
    assertEqual(i18n.t('modules.probe.fields.title.help'), 'Der Titel der Sonde.');
    assertEqual(i18n.exists('modules.probe.actions.add.params.text'), true);
    assertEqual(i18n.t('modules.probe.col'), 'Spalte', 'UI-Texte bleiben');
    assertEqual(i18n._resolve('modules.probe.$schema', 'de'), undefined);
    assertEqual(i18n._resolve('modules.probe.fields.title.help', 'en'), undefined, 'nur die aktive Sprache');
    cleanup();
  });

  test('Sprachwechsel lädt die Kontexthilfe mit', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.prepare('probe');
    await res.loadLanguage('en');
    assertEqual(i18n._resolve('modules.probe.fields.title.help', 'en'), 'The probe title.');
    cleanup();
  });

  test('prepare ohne context-help-Datei: nur UI-Texte, kein Fehler', async () => {
    cleanup();
    const files = { 'i18n/ui.de.json': FIX('ui.de.json') };
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: { probe: { ...MANIFEST.probe, files } }, i18n });
    await res.prepare('probe');
    assertEqual(i18n.t('modules.probe.col'), 'Spalte');
    assertEqual(i18n.exists('modules.probe.fields.title.help'), false);
    cleanup();
  });

  test('help(id, lang): Form für renderModuleHelp, nur diese Sprache, Reihenfolge der Datei', async () => {
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n() });
    const def = await res.help('probe', 'en');
    assertEqual(def.moduleId, 'probe');
    assertDeepEqual(Object.keys(def.sections), ['overview', 'steps']);
    assertEqual(def.sections.overview.en.title, 'Overview');
    assertEqual('de' in def.sections.overview, false);
    assertEqual('$schema' in def, false);
  });

  test('help lädt je Modul und Sprache einmal; ohne Datei null', async () => {
    let fetches = 0;
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(),
      loaders: { fetchJson: async (url) => { fetches++; return (await fetch(url)).json(); } } });
    await Promise.all([res.help('probe', 'de'), res.help('probe', 'de')]);
    await res.help('probe', 'de');
    assertEqual(fetches, 1);
    assertEqual(await res.help('nope', 'de'), null);
    const noHelp = new ModuleResources({ manifest: { probe: { ...MANIFEST.probe, files: {} } }, i18n: makeI18n() });
    assertEqual(await noHelp.help('probe', 'de'), null);
  });

  test('help: a missing language falls back to the existing one', async () => {
    const only = (lang) => new ModuleResources({ i18n: makeI18n(),
      manifest: { probe: { ...MANIFEST.probe, files: { [`i18n/help.${lang}.json`]: FIX(`help.${lang}.json`) } } } });
    assertEqual((await only('de').help('probe', 'en')).sections.overview.de.title, 'Überblick');
    assertEqual((await only('en').help('probe', 'de')).sections.overview.en.title, 'Overview');
  });

  test('help: Fehlschlag wird nicht gespeichert', async () => {
    let fail = true;
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(),
      loaders: { fetchJson: async (url) => { if (fail) throw new Error('net'); return (await fetch(url)).json(); } } });
    let threw = false;
    try { await res.help('probe', 'de'); } catch { threw = true; }
    assertTrue(threw);
    fail = false;
    assertEqual((await res.help('probe', 'de')).sections.overview.de.title, 'Überblick');
  });

  test('references(id): Bücher aufgelöst, unbekanntes Buch übersprungen, einmal geladen; ohne Datei []', async () => {
    let fetches = 0;
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(),
      loaders: { fetchJson: async (url) => { fetches++; return (await fetch(url)).json(); } } });
    const warn = console.warn;
    console.warn = () => {};
    let refs;
    try {
      refs = await res.references('probe');
      await res.references('probe');
    } finally { console.warn = warn; }
    assertDeepEqual(refs.map((r) => r.id), ['melzer-2019', 'nelson-1984']);
    assertEqual(refs[0].publisher, 'Springer Gabler');
    assertEqual(refs[0].note.en, 'Chapter 3');
    assertEqual(fetches, 1);
    assertDeepEqual(await res.references('nope'), []);
  });

  test('prefetch warms templates, style and texts of the active language without applying them', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.prefetch({ schedule: (fn) => fn() });
    assertEqual(document.querySelector('template[data-tpl^="js/modules/probe/"]'), null, 'no template adopted yet');
    assertEqual(document.querySelectorAll(`link[href="${FIX('style.css')}"]`).length, 1, 'stylesheet loaded once');
    assertTrue(probeMargin() !== '3px', 'the stylesheet does not apply before prepare');
    assertEqual(i18n.t('modules.probe.col'), 'Spalte');
    assertEqual(i18n._resolve('modules.probe.col', 'en'), undefined, 'only the active language');
    assertEqual(document.documentElement.dataset.moduleResourcesPrefetched, '1');
    cleanup();
  });

  test('prepare after prefetch needs no network', async () => {
    cleanup();
    const net = { offline: false, calls: 0 };
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n, loaders: offlineLoaders(net) });
    await res.prefetch({ schedule: (fn) => fn() });
    net.offline = true;
    net.calls = 0;
    await res.prepare('probe');
    assertEqual(net.calls, 0, 'no loader called');
    assertTrue(Boolean(document.querySelector('template[data-tpl="js/modules/probe/resources/view.html"]')));
    assertEqual(probeMargin(), '3px');
    assertEqual(document.querySelectorAll(`link[href="${FIX('style.css')}"]`).length, 1, 'no second link');
    assertEqual(i18n.t('modules.probe.col'), 'Spalte');
    cleanup();
  });

  test('prefetch waits for schedule() and settles despite failures; prepare retries them', async () => {
    cleanup();
    const net = { offline: true, calls: 0 };
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n(), loaders: offlineLoaders(net) });
    let scheduled = null;
    const done = res.prefetch({ schedule: (fn) => { scheduled = fn; } });
    assertEqual(net.calls, 0, 'nothing before idle');
    scheduled();
    await done;
    assertTrue(net.calls > 0);
    assertEqual(document.documentElement.dataset.moduleResourcesPrefetched, '1', 'marked although failed');
    assertEqual(document.querySelectorAll(`link[href="${FIX('style.css')}"]`).length, 0, 'failed link removed');
    net.offline = false;
    await res.prepare('probe');
    assertEqual(probeMargin(), '3px');
    cleanup();
  });

  test('prefetch keeps at most `concurrency` modules in flight', async () => {
    cleanup();
    const manifest = Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => [id, { templates: `${id}.html`, files: {} }]));
    let inFlight = 0;
    let peak = 0;
    const fetchDoc = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return document.implementation.createHTMLDocument('');
    };
    const res = new ModuleResources({ manifest, i18n: makeI18n(), loaders: { fetchDocument: fetchDoc } });
    await res.prefetch({ schedule: (fn) => fn(), concurrency: 2 });
    assertEqual(peak, 2);
    cleanup();
  });

  test('prefetch warms handbook and references of the active language; the help panel then needs no network', async () => {
    cleanup();
    const net = { offline: false, calls: 0 };
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n('de'), loaders: offlineLoaders(net) });
    await res.prefetch({ schedule: (fn) => fn() });
    net.offline = true;
    net.calls = 0;
    assertEqual((await res.help('probe', 'de')).sections.overview.de.title, 'Überblick');
    assertDeepEqual((await res.references('probe')).map((r) => r.id), ['melzer-2019', 'nelson-1984']);
    assertEqual(net.calls, 0, 'no loader called');
    cleanup();
  });

  test('help offline: a handbook already loaded in another language stands in', async () => {
    const net = { offline: false, calls: 0 };
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n('de'), loaders: offlineLoaders(net) });
    await res.help('probe', 'de');
    net.offline = true;
    assertEqual((await res.help('probe', 'en')).sections.overview.de.title, 'Überblick');
    net.offline = false;
    assertEqual((await res.help('probe', 'en')).sections.overview.en.title, 'Overview', 'online again: the real language');
    const cold = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n('de'), loaders: offlineLoaders({ offline: true, calls: 0 }) });
    let threw = false;
    try { await cold.help('probe', 'en'); } catch { threw = true; }
    assertTrue(threw, 'nothing loaded: the failure stands');
  });

  test('prefetchTexts(lang) warms the texts of every module in that language without switching', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const net = { offline: false, calls: 0 };
    const res = new ModuleResources({ manifest: MANIFEST, i18n, loaders: offlineLoaders(net) });
    let scheduled = null;
    const done = res.prefetchTexts(['en'], { schedule: (fn) => { scheduled = fn; } });
    assertEqual(net.calls, 0, 'nothing before idle');
    scheduled();
    await done;
    assertEqual(i18n.getLanguage(), 'de');
    assertEqual(i18n._resolve('modules.probe.col', 'en'), 'Column');
    assertEqual(document.documentElement.dataset.moduleTextsPrefetched, '1');
    net.offline = true;
    net.calls = 0;
    await res.loadLanguage('en');
    assertEqual(net.calls, 0, 'switch needs no network');
    cleanup();
  });

  test('after prefetch a language switch warms the handbook of every module in the new language', async () => {
    cleanup();
    const net = { offline: false, calls: 0 };
    const res = new ModuleResources({ manifest: MANIFEST, i18n: makeI18n('de'), loaders: offlineLoaders(net) });
    await res.prefetch({ schedule: (fn) => fn() });
    await res.loadLanguage('en');
    for (let i = 0; i < 50 && !res._help.has('probe:en'); i++) await new Promise((r) => setTimeout(r, 10));
    await res._help.get('probe:en');
    net.offline = true;
    assertEqual((await res.help('probe', 'en')).sections.overview.en.title, 'Overview');
    cleanup();
  });

  test('after prefetch a language switch warms the texts of every module in the new language', async () => {
    cleanup();
    const i18n = makeI18n('de');
    const res = new ModuleResources({ manifest: MANIFEST, i18n });
    await res.prefetch({ schedule: (fn) => fn() });
    await res.loadLanguage('en');
    // Not awaited by loadLanguage (the switch must not wait for every module): poll.
    for (let i = 0; i < 50 && i18n._resolve('modules.probe.col', 'en') === undefined; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assertEqual(i18n._resolve('modules.probe.col', 'en'), 'Column');
    cleanup();
  });
});
