import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { analyze } from '../../../js/modules/attribute-capability/domain/analyze.js';
import { sourceColumns } from '../../../js/core/source-columns.js';
import { model, sheet, ref } from './fixture.js';

const run = (count, size, over) => analyze(model(over), sourceColumns(sheet(count, size)));

suite('attribute-capability: rows to totals', () => {
  test('pools all rows and accumulates the rate in row order', () => {
    const a = run([3, 5], [100, 150]);
    assertDeepEqual([a.result.count, a.result.units, a.result.samples], [8, 250, 2]);
    assertClose(a.points[0].cumulative, 0.03, 1e-12);
    assertClose(a.points[1].cumulative, 0.032, 1e-12);
    assertDeepEqual(a.points.map((p) => p.row), [1, 2]);
  });

  test('a constant size stands in for the size column', () => {
    const a = run([1, 2], [], { sizeRef: null, sizeMode: 'constant', constantSize: { defectives: 50, defects: null } });
    assertDeepEqual([a.result.count, a.result.units, a.skipped], [3, 100, 0]);
  });

  test('with a constant size a gap in the counts is counted, empty rows below the data are not', () => {
    const a = run([5, null, 4, '', 'x', 6, null, null], [], { sizeRef: null, sizeMode: 'constant', constantSize: { defectives: 100, defects: null } });
    assertDeepEqual([a.points.map((p) => p.row), a.skipped], [[1, 3, 6], 3]);
  });

  test('skips and counts incomplete rows, but not fully empty ones', () => {
    const a = run([1, null, 2, 'x', 3], [10, null, null, 10, 0]);
    assertDeepEqual([a.points.length, a.skipped], [1, 3]);
  });

  test('columns of different length: rows without a partner are skipped', () => {
    const a = run([1, 1, 1], [10, 10, 10, 10, 10]);
    assertDeepEqual([a.points.length, a.skipped], [3, 2]);
  });

  test('a decimal comma counts as in the worksheet', () => {
    const a = run([1, 2], ['2,5', '2,5'], { kind: 'defects' });
    assertEqual(a.result.units, 5);
  });
});

suite('attribute-capability: invalid data', () => {
  const hintOf = (...args) => { const a = run(...args); assertEqual(a.result, null); assertEqual(a.points.length, 0); return a.hint; };

  test('names the first bad row and the number of bad rows', () => {
    assertDeepEqual(hintOf([1, -2, -3], [10, 10, 10]), { key: 'badNegative', params: { row: 2, count: 2 } });
  });
  test('the first bad row decides the reason, all bad rows are counted', () => {
    assertDeepEqual(hintOf([1.5, -2], [10, 10]), { key: 'badCountInteger', params: { row: 1, count: 2 } });
  });
  test('more counted than inspected is an error only for defectives', () => {
    assertDeepEqual(hintOf([12], [10]), { key: 'badMoreThanUnits', params: { row: 1, count: 1 } });
    assertClose(run([12], [10], { kind: 'defects' }).result.rate.value, 1.2, 1e-12);
  });
  test('a fractional size is an error only for defectives', () => {
    assertDeepEqual(hintOf([1], [2.5]), { key: 'badSizeInteger', params: { row: 1, count: 1 } });
    assertTrue(run([1], [2.5], { kind: 'defects' }).result !== null);
  });
});

suite('attribute-capability: missing input', () => {
  test('nothing chosen yet', () => {
    const a = run([1], [10], { countRef: null, sizeRef: null });
    assertDeepEqual([a.empty, a.result, a.hint.key], [true, null, 'needCount']);
  });
  test('size column or constant size missing', () => {
    assertEqual(run([1], [10], { sizeRef: null }).hint.key, 'needSize');
    assertEqual(run([1], [10], { sizeMode: 'constant' }).hint.key, 'needSize');
  });
  test('a deleted column gives a message, not an exception', () => {
    assertEqual(run([1], [10], { countRef: ref('gone') }).hint.key, 'columnMissing');
    assertEqual(run([1], [10], { sizeRef: ref('gone') }).hint.key, 'columnMissing');
  });
  test('no usable row', () => {
    const a = run([null, 'x'], [10, 10]);
    assertDeepEqual([a.hint.key, a.skipped], ['noRows', 2]);
  });
});

suite('attribute-capability: stability', () => {
  const twenty = Array(20).fill(2);
  test('one row: figures, stability unknown', () => {
    const a = run([2], [100]);
    assertTrue(a.result !== null);
    assertEqual(a.stability, 'unknown');
  });
  test('all points within the limits: stable', () => {
    const a = run(twenty, Array(20).fill(100));
    assertDeepEqual([a.stability, a.signals], ['stable', []]);
  });
  test('a point beyond its limit: unstable, with its worksheet row', () => {
    const a = run([null, ...twenty, 15], [null, ...Array(21).fill(100)]);
    assertDeepEqual([a.stability, a.signals], ['unstable', [22]]);
    assertTrue(a.points.at(-1).signal);
  });
  test('no defect anywhere: stable, Z without a finite value', () => {
    const a = run([0, 0, 0], [50, 60, 70]);
    assertDeepEqual([a.stability, a.signals], ['stable', []]);
    assertEqual(a.result.z.value, null);
    assertEqual(a.result.z.upper, null);
    assertTrue(Number.isFinite(a.result.z.lower));
  });
  test('varying sizes get their own limits', () => {
    const a = run([2, 20], [100, 1000]);
    assertTrue(a.points[0].ucl > a.points[1].ucl);
  });
});

suite('attribute-capability: typed totals', () => {
  const totals = (over) => run([], [], { source: 'totals', ...over });
  test('figures without points, stability unknown', () => {
    const a = totals({ totals: { defectives: { count: 8, units: 250 }, defects: { count: null, units: null } } });
    assertClose(a.result.rate.value, 0.032, 1e-12);
    assertDeepEqual([a.points, a.stability, a.result.samples], [[], 'unknown', null]);
  });
  test('uses the totals of the chosen kind', () => {
    const both = { defectives: { count: 8, units: 250 }, defects: { count: 20, units: 10 } };
    assertEqual(totals({ kind: 'defects', totals: both }).result.rate.value, 2);
  });
  test('an incomplete pair asks for the totals', () => {
    assertEqual(totals({ totals: { defectives: { count: 8, units: null }, defects: { count: null, units: null } } }).hint.key, 'needTotals');
  });
});

suite('attribute-capability: judgement', () => {
  const judged = (count, units, target, kind = 'defectives') => run([count], [units], { kind, target }).judgement;
  test('the target for defectives is a percentage', () => {
    assertEqual(judged(0, 1000, { defectives: 1, defects: null }), 'met');
    assertEqual(judged(50, 1000, { defectives: 1, defects: null }), 'missed');
    assertEqual(judged(10, 1000, { defectives: 1, defects: null }), 'undecided');
  });
  test('the target for defects is defects per unit', () => {
    assertEqual(judged(5, 100, { defectives: null, defects: 1 }, 'defects'), 'met');
  });
  test('no target of the chosen kind: no judgement', () => {
    assertEqual(judged(5, 100, { defectives: null, defects: 1 }), null);
  });
});
