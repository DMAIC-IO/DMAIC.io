/**
 * Process capability: the linkable tables (domain/tables.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tables from '../../../js/modules/process-capability/domain/tables.js';
import { State } from '../../../js/modules/process-capability/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { storedSource } from '../../helpers/stored-source.js';

const VALS = [9.8, 10.1, 10.0, 9.9, 10.2, 10.05, 9.95, 10.1, 9.85, 10.0];
const SRC = storedSource({});
const t = (key) => key;

const make = (params) => {
  const m = State.fromJSON({ _schema: { version: '1.0' }, embeddedValues: VALS });
  m.params = { ...m.params, ...params };
  return m;
};
const build = (m, name) => {
  const d = tables[name]({ model: m, d: derivedReader(m, SRC, t), src: SRC, t, params: {} });
  return d && checkTableDescriptor(d);
};

suite('process-capability linkable tables', () => {
  test('ppm: a row per kind, keyed columns, null for a missing limit', () => {
    const d = build(make({ lsl: 9.5 }), 'ppm');
    assertDeepEqual(d.columns.map((c) => c.key), ['kind', 'below', 'above', 'total']);
    assertDeepEqual(d.rows.map((r) => r[0]), ['ppmRowObserved', 'ppmRowWithin', 'ppmRowOverall']);
    assertEqual(typeof d.rows[1][1], 'number');
    assertEqual(d.rows[1][2], null);
  });

  test('stats: a removed limit removes its column, the other keys stay', () => {
    const both = build(make({ lsl: 9.5, usl: 10.5 }), 'stats');
    assertDeepEqual(both.columns.map((c) => c.key), ['n', 'mean', 'sigmaWithin', 's', 'min', 'max', 'lsl', 'usl', 'tolerance', 'target']);
    assertDeepEqual([both.rows[0][0], both.rows[0][6], both.rows[0][7]], [10, 9.5, 10.5]);
    const lower = build(make({ lsl: 9.5 }), 'stats');
    assertDeepEqual(lower.columns.map((c) => c.key), ['n', 'mean', 'sigmaWithin', 's', 'min', 'max', 'lsl']);
  });

  test('stats: no column name depends on the data', () => {
    const names = build(make({ lsl: 9.5, usl: 10.5 }), 'stats').columns.map((c) => c.label);
    assertTrue(names.includes('statStddevWithin'), names.join());
  });

  test('indices: always four rows, values and bounds of the result', () => {
    const both = make({ lsl: 9.5, usl: 10.5 });
    const { result } = derivedReader(both, SRC, t)('analysis');
    const d = build(both, 'indices');
    assertDeepEqual(d.columns.map((c) => c.key), ['index', 'value', 'lower', 'upper']);
    assertDeepEqual(d.rows, ['Cp', 'Cpk', 'Pp', 'Ppk'].map((k) => [k, result[k], ...result[`${k}CI`]]));
    const lower = build(make({ lsl: 9.5 }), 'indices');
    assertDeepEqual(lower.rows.map((r) => r[0]), ['Cp', 'Cpk', 'Pp', 'Ppk']);
    assertDeepEqual(lower.rows[0], ['Cp', null, null, null], 'Cp needs both limits');
    assertEqual(typeof lower.rows[1][1], 'number');
  });

  test('no result without data', () => {
    const m = new State();
    assertEqual(build(m, 'indices'), null);
    assertEqual(build(m, 'stats'), null);
    assertEqual(build(m, 'ppm'), null);
  });
});
