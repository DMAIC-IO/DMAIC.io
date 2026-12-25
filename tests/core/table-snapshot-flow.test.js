/**
 * Dialog content (core/table-snapshot/compare-view.js) on the real template and
 * the flows behind the menu item (core/table-snapshot/snapshot-flow.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { COMPARE_TEMPLATE, compareView } from '../../js/core/table-snapshot/compare-view.js';
import { compareTable, rememberTable } from '../../js/core/table-snapshot/snapshot-flow.js';
import { CHOICE_TEMPLATE, NAME_TEMPLATE } from '../../js/core/table-snapshot/state-fields.js';
import { LEGACY_ID, MAX_CHARS, MAX_NAME } from '../../js/core/table-snapshot/snapshots.js';

async function ensureTemplate() {
  for (const key of [COMPARE_TEMPLATE, NAME_TEMPLATE, CHOICE_TEMPLATE]) {
    if (document.querySelector(`template[data-tpl="${key}"]`)) continue;
    const tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', key);
    tpl.innerHTML = await (await fetch(new URL(`../../${key}`, import.meta.url), { cache: 'no-cache' })).text();
    document.body.append(tpl);
  }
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
const notesOf = (node) => [...node.querySelectorAll('.table-compare__note')].map((p) => p.textContent);

suite('table-snapshot dialog', () => {
  test('shows today, before and difference; new and gone rows are named', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['Cp', 1.33], ['Pp', 1.2]]), now: TABLE([['Cp', 1.52], ['Ppk', 1.4]]), i18n: i18nOf() });
    assertDeepEqual(cells(node), [['Cp', '1,52 / beforeDiff|1,33|+0,19'], ['Ppk / state.added', '1,4'], ['Pp / state.removed', '1,2']]);
    assertEqual(node.querySelectorAll('.table-compare__cell--changed').length, 1);
    assertTrue(textOf(node, 'summary').includes('counts.values.one|1, counts.rowsAdded.one|1, counts.rowsRemoved.one|1'), textOf(node, 'summary'));
    assertDeepEqual(notesOf(node), []);
  });

  test('says so when nothing changed, also with another language of the interface', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['Cp', 1234.5]]), now: TABLE([['Cp', 1234.5]]), i18n: i18nOf('en') });
    assertTrue(textOf(node, 'summary').endsWith('|none'));
    assertEqual(node.querySelectorAll('.table-compare__cell--changed').length, 0);
    assertDeepEqual(notesOf(node), ['language.de']);
  });

  test('rows with the same name are listed instead of compared', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([['A', 1], ['A', 2]]), now: TABLE([['A', 1]]), i18n: i18nOf() });
    assertDeepEqual(notesOf(node), ['ambiguous|A']);
    assertTrue(textOf(node, 'summary').endsWith('|noneFound'));
    assertEqual(node.querySelector('table'), null);
  });

  test('rows without a name have a note of their own', async () => {
    await ensureTemplate();
    const node = compareView({ snapshot: SNAPSHOT([[null, 1], ['A', 1], ['A', 2]]), now: TABLE([[null, 3], ['A', 1]]), i18n: i18nOf() });
    assertDeepEqual(notesOf(node), ['ambiguous|A', 'unnamed']);
    assertTrue(textOf(node, 'summary').endsWith('|noneFound'));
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

/**
 * The flows with a store, a task that returns `now`, and dialogs: the name
 * dialog enters `name` (null cancels), the comparison runs `act(content, opts)`
 * and closes with what that returns.
 */
function setup({ stored, now = TABLE([['Cp', 1.5]]), name = '', act = () => false, locked = false, outcome } = {}) {
  const phases = { measure: [{ instanceId: 'src', moduleId: 'm', ...(stored ? { tableSnapshots: { indices: stored } } : {}) }] };
  const calls = { start: [], notify: [], form: [], refocus: 0, menus: [], destroyed: 0 };
  const ui = {
    instanceId: 'src', i18n: i18nOf(),
    notify: (message, type) => calls.notify.push([message, type]),
    dialog: {
      form: async (opts) => {
        calls.form.push(opts);
        const input = opts.content.querySelector('#table-state-name');
        if (!input) return act(opts.content, opts);
        if (name === null) return false;
        input.value = name;
        return true;
      },
    },
    services: {
      stateManager: { get: () => phases, set: (p, v) => { phases[p.split('.')[1]] = v; }, isCompleted: () => locked },
      coreTasks: { start: async (task, args) => { calls.start.push([task, args.lang]); return outcome ?? { status: 'done', value: now }; } },
    },
  };
  const flow = { ui, title: 'Indizes', link: { table: 'indices', params: {} }, readOnly: () => locked, refocus: () => { calls.refocus += 1; }, isGone: () => false,
    attachMenu: (host, read, onWorksheet) => { calls.menus.push({ host, table: read(), onWorksheet }); return { destroy: () => { calls.destroyed += 1; } }; } };
  return { flow, calls, states: () => phases.measure[0].tableSnapshots?.indices };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const OLD = SNAPSHOT([['Cp', 1]], { id: 'old', name: 'before', date: '2026-12-24T12:00:00.000Z' });
const NEW = SNAPSHOT([['Cp', 2]], { id: 'new' });
const choose = async (content, id) => {
  const select = content.querySelector('select');
  select.value = id;
  select.dispatchEvent(new Event('change'));
  await settle();
};

suite('table-snapshot flow', () => {
  test('remember adds a state under the trimmed name and says so', async () => {
    await ensureTemplate();
    const f = setup({ stored: [OLD], name: '  after ' });
    await rememberTable(f.flow);
    assertDeepEqual(f.calls.start, [['snapshotTable', 'de']]);
    const [first, second] = f.states();
    assertDeepEqual(first, OLD);
    assertDeepEqual([second.rows, second.rowId, second.lang, second.name], [[['Cp', 1.5]], ['index'], 'de', 'after']);
    assertDeepEqual(f.calls.notify, [['done|Indizes', 'success']]);
    assertEqual(f.calls.form[0].content.querySelector('input').maxLength, MAX_NAME);
  });

  test('without a name none is stored; cancelled nothing', async () => {
    await ensureTemplate();
    const plain = setup({ name: '  ' });
    await rememberTable(plain.flow);
    assertTrue(!('name' in plain.states()[0]));
    const cancelled = setup({ name: null });
    await rememberTable(cancelled.flow);
    assertDeepEqual([cancelled.states(), cancelled.calls.start, cancelled.calls.refocus], [undefined, [], 1]);
  });

  test('Enter confirms the name', async () => {
    await ensureTemplate();
    const f = setup();
    let confirmed = 0;
    f.flow.ui.dialog.form = async ({ content, onMount }) => {
      onMount(content, { confirm: () => { confirmed += 1; } });
      content.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      return false;
    };
    await rememberTable(f.flow);
    assertEqual(confirmed, 1);
  });

  test('too large: a message, the earlier states are kept', async () => {
    await ensureTemplate();
    const f = setup({ stored: [OLD], now: TABLE([['x'.repeat(MAX_CHARS), 1]]) });
    await rememberTable(f.flow);
    assertDeepEqual(f.calls.notify, [['tooLarge', 'error']]);
    assertDeepEqual(f.states(), [OLD]);
  });

  test('rejected, failed or completed meanwhile: nothing is stored', async () => {
    await ensureTemplate();
    for (const o of [{ outcome: { status: 'rejected', reason: 'x' } }, { outcome: { status: 'failed' } }, { locked: true }]) {
      const f = setup(o);
      await rememberTable(f.flow);
      assertEqual(f.states(), undefined, JSON.stringify(o));
    }
  });

  test('one state: no choice; evaluated in its language, nothing changes', async () => {
    await ensureTemplate();
    const one = SNAPSHOT([['Cp', 1]], { lang: 'en' });
    const f = setup({ stored: one, act: (content) => { assertEqual(content.querySelector('select'), null); return false; } });
    await compareTable(f.flow);
    assertDeepEqual(f.calls.start, [['snapshotTable', 'en']]);
    assertDeepEqual(f.states(), one);
    assertEqual(f.calls.refocus, 1);
  });

  test('several states: the newest first, another one on choice, each language evaluated once', async () => {
    await ensureTemplate();
    const seen = [];
    const f = setup({
      stored: [{ ...OLD, lang: 'en' }, NEW],
      act: async (content) => {
        const options = [...content.querySelectorAll('option')];
        assertDeepEqual(options.map((o) => o.value), ['new', 'old']);
        assertTrue(options[1].textContent.endsWith(' – before'), options[1].textContent);
        seen.push(cells(content));
        await choose(content, 'old');
        seen.push(cells(content));
        await choose(content, 'new');
        return false;
      },
    });
    await compareTable(f.flow);
    assertDeepEqual(seen, [[['Cp', '1,5 / beforeDiff|2|-0,5']], [['Cp', '1,5 / beforeDiff|1|+0,5']]]);
    assertDeepEqual(f.calls.start.map((c) => c[1]), ['de', 'en']);
  });

  test('the comparison shown carries the table menu, released when it closes', async () => {
    await ensureTemplate();
    const f = setup({ stored: [OLD, NEW], act: async (content) => { await choose(content, 'old'); return false; } });
    await compareTable(f.flow);
    assertDeepEqual(f.calls.menus.map((m) => m.table.rows[0].slice(0, 4)), [['Cp', 1.5, 2, -0.5], ['Cp', 1.5, 1, 0.5]]);
    assertEqual(f.calls.menus[0].table.title, 'title|Indizes');
    assertTrue(f.calls.menus[0].host.querySelector('table') !== null);
    assertEqual(f.calls.destroyed, 2);
    let closed = 0;
    const sheet = setup({
      stored: [OLD],
      act: (_content, { onMount }) => { onMount(null, { cancel: () => { closed += 1; } }); sheet.calls.menus[0].onWorksheet(); return false; },
    });
    await compareTable(sheet.flow);
    assertEqual(closed, 1, 'closed once the table is in a worksheet');
    const other = setup({ stored: [{ ...OLD, rowId: ['value'] }] });
    await compareTable(other.flow);
    assertEqual(other.calls.menus.length, 0, 'nothing compared, nothing to export');
  });

  test('a state that is gone or cannot be evaluated leaves the one shown', async () => {
    await ensureTemplate();
    const f = setup({
      stored: [OLD, NEW],
      act: async (content) => {
        f.flow.ui.services.stateManager.set('phases.measure', [{ instanceId: 'src', tableSnapshots: { indices: [NEW] } }]);
        await choose(content, 'old');
        assertEqual(content.querySelector('select').value, 'new');
        assertDeepEqual(cells(content), [['Cp', '1,5 / beforeDiff|2|-0,5']]);
        return false;
      },
    });
    await compareTable(f.flow);
    assertDeepEqual(f.calls.notify, [['missing', 'info']]);
    const g = setup({
      stored: [{ ...OLD, lang: 'en' }, NEW],
      act: async (content) => {
        g.flow.ui.services.coreTasks.start = async () => ({ status: 'failed' });
        await choose(content, 'old');
        assertEqual(content.querySelector('select').value, 'new');
        return 'deleted';
      },
    });
    await compareTable(g.flow);
    assertDeepEqual(g.states().map((s) => s.id), ['old'], 'the state shown is deleted, not the one that failed');
  });

  test('delete removes only the chosen state', async () => {
    await ensureTemplate();
    const f = setup({ stored: [OLD, NEW], act: async (content) => { await choose(content, 'old'); return 'deleted'; } });
    await compareTable(f.flow);
    assertDeepEqual(f.states(), [NEW]);
    assertDeepEqual(f.calls.notify, [['deleted|Indizes', 'success']]);
  });

  test('rename changes choice and summary, also for a state of 2.14.0', async () => {
    await ensureTemplate();
    const { id: _id, name: _name, ...released } = OLD;
    for (const [stored, id] of [[[OLD, NEW], 'new'], [released, LEGACY_ID]]) {
      const f = setup({
        stored, name: 'pilot',
        act: async (content, { footerStart }) => {
          footerStart.click();
          await settle();
          const option = content.querySelector('option');
          if (option) assertTrue(option.textContent.endsWith(' – pilot'), option.textContent);
          return false;
        },
      });
      await compareTable(f.flow);
      assertEqual(f.states().find((s) => s.id === id).name, 'pilot');
      assertDeepEqual(f.calls.notify, [['renamed', 'success']]);
    }
  });

  test('a completed project offers neither rename nor delete', async () => {
    await ensureTemplate();
    const f = setup({ stored: [OLD], locked: true });
    await compareTable(f.flow);
    assertEqual(f.calls.form[0].footerStart, undefined);
    assertEqual(f.calls.form[0].onDelete, undefined);
  });
});
