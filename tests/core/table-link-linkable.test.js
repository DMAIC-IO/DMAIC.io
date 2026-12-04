/**
 * Contract of linkable tables: the descriptor with column keys, the module
 * hook `tables`, reading a model without saving, texts in a fixed language.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertRejects } from '../test-utils.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';
import { linkable } from '../../js/core/table-link/linkable.js';
import { ModuleRegistry } from '../../js/core/module-registry.js';
import { I18n } from '../../js/core/i18n.js';
import { Doc, setup } from '../helpers/instances-setup.js';

const load = () => Promise.resolve({ default: {} });
const table = (columns) => ({ title: 'T', columns, rows: [] });

suite('table-link contract: descriptor', () => {
  test('checkTableDescriptor keeps key and role', () => {
    const d = checkTableDescriptor(table([{ label: 'A', type: 'text', key: 'a', role: 'categorical' }, { label: 'B', type: 'text' }]));
    assertDeepEqual(d.columns, [{ label: 'A', type: 'text', key: 'a', role: 'categorical' }, { label: 'B', type: 'text' }]);
  });

  test('duplicate column keys throw', () => {
    assertThrows(() => checkTableDescriptor(table([{ label: 'A', type: 'text', key: 'a' }, { label: 'B', type: 'text', key: 'a' }])));
  });

  test('linkable adds the link and keeps null', () => {
    const link = { table: 'stats', params: {} };
    assertEqual(linkable(null, link), null);
    assertDeepEqual(linkable(table([{ label: 'A', type: 'text', key: 'a' }]), link).link, link);
  });

  test('linkable rejects a column without key', () => {
    assertThrows(() => linkable(table([{ label: 'A', type: 'text' }]), { table: 'stats', params: {} }));
  });
});

suite('table-link contract: module hook tables', () => {
  test('null without the hook, loaded once with it', async () => {
    const reg = new ModuleRegistry();
    const tables = { stats: () => null };
    let calls = 0;
    reg.register({ id: 'a', phase: 'data', load, tables: () => { calls++; return Promise.resolve({ default: tables }); } });
    reg.register({ id: 'b', phase: 'data', load });
    assertEqual(await reg.loadTables('b'), null);
    assertEqual(await reg.loadTables('unknown'), null);
    assertEqual(await reg.loadTables('a'), tables);
    assertEqual(await reg.loadTables('a'), tables);
    assertEqual(calls, 1);
  });
});

suite('table-link contract: instances.withModel', () => {
  test('sees the unsaved model of a mounted instance', async () => {
    const { svc } = setup({ live: new Map([['d1', { model: Doc.fromJSON({ _schema: { version: '1.0' }, n: 4 }) }]]), states: { d1: { _schema: { version: '1.0' }, n: 1 } } });
    assertEqual(await svc.withModel('d1', (m) => m.n), 4);
  });

  test('reads the saved state of an unmounted instance and never writes', async () => {
    const { svc, sm } = setup({ states: { d1: { old: 7 } } });
    assertEqual(await svc.withModel('d1', (m) => m.n), 7);
    assertDeepEqual(sm.getModuleState('d1'), { old: 7 });
  });

  test('unknown instance rejects', async () => {
    const { svc } = setup();
    await assertRejects(() => svc.withModel('nope', () => 1));
  });
});

suite('table-link contract: texts in a fixed language', () => {
  test('tf with a language ignores the active one', () => {
    const i18n = new I18n('de');
    i18n.mergeModule('x', 'de', { title: 'Titel {n}' });
    i18n.mergeModule('x', 'en', { title: 'Title {n}' });
    assertEqual(i18n.tf('modules.x', 'en')('title', { n: 1 }), 'Title 1');
    assertEqual(i18n.tf('modules.x')('title', { n: 1 }), 'Titel 1');
  });
});
