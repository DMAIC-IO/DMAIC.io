/**
 * Datasets modules: the optional row `id` is a format change, so each module
 * carries a new schema version whose migration step is the identity
 * (`rowIdsOptional`) — nothing is written on load, `id` stays absent.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { loadModel } from '../../js/core/initial-model.js';
import { schemaApiEntry } from '../../js/core/api/api-schema.js';

/** [module id, previous version, version with row ids]; later versions may follow. */
const MODULES = [
  ['bar', '1.0', '1.1'], ['boxplot', '1.0', '1.1'], ['heatmap', '1.0', '1.1'],
  ['individual-value-plot', '1.0', '1.1'], ['mosaic', '1.0', '1.1'], ['pareto', '1.0', '1.1'],
  ['pie-chart', '1.0', '1.1'], ['probability-plot', '1.0', '1.1'],
  ['xy-plot', '1.1', '1.2'], ['contour-plot', '1.1', '1.2'], ['histogram', '2.0', '2.1'],
];

suite('datasets modules: row ids schema version', () => {
  for (const [id, from, to] of MODULES) {
    test(`${id}: ${from} → ${to} via rowIdsOptional, ids stay absent`, async () => {
      const mod = await import(`../../js/modules/${id}/domain/model.js`);
      const { State } = mod;
      const { rowIdsOptional } = await import(`../../js/modules/${id}/domain/migrations.js`);
      assertTrue(Number(State.schema.version) >= Number(to), `version ${State.schema.version} is older than ${to}`);
      assertEqual(State.schema.migrations[`${from}→${to}`], rowIdsOptional);
      const state = { datasets: [{ x: null }] };
      assertEqual(rowIdsOptional(state), state);
      const old = loadModel(State, { _schema: { version: from }, datasets: [{}] }).datasets;
      assertTrue(old.length > 0 && !('id' in old[0]), 'migration must not add ids');
    });
    test(`${id}: a ${to} state with row ids reads back with ids`, async () => {
      const { State } = await import(`../../js/modules/${id}/domain/model.js`);
      const m = loadModel(State, { _schema: { version: to }, datasets: [{ id: 'row-a' }] });
      assertDeepEqual(m.datasets.map((d) => d.id), ['row-a']);
    });
  }
});

suite('datasets with extension: describe declares the row id', () => {
  test('xy-plot: the row keys list id as an optional string', async () => {
    const { State } = await import('../../js/modules/xy-plot/domain/model.js');
    const keys = schemaApiEntry(State).fields.datasets.keys;
    assertDeepEqual(keys.id, { type: 'string', help: '', optional: true });
  });
});
