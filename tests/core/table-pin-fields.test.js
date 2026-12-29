/**
 * Fields of "to dashboard" (core/table-pin/pin-fields.js) and the flow behind
 * the menu item (core/table-pin/pin-flow.js) on the real template.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { PIN_FIELDS_TEMPLATE, pinFields } from '../../js/core/table-pin/pin-fields.js';
import { pinTable } from '../../js/core/table-pin/pin-flow.js';
import { valueChoices } from '../../js/core/table-pin/pins.js';

async function ensureTemplate() {
  if (document.querySelector(`template[data-tpl="${PIN_FIELDS_TEMPLATE}"]`)) return;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', PIN_FIELDS_TEMPLATE);
  tpl.innerHTML = await (await fetch(new URL(`../../${PIN_FIELDS_TEMPLATE}`, import.meta.url), { cache: 'no-cache' })).text();
  document.body.append(tpl);
}

const i18n = { t: (k, p) => (p?.name ? `${k}:${p.name}` : k), getLanguage: () => 'de' };
const col = (key, type) => ({ key, label: key.toUpperCase(), type });
const TABLE = { title: 'Indizes', columns: [col('index', 'text'), col('value', 'numeric'), col('lower', 'numeric')], rows: [['Cp', 1.5, 1], ['Cpk', 1.3, 1]] };
const ONE_ROW = { title: 'S', columns: [col('n', 'numeric'), col('mean', 'numeric')], rows: [[3, 2]], rowId: [] };
const NO_VALUE = { title: 'W', columns: [col('a', 'text'), col('b', 'text')], rows: [['x', 'y']] };

const pick = (node, value) => {
  const radio = node.querySelector(`input[value="${value}"]`);
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
};
const hidden = (node, ref) => node.querySelector(`[data-ref="${ref}"]`).hidden;

suite('table to dashboard: fields', () => {
  test('starts with the whole table; row and column only for a single value', async () => {
    await ensureTemplate();
    const f = pinFields({ title: 'Indizes', choices: valueChoices(TABLE), i18n });
    assertEqual(f.value(), null);
    assertTrue(hidden(f.node, 'row') && hidden(f.node, 'column'));
    pick(f.node, 'value');
    assertTrue(!hidden(f.node, 'row') && !hidden(f.node, 'column'));
    const [row, column] = f.node.querySelectorAll('select');
    assertDeepEqual([...row.options].map((o) => o.textContent), ['Cp', 'Cpk']);
    assertDeepEqual([...column.options].map((o) => o.textContent), ['VALUE', 'LOWER']);
    row.value = '1';
    assertDeepEqual(f.value(), { row: { index: 'Cpk' }, column: 'value' });
    for (const s of [row, column]) assertTrue(f.node.querySelector(`label[for="${s.id}"]`).hasAttribute('data-help-key'));
  });

  test('a table of one row asks only for the column', async () => {
    await ensureTemplate();
    const f = pinFields({ title: 'S', choices: valueChoices(ONE_ROW), i18n });
    pick(f.node, 'value');
    assertTrue(hidden(f.node, 'row') && !hidden(f.node, 'column'));
    assertDeepEqual(f.value(), { row: {}, column: 'n' });
  });
});

const STATES = [{ id: 's2', label: '26.12.2026 – after' }, { id: 's1', label: '25.12.2026' }];

suite('table to dashboard: compare with a state', () => {
  test('offered only with states, by default without comparison', async () => {
    await ensureTemplate();
    const none = pinFields({ title: 'Indizes', choices: valueChoices(TABLE), i18n });
    assertTrue(hidden(none.node, 'compare'));
    assertEqual(none.compare(), null);
    const f = pinFields({ title: 'Indizes', choices: valueChoices(TABLE), states: STATES, i18n });
    assertTrue(!hidden(f.node, 'compare'));
    const select = f.node.querySelector('#table-pin-compare');
    assertDeepEqual([...select.options].map((o) => o.textContent), ['common.tableExport.pin.compareNone', ...STATES.map((s) => s.label)]);
    assertEqual(f.compare(), null);
    select.value = '2';
    assertEqual(f.compare(), 's1');
  });

  test('a table without single values asks only for the state', async () => {
    await ensureTemplate();
    const f = pinFields({ title: 'W', choices: valueChoices(NO_VALUE), states: STATES, i18n });
    assertTrue(hidden(f.node, 'what') && hidden(f.node, 'row') && hidden(f.node, 'column') && !hidden(f.node, 'compare'));
    assertEqual(f.value(), null);
  });
});

/** The flow with a dialog that chooses `Cpk` or the whole table, and a task that returns `value`. */
function setup({ descriptor = TABLE, single = true, ok = true, completed = false, pins, outcome } = {}) {
  const store = { 'dashboard.tables': pins };
  const calls = { form: 0, start: [], notify: [], refocus: 0 };
  let extra = (_content) => {};
  const ui = {
    instanceId: 'src', i18n,
    notify: (message, type) => calls.notify.push([message, type]),
    dialog: {
      form: async ({ content, onConfirm }) => {
        calls.form += 1;
        if (single) { pick(content, 'value'); content.querySelector('select').value = '1'; }
        extra(content);
        if (ok) onConfirm(content);
        return ok;
      },
    },
    services: {
      stateManager: { get: (p) => store[p], set: (p, v) => { store[p] = v; }, isCompleted: () => completed },
      coreTasks: {
        start: async (name, args) => {
          calls.start.push([name, args]);
          const value = args.choice && { column: args.choice.column, label: 'VALUE', row: args.choice.row };
          return outcome ?? { status: 'done', value: { source: 'src', table: 'indices', params: {}, lang: 'de', title: 'Welle', value } };
        },
      },
    },
  };
  const run = () => pinTable({ ui, descriptor, link: { table: 'indices', params: {} }, refocus: () => { calls.refocus += 1; }, isGone: () => false });
  return { run, calls, services: ui.services, choose: (fn) => { extra = fn; }, pins: () => Object.entries(store['dashboard.tables'] ?? {}) };
}

suite('table to dashboard: flow', () => {
  test('stores the pin the task returns and says so', async () => {
    await ensureTemplate();
    const f = setup();
    await f.run();
    assertDeepEqual(f.calls.start, [['pinTable', { sourceInstanceId: 'src', link: { table: 'indices', params: {} }, lang: 'de', choice: { row: { index: 'Cpk' }, column: 'value' } }]]);
    const [[id, pin]] = f.pins();
    assertTrue(id.startsWith('table:'));
    assertDeepEqual(pin.value, { column: 'value', label: 'VALUE', row: { index: 'Cpk' } });
    assertDeepEqual(f.calls.notify, [['common.tableExport.pin.done:Cpk · VALUE', 'success']]);
    assertEqual(f.calls.refocus, 1);
  });

  test('the same twice adds nothing; another choice does', async () => {
    await ensureTemplate();
    const f = setup();
    await f.run();
    const g = setup({ pins: Object.fromEntries(f.pins()) });
    await g.run();
    assertEqual(g.pins().length, 1);
    assertDeepEqual(g.calls.notify, [['common.tableExport.pin.exists:Cpk · VALUE', 'info']]);
    const h = setup({ pins: Object.fromEntries(f.pins()), single: false });
    await h.run();
    assertEqual(h.pins().length, 2);
  });

  test('without a single value to choose nothing is asked', async () => {
    await ensureTemplate();
    const f = setup({ descriptor: NO_VALUE });
    await f.run();
    assertEqual(f.calls.form, 0);
    assertEqual(f.pins().length, 1);
  });

  test('the chosen state goes to the task; another state is another pin', async () => {
    await ensureTemplate();
    const state = { ...NO_VALUE, id: 's1', name: 'before', table: 'indices', params: {}, lang: 'de', date: '2026-12-25T12:00:00.000Z', rowId: ['a'] };
    const pin = (id) => ({ source: 'src', table: 'indices', params: {}, lang: 'de', title: 'Welle', value: null, ...(id ? { compare: { id, date: state.date } } : {}) });
    const f = setup({ descriptor: NO_VALUE, single: false, pins: { 'table:0': pin(null), 'table:1': pin('s0') }, outcome: { status: 'done', value: pin('s1') } });
    const { stateManager } = f.services;
    const { get } = stateManager;
    stateManager.get = (p) => (p === 'phases' ? { measure: [{ instanceId: 'src', tableSnapshots: { indices: [state] } }] } : get(p));
    f.choose((content) => { content.querySelector('#table-pin-compare').value = '1'; });
    await f.run();
    assertEqual(f.calls.form, 1, 'a state is something to choose');
    assertEqual(f.calls.start[0][1].compare, 's1');
    assertEqual(f.pins().length, 3);
    await f.run();
    assertEqual(f.pins().length, 3, 'the same again adds nothing');
  });

  test('cancelled, rejected, failed or completed meanwhile: nothing is stored', async () => {
    await ensureTemplate();
    for (const o of [{ ok: false }, { outcome: { status: 'rejected', reason: 'x' } }, { outcome: { status: 'failed' } }, { completed: true }]) {
      const f = setup(o);
      await f.run();
      assertEqual(f.pins().length, 0, JSON.stringify(o));
    }
  });
});
