/**
 * Tests for rewriting references in formula text (datagrid-formula.js):
 * `moveCellRefs` when a block of cells moves, `remapColumnRefs` when columns
 * are moved, inserted or removed. Pure functions; the worksheet commands that
 * use them are tested in `modules/worksheet/commands-*.test.js`.
 */

import { suite, test, assertEqual } from '../test-utils.js';
import { moveCellRefs, remapColumnRefs } from '../../js/core/datagrid/datagrid-formula.js';

suite('moveCellRefs', () => {
  const names = ['X', 'Y', null];
  const move = (extra) => ({
    src: { c1: 1, c2: 1, r1: 1, r2: 2 }, dCol: 0, dRow: 3,
    colName: (n) => names[n - 1] ?? null,
    colIndex: (name) => { const i = names.indexOf(name); return i < 0 ? null : i + 1; },
    ...extra,
  });

  test('keeps $ markers and leaves column refs alone', () => {
    assertEqual(moveCellRefs('=$C1[$2]+C1+SUM(C1:C2)+C2[1]', move()),
      '=$C1[$5]+C1+SUM(C1:C2)+C2[1]');
  });

  test('a partly moved cell range stays', () => {
    assertEqual(moveCellRefs('=SUM(C1[2]:C1[3])', move()), '=SUM(C1[2]:C1[3])');
  });

  test('a reference into the overwritten area becomes #REF!', () => {
    assertEqual(moveCellRefs('=C1[4]+$C1[$5]+C1[6]', move()), '=#REF!+#REF!+C1[6]');
  });

  test('a named reference takes the target column name, or C<n>', () => {
    assertEqual(moveCellRefs("='X'[1]*2", move({ dCol: 1, dRow: 0 })), "='Y'[1]*2");
    assertEqual(moveCellRefs("='X'[1]*2", move({ dCol: 2, dRow: 0 })), '=C3[1]*2');
    assertEqual(moveCellRefs("='X'[1]", move()), "='X'[4]");
  });

  test('leaves string literals alone', () => {
    assertEqual(moveCellRefs('=IF(C1[1]>0, "C1[1]", 0)', move()), '=IF(C1[4]>0, "C1[1]", 0)');
  });
});

suite('remapColumnRefs', () => {
  const swap = (n) => ({ 1: 2, 2: 1 }[n] ?? n);

  test('rewrites cell, bare, pinned and range references', () => {
    assertEqual(remapColumnRefs('=C1[2]+$C2[$3]+SUM(C1:C2)+MEAN(C1)', swap),
      '=C2[2]+$C1[$3]+SUM(C2:C1)+MEAN(C2)');
  });

  test('leaves names, strings and function names alone', () => {
    assertEqual(remapColumnRefs("=COUNTIF('C1', \"C1\")+LOG10(C1)", swap),
      "=COUNTIF('C1', \"C1\")+LOG10(C2)");
  });

  test('replaces a reference mapped to #REF!, pin and row index included', () => {
    const removeSecond = (n) => ({ 1: 1, 2: '#REF!', 3: 2 }[n] ?? null);
    assertEqual(remapColumnRefs('=$C2[$5]+C3[2]+SUM(C1:C2)', removeSecond),
      '=#REF!+C2[2]+SUM(C1:#REF!)');
  });

  test('keeps a reference whose column no longer exists', () => {
    assertEqual(remapColumnRefs('=C3*2', () => null), '=C3*2');
  });
});
