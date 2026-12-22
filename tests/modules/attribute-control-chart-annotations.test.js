/**
 * Attribute control chart: point annotations (domain/annotations.js,
 * domain/migrations.js, model commands `annotate` / `removeAnnotation`,
 * derived `signalLog`). Annotations belong to the plotted pair of columns.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { State } from '../../js/modules/attribute-control-chart/domain/model.js';
import { from10 } from '../../js/modules/attribute-control-chart/domain/migrations.js';
import { annotationsOf } from '../../js/modules/attribute-control-chart/domain/annotations.js';
import { annotationEntry } from '../../js/core/point-annotations.js';
import { writableByApi } from '../../js/core/api/api-schema.js';
import { evaluateDerived } from '../../js/core/derived.js';
import { sheetSource } from '../helpers/sheet-source.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const T = (k) => `«${k}»`;
const derived = (m, names, src) => evaluateDerived(m, src, names, T);

const WORKSHEET = await (await fetch(new URL('../../js/modules/attribute-control-chart/resources/examples/worksheets/spc-attribute-p-defects.json', import.meta.url))).json();
const COLS = Object.fromEntries(WORKSHEET.sheets[0].state.columns.map((c) => [c.id, c.values]));
const P_SRC = sheetSource({ ...COLS, 'c-other': COLS['c-stichprobe'].map((n) => n + 1) });
const pModel = () => State.fromJSON({ chartTypeId: 'p', defectsRef: ref('c-defekte'), sizeRef: ref('c-stichprobe') });

suite('attribute-control-chart annotations', () => {
  test('every inline annotation entry shape has exactly the keys of annotationEntry()', () => {
    const want = Object.keys(annotationEntry().shape);
    const f = State.schema.fields;
    assertDeepEqual(Object.keys(f.annotations.value.shape), want);
    assertDeepEqual(Object.keys(f.pairAnnotations.item.shape.annotations.value.shape), want);
  });

  test('stored annotation fields are not api-writable; annotate is a command', () => {
    for (const k of ['annotations', 'annotationPair', 'pairAnnotations']) assertEqual(writableByApi(State.schema.fields[k]), false, k);
    assertDeepEqual(Object.keys(State.schema.commands), ['toggleRule', 'removeAnnotation', 'annotate']);
    assertEqual('excluded' in State.schema.commands.annotate.params, false);
  });

  test('defaults and version 1.2', () => {
    const m = new State();
    assertEqual(m.toJSON()._schema.version, '1.2');
    assertDeepEqual(plain(m.annotations), {});
    assertEqual(m.annotationPair, null);
    assertDeepEqual(plain(m.pairAnnotations), []);
  });

  test('migration 1.0 to 1.1 adds empty annotation fields and keeps the rest', () => {
    const old = { chartTypeId: 'c', defectsRef: ref('d'), enabledRules: [1, 2] };
    assertDeepEqual(from10(old), { ...old, annotations: {}, annotationPair: null, pairAnnotations: [] });
    const loaded = State.fromJSON({ _schema: { version: '1.0' }, ...old });
    assertDeepEqual(plain(loaded.annotations), {});
    assertEqual(loaded.annotationPair, null);
    assertDeepEqual(plain(loaded.pairAnnotations), []);
    assertEqual(loaded.chartTypeId, 'c');
  });

  test('annotate on a p chart stores under the current pair; no range check', () => {
    const m = pModel();
    m.annotate({ index: 19, comment: 'Charge gesperrt', date: '2026-12-14', user: 'Anna' });
    m.annotate({ index: 999, comment: 'ghost' });
    assertDeepEqual(plain(m.annotations[19]), { comment: 'Charge gesperrt', excluded: false, date: '2026-12-14', user: 'Anna' });
    assertDeepEqual(plain(m.annotationPair), { defectsRef: ref('c-defekte'), sizeRef: ref('c-stichprobe') });
    assertTrue(Object.hasOwn(m.annotations, '999'));
  });

  test('annotate merges: only the given values are overwritten; an empty entry is removed', () => {
    const m = pModel();
    m.annotate({ index: 3, comment: 'x', user: 'Anna' });
    m.annotate({ index: 3, date: '2026-01-02' });
    assertDeepEqual(plain(m.annotations[3]), { comment: 'x', excluded: false, date: '2026-01-02', user: 'Anna' });
    m.annotate({ index: 3, comment: '', date: '', user: '' });
    assertEqual(Object.hasOwn(m.annotations, '3'), false);
  });

  test('switching sizeRef hides the note and switching back shows it again', () => {
    const m = pModel();
    m.annotate({ index: 19, comment: 'A' });
    assertEqual(annotationsOf(m)[19].comment, 'A');
    m.sizeRef = ref('c-other');
    assertDeepEqual(plain(annotationsOf(m)), {});
    m.annotate({ index: 19, comment: 'B' });
    assertEqual(annotationsOf(m)[19].comment, 'B');
    assertEqual(m.annotations[19].comment, 'A', 'the first pair keeps its place');
    assertEqual(m.pairAnnotations.length, 1);
    m.sizeRef = ref('c-stichprobe');
    assertEqual(annotationsOf(m)[19].comment, 'A');
    m.sizeRef = ref('c-other');
    assertEqual(annotationsOf(m)[19].comment, 'B');
  });

  test('sizeRef is compared only for chart types that need a sample size', () => {
    const m = State.fromJSON({ chartTypeId: 'c', defectsRef: ref('c-defekte'), sizeRef: ref('c-stichprobe') });
    m.annotate({ index: 2, comment: 'c chart' });
    m.sizeRef = ref('c-other');
    assertEqual(annotationsOf(m)[2].comment, 'c chart');
    m.defectsRef = ref('c-stichprobe');
    assertDeepEqual(plain(annotationsOf(m)), {});
  });

  test('removeAnnotation removes an existing entry and rejects an unknown one', () => {
    const m = pModel();
    m.annotate({ index: 4, comment: 'x' });
    assertThrows(() => m.removeAnnotation({ index: 5 }));
    m.removeAnnotation({ index: 4 });
    assertDeepEqual(plain(annotationsOf(m)), {});
  });

  test('signalLog of the p example lists its signal points unacknowledged; annotations show; beyond the count are ignored', () => {
    const m = pModel();
    const d0 = derived(m, ['signalLog', 'result'], P_SRC);
    assertTrue(d0.result.signals.length > 0, 'the example signals');
    assertDeepEqual(d0.signalLog.map((e) => e.index), d0.result.signals);
    assertTrue(d0.signalLog.every((e) => e.acknowledged === false && e.comment === '' && e.excluded === false));
    const first = d0.signalLog[0].index;
    m.annotate({ index: first, comment: 'Ursache', date: '2026-12-14', user: 'Anna' });
    m.annotate({ index: 999, comment: 'ghost' });
    const log = derived(m, ['signalLog'], P_SRC).signalLog;
    assertDeepEqual(plain(log[0]), { index: first, rules: log[0].rules, comment: 'Ursache', date: '2026-12-14', user: 'Anna', excluded: false, acknowledged: true, row: null });
    assertTrue(log[0].rules.length > 0);
    assertEqual(log.some((e) => e.index === 999), false);
    assertDeepEqual(derived(new State(), ['signalLog'], P_SRC).signalLog, []);
  });
});
