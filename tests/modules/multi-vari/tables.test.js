/**
 * Multi-vari: the linkable table of the variance components
 * (domain/tables.js) — keys, raw values, computed without the view.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tables, { varianceTable } from '../../../js/modules/multi-vari/domain/tables.js';
import { State } from '../../../js/modules/multi-vari/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const SRC = sheetSource({
  y: [10, 11, 14, 15, 20, 22, 25, 26],
  shift: ['a', 'a', 'a', 'a', 'b', 'b', 'b', 'b'],
  part: ['p', 'p', 'q', 'q', 'p', 'p', 'q', 'q'],
}, { types: { shift: 'text', part: 'text' }, names: { shift: 'Shift', part: 'Part' } });
const t = (key) => key;

const make = (measurement, factors, rest = {}) => State.fromJSON({
  _schema: { version: State.schema.version },
  measurement: measurement ? ref(measurement) : null,
  factors: factors.map((c, i) => ({ id: `f${i}`, ref: c ? ref(c) : null })),
  ...rest,
});
const build = (m) => {
  const d = tables.varianceComponents({ model: m, d: derivedReader(m, SRC, t), src: SRC, t, params: {} });
  return d && checkLinkable('multi-vari', 'varianceComponents', d);
};

suite('multi-vari linkable tables', () => {
  test('variance components: keys, terms, error and total', () => {
    const d = build(make('y', ['shift', 'part'], { modelForm: 'crossed' }));
    assertDeepEqual(d.columns.map((c) => c.key), ['term', 'df', 'ss', 'ms', 'variance', 'sd', 'percent']);
    const labels = d.rows.map((r) => r[0]);
    assertTrue(labels.includes('Shift') && labels.includes('Part'), 'factors by column name');
    assertDeepEqual(labels.slice(-2), ['termError', 'tableTotal']);
    const parts = d.rows.slice(0, -1).reduce((sum, r) => sum + r[4], 0);
    assertTrue(Math.abs(parts - d.rows.at(-1)[4]) < 1e-9, 'the components add up to the total');
  });

  test('raw values, a missing number is null, the error term is translated', () => {
    const vc = {
      totalVariance: 4,
      terms: [
        { id: 'A', label: 'Schicht', df: 1, ss: 2.5, ms: 2.5, variance: 0.5, sd: Math.sqrt(0.5), percent: 12.5 },
        { id: 'B', label: 'Nest', df: null, ss: NaN, ms: undefined, variance: 0, sd: 0, percent: 0 },
        { id: 'Error', label: 'Error', df: 6, ss: 21, ms: 3.5, variance: 3.5, sd: Math.sqrt(3.5), percent: 87.5 },
      ],
    };
    const d = varianceTable({ vc }, t);
    assertEqual(d.title, 'vcTitle');
    assertDeepEqual(d.rows, [
      ['Schicht', 1, 2.5, 2.5, 0.5, Math.sqrt(0.5), 12.5],
      ['Nest', null, null, null, 0, 0, 0],
      ['termError', 6, 21, 3.5, 3.5, Math.sqrt(3.5), 87.5],
      ['tableTotal', null, null, null, 4, 2, 100],
    ]);
  });

  test('without a result or a decomposition there is no table', () => {
    assertEqual(varianceTable(null, t), null);
    assertEqual(varianceTable({ vc: null }, t), null);
    assertEqual(varianceTable({ vc: { totalVariance: 0, terms: [] } }, t), null);
  });

  test('no measurement, a removed one or a single factor gives no result', () => {
    assertEqual(build(make(null, ['shift', 'part'])), null);
    assertEqual(build(make('gone', ['shift', 'part'])), null);
    assertEqual(build(make('y', ['shift', null])), null);
  });
});
