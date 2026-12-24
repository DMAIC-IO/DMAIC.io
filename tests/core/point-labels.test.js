/**
 * Labels of the plotted points from a worksheet column (core/point-labels.js).
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { pointLabels } from '../../js/core/point-labels.js';
import { sheetSource } from '../helpers/sheet-source.js';

const ref = (columnId) => ({ instanceId: 'ws1', sheetId: 's1', columnId });
const src = sheetSource({
  v: [1, null, 2, 3], day: ['2026-01-05', '2026-01-06', '2026-01-07', null], shift: ['early', 'late', 'night'], none: [null, '', null, null],
}, { names: { day: 'Day', shift: 'Shift' }, types: { day: 'date', shift: 'text', none: 'text' } });

suite('point labels', () => {
  test('one text per measured number, in the format of the column; rows without a number drop out', () => {
    assertDeepEqual(pointLabels(src, ref('v'), ref('day'), 'de'), { name: 'Day', labels: ['05.01.2026', '07.01.2026', ''] });
  });
  test('a shorter column leaves the rest empty', () => {
    assertDeepEqual(pointLabels(src, ref('v'), ref('shift'), 'de'), { name: 'Shift', labels: ['early', 'night', ''] });
  });
  test('numbers in the app language', () => {
    const s = sheetSource({ v: [1, 2], x: [1.5, 2.25] });
    assertDeepEqual(pointLabels(s, ref('v'), ref('x'), 'de')?.labels, ['1,5', '2,25']);
  });
  test('with the rows of the points given, exactly these rows', () => {
    assertDeepEqual(pointLabels(src, ref('v'), ref('shift'), 'de', [2, 3]), { name: 'Shift', labels: ['night', ''] });
  });
  test('no column, an unreadable or an empty one: null', () => {
    for (const r of [null, ref('gone'), ref('none')]) assertEqual(pointLabels(src, ref('v'), r, 'de'), null);
  });
});
