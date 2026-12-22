/**
 * ExamplesRegistry: Beispiele der Module in neuer Form (Katalog EXAMPLES /
 * EXAMPLE_REFS, resources/examples/ über ModuleResources.url).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, beforeEach, afterEach } from '../test-utils.js';
import { ExamplesRegistry, csvPayloadToWorksheetState } from '../../js/core/examples-registry.js';

const CATALOG = { examples: { 'neu-p': 'neu', 'neu-csv': 'neu', 'neu-ws': 'neu' }, exampleRefs: { 'neu-csv': ['andere'], 'alt-1': ['neu'] } };
const RESOURCES = { url: (id, file) => (id === 'neu' ? `mod/neu/${file}` : undefined) };
const NEU_FILE = { $schema: 'x', examples: [
  { id: 'neu-p', type: 'project', title: { de: 'P', en: 'P' }, file: 'projects/p.json', format: 'json' },
  { id: 'neu-csv', type: 'dataset', title: { de: 'C', en: 'C' }, file: 'd.csv', format: 'csv' },
  { id: 'neu-ws', type: 'project', title: { de: 'W', en: 'W' }, file: 'projects/w.json', format: 'json' },
] };

let originalFetch;
let calls;
function stubFetch(responses) {
  calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    const entry = responses[url];
    if (!entry) throw new Error(`Unexpected fetch: ${url}`);
    if (entry.reject) throw new Error('network down');
    return { ok: entry.ok !== false, status: entry.ok === false ? 404 : 200, json: async () => structuredClone(entry.json), text: async () => entry.text };
  };
}

function makeRegistry() {
  const reg = new ExamplesRegistry({ resources: RESOURCES, catalog: CATALOG });
  reg.setCatalog({ examples: [{ id: 'alt-1', type: 'project', modules: ['histogram'], file: 'projects/a.json', format: 'json' }] });
  return reg;
}

suite('ExamplesRegistry: Beispiele der neuen Form', () => {
  beforeEach(() => { originalFetch = globalThis.fetch; });
  afterEach(() => { globalThis.fetch = originalFetch; });

  test('hasExamples kennt Besitzer und Nutzer aus dem Katalog, ohne zu laden', () => {
    stubFetch({});
    const reg = makeRegistry();
    assertTrue(reg.hasExamples('neu'));
    assertTrue(reg.hasExamples('andere'));
    assertEqual(reg.hasExamples('kano'), false);
    assertDeepEqual(calls, []);
  });

  test('get lädt examples.json des Besitzers einmal; modules = Besitzer + exampleRefs; ohne $schema', async () => {
    stubFetch({ 'mod/neu/examples/examples.json': { json: NEU_FILE } });
    const reg = makeRegistry();
    const [a, b] = await Promise.all([reg.get('neu-csv'), reg.get('neu-p')]);
    assertDeepEqual(a.modules, ['neu', 'andere']);
    assertDeepEqual(b.modules, ['neu']);
    assertEqual(calls.length, 1);
    assertEqual(reg.peek('neu-p').id, 'neu-p', 'nach dem Laden bekannt');
    assertEqual(await reg.get('gibt-es-nicht'), undefined);
  });

  test('Fehlschlag beim Laden von examples.json wird nicht gespeichert', async () => {
    stubFetch({ 'mod/neu/examples/examples.json': { reject: true } });
    const reg = makeRegistry();
    let threw = false;
    try { await reg.get('neu-p'); } catch { threw = true; }
    assertTrue(threw);
    stubFetch({ 'mod/neu/examples/examples.json': { json: NEU_FILE } });
    assertEqual((await reg.get('neu-p')).id, 'neu-p');
  });

  test('getForModule: ein kaputtes examples.json warnt und wird übersprungen', async () => {
    stubFetch({ 'mod/neu/examples/examples.json': { reject: true } });
    const reg = makeRegistry();
    const warn = console.warn; const warned = [];
    console.warn = (...a) => warned.push(a.join(' '));
    try {
      const list = await reg.getForModule('neu');
      assertDeepEqual(list.map((e) => e.id), ['alt-1']);
      assertTrue(warned.some((w) => w.includes('[examples]') && w.includes('neu-p')));
    } finally { console.warn = warn; }
  });

  test('getForModule vereint Index, eigene Beispiele und exampleRefs, ohne Doppel', async () => {
    stubFetch({ 'mod/neu/examples/examples.json': { json: NEU_FILE } });
    const reg = makeRegistry();
    assertDeepEqual((await reg.getForModule('neu')).map((e) => e.id), ['alt-1', 'neu-p', 'neu-csv', 'neu-ws']);
    assertDeepEqual((await reg.getForModule('andere')).map((e) => e.id), ['neu-csv']);
    assertDeepEqual((await reg.getForModule('histogram')).map((e) => e.id), ['alt-1']);
    assertDeepEqual(reg.peek('alt-1').modules, ['histogram', 'neu'], 'Index-Eintrag mit exampleRefs ergänzt');
  });

  test('load: Datei über ModuleResources.url; shared/-Worksheet unter ./examples/; worksheetKey', async () => {
    stubFetch({
      'mod/neu/examples/examples.json': { json: NEU_FILE },
      'mod/neu/examples/projects/p.json': { json: { sourceWorksheetFile: 'shared/worksheets/pizza.json' } },
      './examples/shared/worksheets/pizza.json': { json: { sheets: [{ id: 's1' }] } },
      'mod/neu/examples/projects/w.json': { json: { sourceWorksheetFile: 'eigen.json' } },
      'mod/neu/examples/eigen.json': { json: { sheets: [] } },
      'mod/neu/examples/d.csv': { text: 'a,b\n1,2\n' },
    });
    const reg = makeRegistry();
    const p = await reg.load('neu-p');
    assertEqual(p.worksheetKey, 'shared/worksheets/pizza.json');
    assertDeepEqual(p.data.sourceWorksheetData, { sheets: [{ id: 's1' }] });
    assertEqual(p.data.sourceWorksheetFile, undefined);
    assertEqual((await reg.load('neu-ws')).worksheetKey, 'modules/neu/eigen.json');
    const csv = await reg.load('neu-csv');
    assertEqual(csv.worksheetKey, 'modules/neu/d.csv');
    assertEqual(csv.data.columns[0].name, 'a');
  });

  test('load: file unter shared/ liegt in ./examples/; worksheetKey gleich dem eines Analysebeispiels', async () => {
    const file = { examples: [
      { id: 'neu-ws', type: 'project', file: 'shared/worksheets/pizza.json', format: 'json' },
      { id: 'neu-p', type: 'project', file: 'projects/p.json', format: 'json' },
    ] };
    stubFetch({
      'mod/worksheet/examples/examples.json': { json: file },
      './examples/shared/worksheets/pizza.json': { json: { sheets: [{ id: 's1' }] } },
      'mod/worksheet/examples/projects/p.json': { json: { sourceWorksheetFile: 'shared/worksheets/pizza.json' } },
    });
    const reg = new ExamplesRegistry({
      resources: { url: (id, f) => `mod/${id}/${f}` },
      catalog: { examples: { 'neu-ws': 'worksheet', 'neu-p': 'worksheet' }, exampleRefs: {} },
    });
    const ws = await reg.load('neu-ws');
    assertDeepEqual(ws.data, { sheets: [{ id: 's1' }] });
    assertEqual(ws.worksheetKey, 'shared/worksheets/pizza.json');
    assertEqual((await reg.load('neu-p')).worksheetKey, ws.worksheetKey);
  });

  test('load: Datei fehlt in #module-resources → Fehler mit Pfad', async () => {
    stubFetch({ 'mod/neu/examples/examples.json': { json: NEU_FILE } });
    const reg = new ExamplesRegistry({
      resources: { url: (id, file) => (file === 'examples/examples.json' ? 'mod/neu/examples/examples.json' : undefined) },
      catalog: CATALOG,
    });
    let msg = '';
    try { await reg.load('neu-p'); } catch (e) { msg = e.message; }
    assertTrue(msg.includes('neu: examples/projects/p.json fehlt in #module-resources'), msg);
  });

  test('alte Form unverändert: ./examples/<file>, worksheetKey = sourceWorksheetFile', async () => {
    stubFetch({
      './examples/projects/a.json': { json: { sourceWorksheetFile: 'shared/worksheets/w.json' } },
      './examples/shared/worksheets/w.json': { json: { sheets: [] } },
    });
    const reg = makeRegistry();
    assertEqual((await reg.load('alt-1')).worksheetKey, 'shared/worksheets/w.json');
  });

  const OFFLINE_SET = () => ({
    'mod/neu/examples/examples.json': { json: NEU_FILE },
    'mod/neu/examples/projects/p.json': { json: { sourceWorksheetFile: 'shared/worksheets/pizza.json' } },
    './examples/shared/worksheets/pizza.json': { json: { sheets: [{ id: 's1' }] } },
    'mod/neu/examples/projects/w.json': { json: { sourceWorksheetFile: 'eigen.json' } },
    'mod/neu/examples/eigen.json': { json: { sheets: [] } },
    'mod/neu/examples/d.csv': { text: 'a,b\n1,2\n' },
    './examples/projects/a.json': { json: { title: 'alt' } },
    'mod/neu/examples/texts.en.json': { json: { texts: { a: 'A-en' } } },
    './examples/texts.en.json': { json: { texts: { alt: 'old' } } },
  });

  /** Registry over the offline set with a switchable language. */
  const localized = (files, lang) => {
    stubFetch(files);
    const reg = new ExamplesRegistry({ resources: RESOURCES, catalog: CATALOG, language: lang });
    reg.setCatalog({ examples: [
      { id: 'alt-1', type: 'project', modules: ['histogram'], file: 'projects/a.json', format: 'json' },
      { id: 'gen', type: 'generator', modules: ['histogram'], generator: { algorithm: 'normal', params: { n: 2, name: 'alt' } } },
    ] });
    return reg;
  };

  test('load translates the texts with the table of the file: module, shared, CSV, generator', async () => {
    const files = OFFLINE_SET();
    files['mod/neu/examples/projects/p.json'].json = { title: 'Titel', kind: 'open', sourceWorksheetFile: 'shared/worksheets/pizza.json' };
    files['./examples/shared/worksheets/pizza.json'].json = { sheets: [{ id: 's1', name: 'Fahrer', values: ['Früh', 'Früh', 3, null] }] };
    files['mod/neu/examples/texts.en.json'].json = { texts: { Titel: 'Title', a: 'A-en' } };
    files['./examples/texts.en.json'].json = { texts: { Fahrer: 'Driver', Früh: 'Early', alt: 'old' } };
    const reg = localized(files, () => 'en');
    const p = await reg.load('neu-p');
    assertDeepEqual(p.data, { title: 'Title', kind: 'open', sourceWorksheetData: { sheets: [{ id: 's1', name: 'Driver', values: ['Early', 'Early', 3, null] }] } });
    assertEqual(p.worksheetKey, 'shared/worksheets/pizza.json', 'the dedup key does not depend on the language');
    assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'A-en');
    assertEqual((await reg.load('alt-1')).data.title, 'old');
    assertEqual((await reg.load('gen')).data.columns[0].name, 'old');
  });

  test('load asks for the language on every call; German needs no table', async () => {
    let lang = 'de';
    const reg = localized(OFFLINE_SET(), () => lang);
    assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'a');
    assertTrue(!calls.some((url) => url.includes('texts.')), 'no table read for German');
    lang = 'en';
    assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'A-en');
    lang = 'de';
    assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'a', 'the cached file stays untranslated');
  });

  test('load: an unreadable table warns and leaves the example in German', async () => {
    const files = OFFLINE_SET();
    files['mod/neu/examples/texts.en.json'] = { reject: true };
    const reg = localized(files, () => 'en');
    const warn = console.warn; const warned = [];
    console.warn = (...a) => warned.push(a.join(' '));
    try {
      assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'a');
      assertTrue(warned.some((w) => w.includes('texts.en.json')));
    } finally { console.warn = warn; }
  });

  test('csvPayloadToWorksheetState names the sheet in the given language', () => {
    const csv = { columns: [{ name: 'x', type: 'numeric', values: [1] }] };
    const meta = { title: { de: 'Bolzen', en: 'Bolts' } };
    assertEqual(csvPayloadToWorksheetState(csv, meta).sheets[0].name, 'Bolzen');
    assertEqual(csvPayloadToWorksheetState(csv, meta, 'en').sheets[0].name, 'Bolts');
  });

  test('prefetch warms every example file (worksheet references included); load then needs no network', async () => {
    stubFetch(OFFLINE_SET());
    const reg = makeRegistry();
    await reg.prefetch({ schedule: (fn) => fn() });
    assertEqual(new Set(calls).size, calls.length, 'each file fetched once');
    assertEqual(calls.length, 9, 'seven example files and two text tables');
    stubFetch({});
    const p = await reg.load('neu-p');
    assertDeepEqual(p.data.sourceWorksheetData, { sheets: [{ id: 's1' }] });
    assertEqual(p.worksheetKey, 'shared/worksheets/pizza.json');
    assertEqual((await reg.load('neu-ws')).worksheetKey, 'modules/neu/eigen.json');
    assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'a');
    assertEqual((await reg.load('alt-1')).data.title, 'alt');
    assertDeepEqual((await reg.getForModule('neu')).map((e) => e.id), ['alt-1', 'neu-p', 'neu-csv', 'neu-ws']);
    assertDeepEqual(calls, [], 'no fetch after the prefetch');
  });

  test('load hands out a fresh copy: a second load of a warmed example is not mutated by the first', async () => {
    stubFetch(OFFLINE_SET());
    const reg = makeRegistry();
    const first = await reg.load('neu-p');
    first.data.sourceWorksheetData.sheets.push({ id: 'changed' });
    const second = await reg.load('neu-p');
    assertDeepEqual(second.data.sourceWorksheetData, { sheets: [{ id: 's1' }] });
    assertEqual(second.data.sourceWorksheetFile, undefined);
    assertTrue(first.data !== second.data);
  });

  test('prefetch waits for schedule() and settles despite failures; load retries', async () => {
    stubFetch({ ...OFFLINE_SET(), 'mod/neu/examples/d.csv': { reject: true } });
    const reg = makeRegistry();
    let scheduled = null;
    const done = reg.prefetch({ schedule: (fn) => { scheduled = fn; } });
    assertDeepEqual(calls, [], 'nothing before idle');
    scheduled();
    await done;
    stubFetch({ 'mod/neu/examples/d.csv': { text: 'x\n3\n' } });
    assertEqual((await reg.load('neu-csv')).data.columns[0].name, 'x');
  });

  test('prefetch keeps at most `concurrency` files in flight', async () => {
    const set = OFFLINE_SET();
    let inFlight = 0;
    let peak = 0;
    globalThis.fetch = async (url) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      const entry = set[url];
      return { ok: true, status: 200, json: async () => structuredClone(entry.json), text: async () => entry.text };
    };
    const reg = makeRegistry();
    await reg.prefetch({ schedule: (fn) => fn(), concurrency: 2 });
    assertEqual(peak, 2);
  });

  test('Standard-Katalog ist der eingecheckte: sipoc-Beispiele gehören sipoc', async () => {
    const { EXAMPLES } = await import('../../js/modules/catalog.generated.js');
    assertEqual(EXAMPLES['sipoc-pizza-lieferprozess'], 'sipoc');
    assertEqual(EXAMPLES['sipoc-hubschrauber-flyer'], 'sipoc');
    assertEqual(EXAMPLES['dmaic-calendar-pizza-projekt'], 'dmaic-calendar');
  });
});
