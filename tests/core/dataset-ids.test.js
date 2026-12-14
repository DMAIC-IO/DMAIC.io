/**
 * Tests for datasets row ids assigned on the user's write: `withRowIds` and the
 * two setter rules of the model (datasets field, chart edits field with
 * `seriesEdits: true`). Loading and automatic writes add no id.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertThrows } from '../test-utils.js';
import { withRowIds, stateWithRowIds } from '../../js/core/dataset-ids.js';
import { defineModel, datasets, columnRef, object, text, asAutoWrite } from '../../js/core/model.js';

const ref = (c) => ({ instanceId: 'ws-1', columnId: c });

suite('withRowIds', () => {
  test('returns the identical array when every row has an id', () => {
    const rows = [{ x: null, id: 'a' }, { x: null, id: 'b' }];
    assertTrue(withRowIds(rows, () => 'new') === rows);
  });

  test('keeps existing ids and fills only the missing ones', () => {
    let n = 0;
    const rows = [{ x: 1, id: 'a' }, { x: 2 }, { x: 3 }];
    const out = withRowIds(rows, () => `n${++n}`);
    assertDeepEqual(out, [{ x: 1, id: 'a' }, { x: 2, id: 'n1' }, { x: 3, id: 'n2' }]);
    assertTrue(out[0] === rows[0], 'a row with id is kept as it is');
    assertTrue(!('id' in rows[1]), 'the input rows are not changed');
  });

  test('uses uid() by default', () => {
    const [row] = withRowIds([{ x: 1 }]);
    assertTrue(/^[0-9a-f-]{36}$/.test(row.id), `uid-shaped id expected, got ${row.id}`);
  });
});

const Chart = defineModel({
  fields: {
    datasets: datasets({ x: columnRef(), y: columnRef() }, { multi: true }),
    chart: object({ title: text({ optional: true }) }, { default: () => ({}), seriesEdits: true }),
    note: text({ default: '' }),
  },
});

const OLD = { datasets: [{ x: ref('c1'), y: null }, { x: ref('c2'), y: ref('c3'), id: 'keep' }], chart: {}, note: '' };
const hasIds = (rows) => rows.every((r) => typeof r.id === 'string' && r.id !== '');

suite('model — datasets row ids on the user write', () => {
  test('loading id-less rows writes nothing', () => {
    const m = Chart.fromJSON(OLD);
    assertEqual(m.$contentWrites, 0);
    assertDeepEqual(m.toJSON().datasets, OLD.datasets);
  });

  test('the defaults stay id-less', () => {
    assertTrue(!('id' in new Chart().datasets[0]));
  });

  test('writing the datasets field adds ids to id-less rows', () => {
    const m = Chart.fromJSON(OLD);
    m.datasets = [...OLD.datasets, { x: ref('c4'), y: null }];
    assertTrue(hasIds(m.datasets));
    assertEqual(m.datasets[1].id, 'keep');
    assertDeepEqual(m.datasets.map(({ id: _id, ...r }) => r), [...OLD.datasets, { x: ref('c4'), y: null }].map(({ id: _id, ...r }) => r));
  });

  test('writing the chart edits field adds ids to the datasets rows, nothing else lost', () => {
    const m = Chart.fromJSON({ ...OLD, note: 'n' });
    m.chart = { title: 'T' };
    assertTrue(hasIds(m.datasets));
    assertEqual(m.datasets[1].id, 'keep');
    assertDeepEqual(m.datasets[0].x, ref('c1'));
    assertDeepEqual([m.chart, m.note], [{ title: 'T' }, 'n']);
  });

  test('a chart edit leaves datasets at their default untouched: the instance is no content', () => {
    const ViewChart = defineModel({
      fields: { datasets: Chart.schema.fields.datasets },
      view: { chart: Chart.schema.fields.chart },
    });
    const m = new ViewChart();
    m.chart = { title: 'T' };
    assertTrue(!('id' in m.datasets[0]));
    assertEqual(m.hasContent(), false);
    assertEqual(m.$contentWrites, 0);
  });

  test('a datasets field at its default gets ids when the user writes it', () => {
    const m = new Chart();
    m.datasets = [{ x: ref('c1'), y: null }];
    assertTrue(hasIds(m.datasets));
  });

  test('a chart edit rejected by an invariant leaves the datasets rows id-less', () => {
    const Guarded = defineModel({
      fields: { ...Chart.schema.fields },
      invariants: { noBad: { fields: ['chart'], test(mm) { return mm.chart.title !== 'bad'; } } },
    });
    const m = Guarded.fromJSON(OLD);
    assertThrows(() => { m.chart = { title: 'bad' }; }, /noBad/);
    assertDeepEqual(m.toJSON().datasets, OLD.datasets);
    assertDeepEqual(m.chart, {});
  });

  test('a field without seriesEdits adds no ids', () => {
    const m = Chart.fromJSON(OLD);
    m.note = 'x';
    assertTrue(!('id' in m.datasets[0]));
  });

  test('an automatic write adds no ids', () => {
    const m = Chart.fromJSON(OLD);
    asAutoWrite(m, () => { m.chart = { title: 'T' }; m.datasets = [{ x: ref('c9'), y: null }]; });
    assertTrue(!('id' in m.datasets[0]));
    assertEqual(m._auto, 0, 'the counter is back at 0');
  });

  test('ids keep their value on the next write', () => {
    const m = Chart.fromJSON(OLD);
    m.chart = { title: 'T' };
    const ids = m.datasets.map((r) => r.id);
    m.chart = { title: 'U' };
    m.datasets = [...m.datasets];
    assertDeepEqual(m.datasets.map((r) => r.id), ids);
  });
});

suite('stateWithRowIds — new content from an example or a prefill', () => {
  test('gives every datasets row an id, keeps existing ids and the other fields', () => {
    const out = stateWithRowIds(Chart, { ...OLD, note: 'n' });
    assertTrue(hasIds(out.datasets));
    assertEqual(out.datasets[1].id, 'keep');
    assertDeepEqual(out.datasets[0].x, ref('c1'));
    assertEqual(out.note, 'n');
    assertDeepEqual(Chart.fromJSON(out).datasets, out.datasets);
  });

  test('leaves a datasets field at its default without ids', () => {
    const state = { datasets: new Chart().datasets, note: 'n' };
    assertTrue(stateWithRowIds(Chart, state) === state);
  });

  test('returns the state itself for a model without datasets or a state that does not load', () => {
    const Plain = defineModel({ fields: { note: text({ default: '' }) } });
    const plain = { note: 'x' };
    assertTrue(stateWithRowIds(Plain, plain) === plain);
    const broken = { datasets: 'no list' };
    assertTrue(stateWithRowIds(Chart, broken) === broken);
  });
});
