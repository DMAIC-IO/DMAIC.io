/**
 * Pinned table tiles (js/pages/dashboard/tiles/pinned-table.tile.js) through the
 * real tile host: every case of the spec, above all that a single value never
 * turns into another one.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { mountTile } from './tile-test-utils.js';
import tiles, { shortNumber } from '../../js/pages/dashboard/tiles/pinned-table.tile.js';
import { neededHostTiles } from '../../js/pages/dashboard/tiles/index.js';
import { enumerateTiles, loadTileModules } from '../../js/pages/dashboard/enumerate-tiles.js';
import { registerReader } from '../../js/core/source-reader.js';

const [whole, single] = tiles;
const LABELS = {
  de: { index: 'Index', value: 'Wert', a: 'Fähigkeit', b: 'Anteil' },
  en: { index: 'Index', value: 'Value', a: 'Capability', b: 'Share' },
};
const table = (rows, { valueLabel } = {}) => ({ t }) => ({
  title: 'Indizes',
  columns: [{ key: 'index', label: t('index'), type: 'text' }, { key: 'value', label: valueLabel ?? t('value'), type: 'numeric' }],
  rows: rows(t),
});
const ROWS = (t) => [[t('a'), 1.23456], [t('b'), 20]];
const PIN = { source: 'src', table: 'x', params: {}, lang: 'de', title: 'Alter Name', value: null };
const VALUE = { ...PIN, value: { column: 'value', label: 'Wert', row: { index: 'Fähigkeit' } } };

/** Services and tile args around one pin `table:1`. */
function setup({ pin = PIN, build = table(ROWS), lang = 'de', sources = [{ instanceId: 'src', moduleId: 'm', title: 'Welle' }], loadTables } = {}) {
  const values = { 'dashboard.tables': { 'table:1': pin }, phases: {} };
  const stateManager = { get: (p) => values[p], getModuleState: () => null };
  registerReader(stateManager, () => ({}), async () => false);
  const i18n = {
    t: (k, p) => (p ? `${k} ${Object.values(p).join()}` : k), getLanguage: () => lang, loadLanguage: async () => {},
    tf: (_prefix, l) => (k) => LABELS[l]?.[k] ?? k,
  };
  const tableServices = {
    stateManager, i18n,
    instances: { list: () => sources, withModel: async (_id, fn) => fn({}) },
    moduleRegistry: { loadTables: loadTables ?? (async () => ({ x: build })) },
    moduleResources: { loadTexts: async () => {} },
  };
  const render = (settings = { maxRows: 10 }) => mountTile(pin.value ? single : whole, {
    tileId: 'table:1', instanceId: null, state: null, settings, i18n, theme: 'light', chartManager: null, stateManager, tableServices,
  });
  return { render, stateManager, i18n, instances: tableServices.instances };
}

const texts = (host, selector) => [...host.querySelectorAll(selector)].map((e) => e.textContent);
const empty = (host) => host.querySelector('.dashboard-area__empty')?.textContent ?? null;
const shown = (host) => [host.querySelector('.dashboard-pinned__value')?.textContent, host.querySelector('.dashboard-pinned__name')?.textContent];

suite('Pinned table: whole table', () => {
  test('shows caption, headings and short numbers', async () => {
    const host = await setup().render();
    assertDeepEqual(texts(host, 'th'), ['Index', 'Wert']);
    assertDeepEqual(texts(host, 'td'), ['Fähigkeit', '1,235', 'Anteil', '20']);
    assertEqual(host.querySelector('.dashboard-pinned__caption').textContent, 'Indizes');
    assertEqual(host.querySelector('.dashboard-pinned__more'), null);
  });

  test('cuts a long table and says how many rows follow', async () => {
    const f = setup({ build: table(() => Array.from({ length: 1210 }, (_, i) => [`R${i}`, i])) });
    const host = await f.render();
    assertEqual(host.querySelectorAll('tbody tr').length, 10);
    assertEqual(host.querySelector('.dashboard-pinned__more').textContent, 'dashboard.pinned.more 1.200');
    const all = await setup().render({ maxRows: 1 });
    assertEqual(all.querySelector('.dashboard-pinned__more').textContent, 'dashboard.pinned.moreOne 1');
  });

  test('in the language of the interface', async () => {
    const host = await setup({ lang: 'en' }).render();
    assertDeepEqual(texts(host, 'th'), ['Index', 'Value']);
    assertEqual(texts(host, 'td')[1], '1.235');
  });

  test('no result, deleted source', async () => {
    assertEqual(empty(await setup({ build: () => null }).render()), 'dashboard.pinned.noResult');
    assertEqual(empty(await setup({ sources: [] }).render()), 'dashboard.pinned.deleted');
  });

  test('code of the source not loaded: the placeholder of the host', async () => {
    const error = console.error;
    console.error = () => {};
    let failed = false;
    try { await setup({ loadTables: async () => { throw new Error('offline'); } }).render(); } catch { failed = true; } finally { console.error = error; }
    assertTrue(failed);
  });
});

suite('Pinned table: single value', () => {
  test('shows the number and what it is', async () => {
    assertDeepEqual(shown(await setup({ pin: VALUE }).render()), ['1,235', 'Fähigkeit · Wert']);
  });

  test('after a language switch the same value under translated names', async () => {
    assertDeepEqual(shown(await setup({ pin: VALUE, lang: 'en' }).render()), ['1.235', 'Capability · Value']);
  });

  test('a table sorted differently in the other language: the value and the names of the pin', async () => {
    const build = table((t) => [[t('a'), 1.5], [t('b'), 20]].sort((x, y) => (x[0] < y[0] ? -1 : 1)));
    assertDeepEqual(shown(await setup({ pin: VALUE, build, lang: 'de' }).render()), ['1,5', 'Fähigkeit · Wert']);
    assertDeepEqual(shown(await setup({ pin: VALUE, build, lang: 'en' }).render()), ['1.5', 'Fähigkeit · Wert']);
  });

  test('follows its row when others are added', async () => {
    const build = table((t) => [['Neu', 9], ...ROWS(t)]);
    assertEqual(shown(await setup({ pin: VALUE, build }).render())[0], '1,235');
  });

  test('a renamed row, a row twice and another heading show a text instead of a value', async () => {
    for (const lang of ['de', 'en']) {
      const gone = await setup({ pin: VALUE, lang, build: table((t) => [['Fähigkeit 2', 9], [t('b'), 20]]) }).render();
      assertEqual(empty(gone), 'dashboard.pinned.row Fähigkeit');
      assertEqual(gone.querySelector('.dashboard-pinned__value'), null);
      const twice = await setup({ pin: VALUE, lang, build: table((t) => [[t('a'), 1], [t('a'), 2]]) }).render();
      assertEqual(empty(twice), 'dashboard.pinned.ambiguous Fähigkeit');
      const column = await setup({ pin: VALUE, lang, build: table(ROWS, { valueLabel: 'Anderer' }) }).render();
      assertEqual(empty(column), 'dashboard.pinned.column Wert');
    }
  });

  test('a missing number is a dash; no result, deleted source', async () => {
    assertEqual(shown(await setup({ pin: VALUE, build: table((t) => [[t('a'), null], [t('b'), 1]]) }).render())[0], '–');
    assertEqual(empty(await setup({ pin: VALUE, build: () => null }).render()), 'dashboard.pinned.noResult');
    assertEqual(empty(await setup({ pin: VALUE, sources: [] }).render()), 'dashboard.pinned.deleted');
  });

  test('short numbers keep the integer part', () => {
    assertDeepEqual([123456.7, 1234.4, 0.000123456, -1.23456, 0].map((v) => shortNumber(v, 'en')), ['123,457', '1,234', '0.0001235', '-1.235', '0']);
  });
});

suite('Pinned table: enumeration and loading', () => {
  test('loaded only while the project has pins', () => {
    const ids = (pins) => neededHostTiles({ get: () => pins }).map((h) => h.id);
    assertDeepEqual(ids(undefined), ['zeg-timeline']);
    assertDeepEqual(ids({}), ['zeg-timeline']);
    assertDeepEqual(ids({ 'table:1': PIN }), ['zeg-timeline', 'pinned-table']);
  });

  test('a tile per pin, titled after the source; it stays when the source is deleted', async () => {
    const titles = async (o) => {
      const f = setup(o);
      const host = neededHostTiles(f.stateManager).filter((h) => h.id === 'pinned-table');
      const { tileModules } = await loadTileModules({ hasTile: () => false }, {}, host);
      return enumerateTiles(tileModules, f).map((d) => [d.id, d.title, d.tile.kind, d.isPin, d.kind]);
    };
    assertDeepEqual(await titles({}), [['table:1', 'Welle', 'pinned-table', true, null]]);
    assertDeepEqual(await titles({ pin: VALUE, sources: [{ instanceId: 'src', moduleId: 'm', title: '' }] }), [['table:1', 'modules.m.name', 'pinned-value', true, null]]);
    assertDeepEqual(await titles({ sources: [] }), [['table:1', 'Alter Name', 'pinned-table', true, null]]);
  });
});
