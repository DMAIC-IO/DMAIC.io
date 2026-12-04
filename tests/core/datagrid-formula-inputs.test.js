/**
 * Which columns a formula reads (`referencedColumns`) and which columns a
 * column is calculated from, directly or through others (`inputColumns`).
 */
import { suite, test, assertDeepEqual } from '../test-utils.js';
import { referencedColumns } from '../../js/core/datagrid/datagrid-formula.js';
import { inputColumns } from '../../js/core/datagrid/table/formulas.js';

const COLS = ['Länge', 'B', 'C3', 'D'].map((name, i) => ({ id: `id${i + 1}`, name }));
const refs = (f) => [...referencedColumns(f, COLS)];

suite('formula inputs', () => {
  test('references by position and name, with rows, markers and ranges', () => {
    assertDeepEqual(refs('=C2*2'), [1]);
    assertDeepEqual(refs('=$C2[$5]+c4[1]'), [1, 3]);
    assertDeepEqual(refs("='Länge'[2]/'D'"), [0, 3]);
    assertDeepEqual(refs('=SUM(C3:C1)'), [0, 1, 2]);
    assertDeepEqual(refs("=SUM('B'[1]:'D'[3])"), [1, 2, 3]);
    // The quoted C3 is a name, here of the third column.
    assertDeepEqual(refs("='C3'+1"), [2]);
  });

  test('no reference: text, unknown columns, removed columns, function names', () => {
    for (const f of ['="C1"', "='gone'", '=C9', '=#REF!+1', '=LOG10(5)', '=ABC2', '=1+2']) assertDeepEqual(refs(f), [], f);
  });

  test('inputs through other columns; a circle ends', () => {
    const formulas = [
      { columnId: 'id3', row: 0, formula: '=C2+1' },
      { columnId: 'id2', row: 4, formula: "='Länge'[5]" },
      { columnId: 'id1', row: 0, formula: '=C3[9]' },
      { columnId: 'id4', row: 0, formula: '=C1' },
    ];
    assertDeepEqual([...inputColumns('id3', COLS, formulas)].sort(), ['id1', 'id2', 'id3']);
    assertDeepEqual([...inputColumns('id1', COLS, [])], ['id1']);
  });
});
