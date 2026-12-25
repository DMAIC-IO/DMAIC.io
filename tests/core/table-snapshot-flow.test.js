/**
 * Dialog content (core/table-snapshot/compare-view.js) on the real template and
 * the flows behind the menu item (core/table-snapshot/snapshot-flow.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { COMPARE_TEMPLATE, compareView } from '../../js/core/table-snapshot/compare-view.js';
import { compareTable, rememberTable } from '../../js/core/table-snapshot/snapshot-flow.js';
import { MAX_CHARS } from '../../js/core/table-snapshot/snapshots.js';

async function ensureTemplate() {
  if (document.querySelector(`template[data-tpl="${COMPARE_TEMPLATE}"]`)) return;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', COMPARE_TEMPLATE);
  tpl.innerHTML = await (await fetch(new URL(`../../${COMPARE_TEMPLATE}`, import.meta.url), { cache: 'no-cache' })).text();
  document.body.append(tpl);
}

const P = 'common.tableExport.snapshot.';
const i18nOf = (lang = 'de') => ({
  getLanguage: () => lang,
  t: (k, p) => { const { date: _d, ...rest } = p ?? {}; return [k.replace(P, ''), ...Object.values(rest)].join('|'); },
});
const col = (key, type) => ({ key, label: key, type });
const TABLE = (rows) => ({ title: 'Indizes', columns: [col('index', 'text'), col('value', 'numeric')], rows });
const SNAPSHOT = (rows, over = {}) => ({ ...TABLE(rows), rowId: ['index'], table: 'indices', params: {}, lang: 'de', date: '2026-12-25T12:00:00.000Z', ...over });
const cells = (node) => [...node.querySelectorAll('tbody tr')].map((tr) => [...tr.cells].map((td) => [...td.childNodes].map((n) => n.textContent).join(' / ')));
const textOf = (node, ref) => node.querySelector(`[data-ref="${ref}"]`)?.textContent;

suite('table-snapshot dialog', () => {
  test('shows today, before and difference; new and gone rows are named', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['Cp', 1.33], ['Pp', 1.2]]), now: TABLE([['Cp', 1.52], ['Ppk', 1.4]]), i18n: i18nOf() });
    assertDeepEqual(cells(node), [['Cp', '1,52 / beforeDiff|1,33|+0,19'], ['Ppk / state.added', '1,4'], ['Pp / state.removed', '1,2']]);
    assertEqual(node.querySelectorAll('.table-compare__cell--changed').length, 1);
    assertTrue(textOf(node, 'summary').includes('counts.values.one|1, counts.rowsAdded.one|1, counts.rowsRemoved.one|1'), textOf(node, 'summary'));
    assertTrue(node.querySelector('[data-ref="language"]').hidden && node.querySelector('[data-ref="ambiguous"]').hidden);
  });

  test('says so when nothing changed, also with another language of the interface', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['Cp', 1234.5]]), now: TABLE([['Cp', 1234.5]]), i18n: i18nOf('en') });
    assertTrue(textOf(node, 'summary').endsWith('|none'));
    assertEqual(node.querySelectorAll('.table-compare__cell--changed').length, 0);
    assertEqual(textOf(node, 'language'), 'language.de');
  });

  test('rows with the same name are listed instead of compared', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['A', 1], ['A', 2]]), now: TABLE([['A', 1]]), i18n: i18nOf() });
    assertEqual(textOf(node, 'ambiguous'), 'ambiguous|A');
    assertTrue(textOf(node, 'summary').endsWith('|noneFound'));
    assertEqual(node.querySelector('table'), null);
  });

  test('other naming columns: a text instead of a table', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['A', 1]], { rowId: ['value'] }), now: TABLE([['A', 1]]), i18n: i18nOf() });
    assertEqual(textOf(node, 'summary'), 'otherRows');
    assertEqual(node.querySelector('table'), null);
  });

  test('texts of a state never become HTML', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['<img src=x>', 1]]), now: TABLE([['b', 1]]), i18n: i18nOf() });
    assertEqual(node.querySelector('img'), null);
  });
});

/** The flows with a store, a task that returns `now`, and a dialog that does `act`. */
function setup({ stored = null, now = TABLE([['Cp', 1.5]]), act = 'close', sure = true, locked = false, outcome } = {}) {
  const phases = { measure: [{ instanceId: 'src', moduleId: 'm', ...(stored ? { tableSnapshots: { indices: stored } } : {}) }] };
  const calls = { start: [], notify: [], form: [], confirm: 0, refocus: 0 };
  const ui = {
    instanceId: 'src', i18n: i18nOf(),
    notify: (message, type) => calls.notify.push([message, type]),
    dialog: {
      confirm: async () => { calls.confirm += 1; return sure; },
      form: (opts) => new Promise((resolve) => {
        calls.form.push(opts);
        opts.onMount(opts.content, { cancel: () => resolve(false) });
        if (act === 'replace') {
          opts.footerStart.click();
          if (!sure) setTimeout(() => resolve(false), 5);
        } else resolve(act === 'delete' ? 'deleted' : false);
      }),
    },
    services: {
      stateManager: { get: () => phases, set: (p, v) => { phases[p.split('.')[1]] = v; }, isCompleted: () => locked },
      coreTasks: { start: async (name, args) => { calls.start.push([name, args.lang]); return outcome ?? { status: 'done', value: now }; } },
    },
  };
  const flow = { ui, title: 'Indizes', link: { table: 'indices', params: {} }, readOnly: () => locked, refocus: () => { calls.refocus += 1; }, isGone: () => false };
  return { flow, calls, state: () => phases.measure[0].tableSnapshots?.indices };
}

suite('table-snapshot flow', () => {
  test('remember stores the evaluated table and says so', async () => {
    const f = setup();
    await rememberTable(f.flow);
    assertDeepEqual(f.calls.start, [['snapshotTable', 'de']]);
    assertDeepEqual([f.state().rows, f.state().rowId, f.state().lang], [[['Cp', 1.5]], ['index'], 'de']);
    assertDeepEqual(f.calls.notify, [['done|Indizes', 'success']]);
  });

  test('too large: a message, the earlier state is kept', async () => {
    const f = setup({ stored: SNAPSHOT([['Cp', 1]]), now: TABLE([['x'.repeat(MAX_CHARS), 1]]) });
    await rememberTable(f.flow);
    assertDeepEqual(f.calls.notify, [['tooLarge', 'error']]);
    assertDeepEqual(f.state().rows, [['Cp', 1]]);
  });

  test('rejected, failed or completed meanwhile: nothing is stored', async () => {
    for (const o of [{ outcome: { status: 'rejected', reason: 'x' } }, { outcome: { status: 'failed' } }, { locked: true }]) {
      const f = setup(o);
      await rememberTable(f.flow);
      assertEqual(f.state(), undefined, JSON.stringify(o));
    }
  });

  test('compare evaluates in the language of the state and changes nothing', async () => {
    await ensureTemplate();
    const f = setup({ stored: SNAPSHOT([['Cp', 1]], { lang: 'en' }) });
    await compareTable(f.flow);
    assertDeepEqual(f.calls.start, [['snapshotTable', 'en']]);
    assertDeepEqual(f.state().rows, [['Cp', 1]]);
    assertEqual(f.calls.refocus, 1);
  });

  test('replace asks; delete removes', async () => {
    await ensureTemplate();
    const yes = setup({ stored: SNAPSHOT([['Cp', 1]]), act: 'replace' });
    await compareTable(yes.flow);
    assertEqual(yes.calls.confirm, 1);
    assertDeepEqual(yes.state().rows, [['Cp', 1.5]]);
    const no = setup({ stored: SNAPSHOT([['Cp', 1]]), act: 'replace', sure: false });
    await compareTable(no.flow);
    assertDeepEqual(no.state().rows, [['Cp', 1]]);
    const gone = setup({ stored: SNAPSHOT([['Cp', 1]]), act: 'delete' });
    await compareTable(gone.flow);
    assertEqual(gone.state(), undefined);
    assertDeepEqual(gone.calls.notify, [['deleted|Indizes', 'success']]);
  });

  test('a completed project offers neither replace nor delete', async () => {
    await ensureTemplate();
    const f = setup({ stored: SNAPSHOT([['Cp', 1]]), locked: true });
    await compareTable(f.flow);
    assertEqual(f.calls.form[0].footerStart, undefined);
    assertEqual(f.calls.form[0].onDelete, undefined);
  });
});
