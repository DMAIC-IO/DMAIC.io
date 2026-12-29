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
function setup({ pin = PIN, build = table(ROWS), lang = 'de', sources = [{ instanceId: 'src', moduleId: 'm', title: 'Welle' }], loadTables, states = [] } = {}) {
  const values = { 'dashboard.tables': { 'table:1': pin }, phases: { measure: [{ instanceId: 'src', moduleId: 'm', tableSnapshots: { x: states } }] } };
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

/** A remembered state of the table and pins that compare with it. */
const STATE = {
  id: 's1', name: 'before', table: 'x', params: {}, lang: 'de', date: '2026-12-25T12:00:00.000Z', title: 'Indizes', rowId: ['index'],
  columns: [{ key: 'index', label: 'Index', type: 'text' }, { key: 'value', label: 'Wert', type: 'numeric' }],
  rows: [['Fähigkeit', 1], ['Weg', 3]],
};
const COMPARE = { id: 's1', date: STATE.date };
const lines = (host) => [...host.querySelectorAll('.dashboard-pinned__note')].map((e) => e.textContent);

suite('Pinned table: compared with a state', () => {
  test('whole table: today with the earlier value, new and gone rows, in the language of the state', async () => {
    for (const lang of ['de', 'en']) {
      const host = await setup({ pin: { ...PIN, compare: COMPARE }, states: [STATE], lang }).render();
      assertDeepEqual(texts(host, 'th'), ['Index', 'Wert']);
      const rows = [...host.querySelectorAll('tbody tr')].map((tr) => [...tr.cells].map((td) => [...td.querySelectorAll('span')].map((s) => s.textContent)));
      assertDeepEqual(rows.map((r) => r[0]), [['Fähigkeit'], ['Anteil', 'common.tableExport.snapshot.state.added'], ['Weg', 'common.tableExport.snapshot.state.removed']]);
      assertEqual(rows[0][1][0], lang === 'de' ? '1,235' : '1.235');
      assertTrue(rows[0][1][1].startsWith('common.tableExport.snapshot.beforeDiff 1,'), rows[0][1][1]);
      assertEqual(host.querySelectorAll('.table-compare__cell--changed').length, 1);
      assertEqual(lines(host).length, lang === 'de' ? 1 : 2, 'summary, and the language if it differs');
      assertTrue(lines(host)[0].includes('(before)'));
    }
  });

  test('whole table: cut like without a comparison; not comparable leaves the text', async () => {
    const cut = await setup({ pin: { ...PIN, compare: COMPARE }, states: [STATE] }).render({ maxRows: 1 });
    assertEqual(cut.querySelectorAll('tbody tr').length, 1);
    assertEqual(cut.querySelector('.dashboard-pinned__more').textContent, 'dashboard.pinned.more 2');
    const other = await setup({ pin: { ...PIN, compare: COMPARE }, states: [{ ...STATE, rowId: ['value'] }] }).render();
    assertEqual(other.querySelector('table'), null);
    assertTrue(lines(other)[0].startsWith('common.tableExport.snapshot.otherRows'));
  });

  test('a deleted state: the table or value of today and a note, never another state', async () => {
    const states = [{ ...STATE, id: 's2' }];
    const table = await setup({ pin: { ...PIN, compare: COMPARE }, states }).render();
    assertDeepEqual(texts(table, 'td'), ['Fähigkeit', '1,235', 'Anteil', '20']);
    assertTrue(lines(table)[0].startsWith('dashboard.pinned.stateDeleted'));
    const value = await setup({ pin: { ...VALUE, compare: COMPARE }, states }).render();
    assertEqual(shown(value)[0], '1,235');
    assertEqual(value.querySelector('.dashboard-pinned__before'), null);
    assertTrue(lines(value)[0].startsWith('dashboard.pinned.stateDeleted'));
  });

  test('single value: before and difference, in either language of the interface', async () => {
    const pin = { ...VALUE, compare: COMPARE };
    const before = (host) => host.querySelector('.dashboard-pinned__before')?.textContent;
    const de = await setup({ pin, states: [STATE] }).render();
    assertDeepEqual(shown(de), ['1,235', 'Fähigkeit · Wert']);
    assertEqual(before(de), 'common.tableExport.snapshot.beforeDiff 1,+0,2346');
    assertTrue(lines(de)[0].startsWith('dashboard.pinned.state ') && lines(de)[0].includes('(before)'), lines(de)[0]);
    const en = await setup({ pin, states: [STATE], lang: 'en' }).render();
    assertDeepEqual([shown(en), before(en)], [['1.235', 'Capability · Value'], 'common.tableExport.snapshot.beforeDiff 1,+0.2346']);
    const near = await setup({ pin, states: [{ ...STATE, rows: [['Fähigkeit', 1.234561]] }] }).render();
    assertDeepEqual([shown(near)[0], before(near).split(' ')[1]], ['1,23456', '1,234561,-0,000001']);
  });

  test('single value: unchanged, empty then, not in the state', async () => {
    const pin = { ...VALUE, compare: COMPARE };
    const run = async (rows) => {
      const host = await setup({ pin, states: [{ ...STATE, rows }] }).render();
      return [host.querySelector('.dashboard-pinned__before')?.textContent ?? null, lines(host)[0].split(' ')[0]];
    };
    assertDeepEqual(await run([['Fähigkeit', 1.23456]]), ['dashboard.pinned.unchanged', 'dashboard.pinned.state']);
    assertDeepEqual(await run([['Fähigkeit', null]]), ['common.tableExport.snapshot.before –', 'dashboard.pinned.state']);
    assertDeepEqual(await run([['Weg', 1]]), [null, 'dashboard.pinned.notInState']);
    assertDeepEqual(await run([['Fähigkeit', 1], ['Fähigkeit', 2]]), [null, 'dashboard.pinned.notInState']);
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
    assertDeepEqual(await titles({ pin: { ...VALUE, compare: COMPARE } }), [['table:1', 'Welle', 'pinned-value-compared', true, null]]);
    assertDeepEqual(await titles({ pin: { ...PIN, compare: COMPARE } }), [['table:1', 'Welle', 'pinned-table', true, null]]);
    assertDeepEqual(await titles({ sources: [] }), [['table:1', 'Alter Name', 'pinned-table', true, null]]);
  });
});
