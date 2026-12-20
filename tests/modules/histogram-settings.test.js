/**
 * Histogram: chart settings are a content field (spec 2026-12-20-chart-edits-on-api).
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertThrows } from '../test-utils.js';
import { State } from '../../js/modules/histogram/domain/model.js';
import { schemaOf, setFields } from '../../js/core/model.js';
import { schemaApiEntry } from '../../js/core/api/api-schema.js';

suite('histogram — chart settings as content', () => {
  test('histogramChart is a field, not a view field', () => {
    const s = schemaOf(State);
    assertTrue('histogramChart' in s.fields);
    assertTrue(!('histogramChart' in s.view));
  });

  test('on the api: settable and read', () => {
    const entry = schemaApiEntry(State);
    assertTrue(entry.settable.includes('histogramChart'));
    assertTrue(!entry.viewFields.includes('histogramChart'));
  });

  test('a stored state loads unchanged (flat storage, no migration)', () => {
    const chart = { title: 'Füllgewicht', plotFill: { mode: 'solid', color: '#eef' }, series: [{ key: 'r1', name: 'A', fillColor: '#123456' }] };
    const m = State.fromJSON({ _schema: { name: 'histogram', version: '2.1' }, histogramChart: chart, showStats: false });
    assertDeepEqual(m.histogramChart, chart);
    assertEqual(m.toJSON().histogramChart.title, 'Füllgewicht');
    assertEqual(m.showStats, false);
  });

  test('a title alone makes the instance content', () => {
    const m = new State();
    assertEqual(m.hasContent(), false);
    setFields(m, { histogramChart: { title: 'Nur ein Titel' } });
    assertEqual(m.hasContent(), true);
  });

  test('instance.set rejects an invalid colour', () => {
    const m = new State();
    assertThrows(() => setFields(m, { histogramChart: { titleColor: 'blau' } }), /histogramChart\.titleColor/);
  });
});
