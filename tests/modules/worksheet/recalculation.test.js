/**
 * Worksheet: which formulas a command calculates.
 *
 * A command may leave out formulas whose inputs did not change; the values in
 * the sheet must stay exactly those of calculating every formula each time.
 * `step` runs the same command on a freshly loaded copy as well: nothing is
 * known there about earlier calculations, so every formula is calculated.
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import { WorksheetModel } from '../../../js/modules/worksheet/domain/model.js';
import { TableData } from '../../../js/core/table-data.js';
import { recalcFormulas } from '../../../js/core/datagrid/table/formulas.js';
import { setCommandObserver, setHistoryMode, collectInverses } from '../../../js/core/model.js';

const IDS = ['a', 'b', 'c', 'd'];

/** @param {any} json @returns {any} a model of its own */
function fromJSON(json) {
  const m = WorksheetModel.fromJSON(JSON.parse(JSON.stringify(json)));
  setHistoryMode(m, 'inverse');
  return m;
}

/** Columns Na, Nb with numbers, Nc, Nd empty; four rows. @returns {any} */
function load() {
  const columns = IDS.map((id, i) => ({
    id, name: `N${id}`, shortName: `C${i + 1}`, type: 'numeric', unit: null, role: 'continuous', roleManual: true, format: {}, meta: null,
  }));
  const none = () => [null, null, null, null];
  return fromJSON({
    _schema: { version: '1.0' },
    sheets: [{ id: 's', name: 'S', columns, formulas: {}, data: { rowCount: 4, columns: [[1, 2, 3, 4], [10, 20, 30, 40], none(), none()] } }],
    sheetCounter: 1, activeSheetId: 's', gridView: {},
  });
}

/** Cells, types and formulas, without the column ids (new columns get random ones). @param {any} m @returns {string} */
function content(m) {
  const s = m.sheets[0];
  return JSON.stringify([s.data.rowCount, s.data.columns, s.columns.map((c) => [c.name, c.type, s.formulas[c.id] ?? {}])]);
}

/** Runs a command on `m` and on a fresh copy; both must end up the same. @param {any} m @param {string} name @param {object} args */
function step(m, name, args) {
  const copy = fromJSON(m.toJSON());
  const run = (model) => { try { model[name]({ sheetId: 's', ...args }); return 'ok'; } catch (e) { return e.message; } };
  const what = `${name} ${JSON.stringify(args)}`;
  const outcome = run(m);
  assertEqual(outcome, run(copy), what);
  assertEqual(content(m), content(copy), what);
  return outcome;
}

const value = (m, c, r) => m.sheets[0].data.columns[c][r];
const set = (columnId, startRow, ...values) => ['setCells', { columnId, startRow, values }];
const formula = (columnId, row, f) => ['setFormula', { columnId, row, formula: f }];

/** How often cells of column `c` are read while `run` runs. @param {any} m @param {number} c @param {() => void} run */
function readsOf(m, c, run) {
  const cols = m.sheets[0].data.columns;
  const real = cols[c];
  let reads = 0;
  cols[c] = new Proxy(real, {
    get(t, k) {
      if (typeof k === 'string' && /^\d+$/.test(k)) reads++;
      return Reflect.get(t, k);
    },
  });
  try { run(); } finally { cols[c] = real; }
  return reads;
}

suite('worksheet: formulas a command calculates', () => {
  test('a change in a column no formula reads calculates nothing', () => {
    const m = load();
    step(m, ...formula('c', 0, '=SUM(C1)'));
    step(m, ...set('b', 0, 11));
    assertEqual(readsOf(m, 0, () => m.setCells({ sheetId: 's', columnId: 'b', startRow: 1, values: [21] })), 0);
    assertEqual(value(m, 2, 0), 10);
  });

  test('a changed cell calculates only the formulas that read it', () => {
    const m = load();
    for (let r = 0; r < 4; r++) step(m, ...formula('c', r, `=C1[${r + 1}]*C2[${r + 1}]`));
    step(m, ...set('b', 0, 11));
    // Column a is read once: by the formula of row 3.
    assertEqual(readsOf(m, 0, () => m.setCells({ sheetId: 's', columnId: 'b', startRow: 2, values: [31] })), 1);
    assertEqual(value(m, 2, 2), 93);
  });

  test('mean and standard deviation of a column follow in every row', () => {
    const m = load();
    for (let r = 0; r < 4; r++) step(m, ...formula('c', r, `=(C1[${r + 1}]-AVG(C1))/STDEV(C1)`));
    step(m, ...set('b', 0, 11));
    // Every row follows the column, also one that took over the result of another.
    step(m, ...set('a', 3, 8));
    assertEqual(Math.round(value(m, 2, 3) * 1000), 1447);
    step(m, ...set('a', 0, 5));
  });

  test('chains to the right and down a column follow at once', () => {
    const m = load();
    step(m, ...formula('c', 0, '=C1[1]*2'));
    step(m, ...formula('c', 1, '=C3[1]+1'));
    step(m, ...formula('d', 0, '=SUM(C3)'));
    step(m, ...set('b', 0, 5));
    step(m, ...set('a', 0, 100));
    assertEqual(value(m, 3, 0), 401);
  });

  test('a reference to a formula further right still catches up with the next change', () => {
    const m = load();
    step(m, ...formula('d', 0, '=C1[1]*2'));
    step(m, ...formula('c', 0, '=C4[1]+1'));
    step(m, ...set('a', 0, 50));
    assertEqual(value(m, 2, 0), 3);
    step(m, ...set('b', 3, 1));
    assertEqual(value(m, 2, 0), 101);
  });

  test('cycles and references to themselves count on as before', () => {
    const m = load();
    step(m, ...formula('c', 0, '=SUM(C3)+1'));
    step(m, ...formula('c', 1, '=SUM(C4[1])+1'));
    step(m, ...formula('d', 0, '=SUM(C3[2];1)'));
    const first = value(m, 2, 0);
    for (let i = 0; i < 4; i++) step(m, ...set('b', i, i));
    assertTrue(value(m, 2, 0) > first);
  });

  test('errors appear and go away: division, text, a removed column', () => {
    const m = load();
    step(m, ...formula('c', 0, '=C2[1]/C1[1]'));
    step(m, ...formula('d', 0, "=IF('Na'[1]>0;AVG('Nb');C3[1])"));
    step(m, ...set('a', 0, 0));
    assertEqual(value(m, 2, 0), null);
    step(m, ...set('a', 0, 2));
    assertEqual(value(m, 2, 0), 5);
    step(m, ...set('a', 0, 'abc'));
    step(m, ...set('a', 0, 4));
    step(m, 'removeColumn', { columnId: 'a' });
    step(m, ...set('b', 0, 7));
  });

  test('a column name with an apostrophe is followed', () => {
    const m = load();
    step(m, 'renameColumn', { columnId: 'a', name: "It's" });
    step(m, ...formula('c', 0, "=SUM('It's')"));
    step(m, ...set('b', 0, 1));
    step(m, ...set('a', 0, 91));
    assertEqual(value(m, 2, 0), 100);
  });

  test('undo and redo calculate what they change', () => {
    const m = load();
    /** @type {object[]} */ let inverses = [];
    setCommandObserver(m, (_name, _args, _result, inv) => { if (inv) inverses = inv; });
    step(m, ...formula('c', 0, '=SUM(C1)'));
    step(m, ...set('b', 0, 1));
    const before = content(m);
    step(m, ...set('a', 0, 100));
    const after = content(m);
    const undo = [...inverses].reverse();
    /** @type {any[]} */ const redo = [];
    collectInverses(m, () => { for (const c of undo) m.execute(c); }, redo);
    assertEqual(content(m), before);
    collectInverses(m, () => { for (const c of redo.reverse()) m.execute(c); }, []);
    assertEqual(content(m), after);
  });

  test('a value written over a formula cell is calculated again; a table written to in another way in full', () => {
    const heads = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    const table = TableData.fromJSON({ rowCount: 2, columns: [[1, 2], [null, null]] });
    const formulas = { b: { 0: '=C1[1]*2', 1: '=C1[2]*2' } };
    /** A pass and the report of the command after it. @param {any[]} written @returns {number} */
    const pass = (written) => { const n = recalcFormulas(heads, table, formulas, undefined, written); table.rev += 1; return n; };
    assertEqual(pass([]), 2, 'nothing known yet');
    assertEqual(pass([]), 0);
    table.columns[1][0] = 'x';
    assertEqual(pass([{ index: 1, start: 0, count: 1 }]), 1);
    assertEqual(table.columns[1][0], 2);
    table.columns[0][1] = 7;
    table.rev += 1;
    assertEqual(pass([]), 2);
    assertEqual(table.columns[1][1], 14);
  });

  test('random commands leave the same sheet as calculating everything', () => {
    let seed = 7;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const col = () => `C${1 + rnd(4)}`;
    const cell = () => `${col()}[${1 + rnd(4)}]`;
    const forms = [
      (r) => `=${col()}[${r + 1}]*2`, () => `=SUM(${col()})`, () => `=${cell()}+${cell()}`, () => `=AVG(C1:${col()})`,
      () => `=IF(C1[1]>${rnd(5)};C2[2];${cell()})`, () => "=COUNTIF('Na';\">2\")", () => '=SUM($C1[$1];C2[$2]:C3[3])', () => `=${cell()}/${cell()}`,
      () => "='Nb'[2]-'Na'[1]", () => "=SUMIF(C1;\">1\";C2)",
    ];
    const ran = {};
    for (let round = 0; round < 60; round++) {
      const m = load();
      for (let i = 0; i < 25; i++) {
        const s = m.sheets[0];
        const columnId = s.columns[rnd(s.columns.length)].id;
        const row = rnd(s.data.rowCount);
        const last = s.columns.length - 1;
        /** @type {[string, object]} */ let cmd;
        const pick = rnd(18);
        if (pick < 7) cmd = /** @type {any} */ (set(columnId, row, rnd(6)));
        else if (pick < 11) cmd = /** @type {any} */ (formula(columnId, row, forms[rnd(forms.length)](row)));
        else if (pick === 11) cmd = ['addRows', { position: row, count: 1 }];
        else if (pick === 12) cmd = ['removeRows', { startRow: row, count: 1 }];
        else if (pick === 13) cmd = ['pasteBlock', { columnId, startRow: row, rows: [['3', '4'], ['5', '6']], header: false }];
        else if (pick === 14) cmd = ['moveCells', { source: { c0: 0, r0: 0, c1: 0, r1: 0 }, toCol: rnd(last + 1), toRow: row }];
        else if (pick === 15) cmd = ['clearRange', { c0: 0, r0: row, c1: rnd(last + 1), r1: row }];
        else if (pick === 16) cmd = ['sortRows', { columnId, direction: 'asc' }];
        else cmd = rnd(3) ? ['setColumnType', { columnId, columnType: rnd(2) ? 'text' : 'numeric' }] : ['addColumn', { position: rnd(last + 1) }];
        if (step(m, ...cmd) === 'ok') ran[cmd[0]] = (ran[cmd[0]] ?? 0) + 1;
      }
    }
    // Every kind of command really ran.
    assertEqual(Object.keys(ran).length, 10, JSON.stringify(ran));
  });
});
