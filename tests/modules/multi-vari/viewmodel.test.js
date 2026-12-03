/**
 * Multi-Vari: Viewmodel-Bausteine (viewmodel/present.js) ohne DOM.
 *
 * Der Lauf `analysis` läuft hier über den echten Task-Host
 * (`createAsyncTasks`) mit der Reaktivität aus `@vue/reactivity`; das
 * Arbeitsblatt ist ein reaktiver Leser (`ctx.source`) über gespeicherte Stände. Geprüft werden
 * Entprellung, Abhängigkeiten (Anzeigeschalter rechnen nicht neu), die
 * Streifen-Konfiguration und der Fehlertext.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { reactive, effect, stop } from '@vue/reactivity';
import { asyncTask, createAsyncTasks, defineAsyncTaskSlots } from '../../../js/core/async-task.js';
import { storedSource } from '../../helpers/stored-source.js';
import { spySource } from '../../helpers/sheet-source.js';
import { State } from '../../../js/modules/multi-vari/domain/model.js';
import {
  analysisRun, readSourceColumn, buildStrips, errorTextOf, fmt, pct, vcView, readInputs, warningText, RERUN_DELAY,
  vcTableDescriptor, factorTableDescriptor,
} from '../../../js/modules/multi-vari/viewmodel/present.js';

/** Leser über ein reaktives Blatt `cols` (Spalten-Id → Werte); read hängt an jeder Spalte. */
function reactiveSource(cols, onRead = () => {}) {
  return {
    read(instanceId, options) {
      onRead();
      const columns = Object.keys(cols).map((id) => ({ id, name: id, values: [...cols[id]] }));
      return storedSource({ ws1: { sheets: [{ id: 's1', name: 'S', state: { rowCount: Math.max(0, ...columns.map((c) => c.values.length)), columns } }] } }).read(instanceId, options);
    },
    list() { return []; },
  };
}

const ref = (col) => ({ instanceId: 'ws1', sheetId: 's1', columnId: col });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Übersetzer, der Schlüssel und Parameter sichtbar zurückgibt. */
const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);

/**
 * Viewmodel-Attrappe: reaktives Model, Arbeitsblatt hinter `column(ref)`,
 * Task-Host mit dem Lauf aus present.js und einem Spion statt `analyze`.
 */
function host() {
  const sheet = reactive({
    m1: [1, 2, 3, 4], m2: [5, 6, 7, 8], a: ['x', 'x', 'y', 'y'], b: ['p', 'q', 'p', 'q'],
  });
  const calls = [];
  const spy = (input) => { calls.push(input); return { result: { n: input.measurement.values.length }, error: null }; };
  let columnReads = 0;
  const source = reactiveSource(sheet, () => { columnReads += 1; });
  const comp = {
    model: new State(),
    column(r) { return readSourceColumn(source, r); },
  };
  defineAsyncTaskSlots(comp, ['analysis']);
  const vm = reactive(comp);
  vm.model.measurement = ref('m1');
  vm.model.setFactorColumn({ id: 'f1', ref: ref('a') });
  vm.model.setFactorColumn({ id: 'f2', ref: ref('b') });
  const tasks = createAsyncTasks({
    defs: { analysis: asyncTask({ auto: true, run: analysisRun(spy) }) },
    vm,
    reactivity: { effect: (fn) => effect(fn), release: (h) => stop(h) },
    checkArgs: () => ({}),
  });
  return { vm, sheet, calls, tasks, reads: () => columnReads };
}

suite('Multi-Vari Viewmodel — Lauf analysis', () => {
  test('zwei Änderungen eines Bezugs innerhalb von 120 ms ergeben genau einen Aufruf von analyze', async () => {
    const h = host();
    await h.tasks.settle(1000);
    const before = h.calls.length;
    h.vm.model.measurement = ref('m2');
    await wait(40);
    h.vm.model.measurement = ref('m1');
    await h.tasks.settle(1000);
    assertEqual(h.calls.length - before, 1);
    assertDeepEqual(h.calls.at(-1).measurement.values, [1, 2, 3, 4]);
    assertEqual(h.vm.analysis.result.n, 4);
    h.tasks.release();
  });

  test('eine Änderung im Arbeitsblatt startet den Lauf neu', async () => {
    const h = host();
    await h.tasks.settle(1000);
    const before = h.calls.length;
    h.sheet.m1 = [9, 9, 9, 9, 9];
    await h.tasks.settle(1000);
    assertEqual(h.calls.length - before, 1);
    assertDeepEqual(h.calls.at(-1).measurement.values, [9, 9, 9, 9, 9]);
    h.tasks.release();
  });

  test('das Umschalten von showPoints startet analysis nicht neu', async () => {
    const h = host();
    await h.tasks.settle(1000);
    const calls = h.calls.length;
    const reads = h.reads();
    h.vm.model.showPoints = false;
    h.vm.model.connectMeans = false;
    h.vm.model.showGroupMean = false;
    h.vm.model.showRefLine = false;
    await wait(RERUN_DELAY + 30);
    assertEqual(h.vm._asyncTasks.analysis.running, false);
    assertEqual(h.reads(), reads);
    assertEqual(h.calls.length, calls);
    h.tasks.release();
  });

  test('der Snapshot nimmt nur belegte Faktorzeilen, ohne Messwert kein Messwert', () => {
    const m = new State();
    m.setFactorColumn({ id: 'f2', ref: ref('b') });
    const input = readInputs(m, (r) => ({ values: [r.columnId], name: r.columnId }));
    assertEqual(input.measurement, null);
    assertDeepEqual(input.factors, [{ values: ['b'], name: 'b' }]);
    assertEqual(input.modelForm, 'nested');
    assertEqual(input.estimator, 'anova');
  });
});

/** Ergebnis mit `count` Streifen. */
function resultWith(count, extra = {}) {
  return {
    strips: Array.from({ length: count }, (_, idx) => ({ idx, rowLevel: `R${idx}`, panels: [] })),
    seriesLevels: ['s1'], factorNames: ['Achse', 'Serie'], grandMean: 5, n: 8, droppedRows: 0,
    warnings: [], yMin: 1, yMax: 9, balanced: true, panelCount: count, limits: [], renderable: true, vc: null,
    ...extra,
  };
}

const display = (over = {}) => ({
  showPoints: true, connectMeans: true, showGroupMean: true, showRefLine: true,
  yLabel: 'Messwert', refLabel: 'Gesamtmittel', ...over,
});

suite('Multi-Vari Viewmodel — Leser', () => {
  test('readSourceColumn liest nur über read und liefert Werte und Namen', () => {
    const base = reactiveSource({ m1: [1, 2, 3, 4] });
    const spy = spySource(base);
    assertDeepEqual(readSourceColumn(spy, ref('m1')), { values: [1, 2, 3, 4], name: 'm1' });
    assertDeepEqual(readSourceColumn(spy, ref('nope')), { values: null, name: null });
  });

  test('eine worksheet:dataChanged-Änderung der Messwertspalte startet den Lauf neu', async () => {
    const h = host();
    await h.tasks.settle(1000);
    const before = h.calls.length;
    h.sheet.m1 = [4, 3, 2, 1];
    await h.tasks.settle(1000);
    assertEqual(h.calls.length - before, 1);
    assertDeepEqual(h.calls.at(-1).measurement.values, [4, 3, 2, 1]);
    h.tasks.release();
  });
});

suite('Multi-Vari Viewmodel — Streifen', () => {
  test('ohne Ergebnis und bei renderable === false keine Streifen', () => {
    assertDeepEqual(buildStrips(null, display()), []);
    assertDeepEqual(buildStrips(resultWith(2, { renderable: false }), display()), []);
  });

  test('legacyEditKey: multi-vari, multi-vari#2, multi-vari#3', () => {
    const keys = buildStrips(resultWith(3), display()).map((s) => s.legacyEditKey);
    assertDeepEqual(keys, ['multi-vari', 'multi-vari#2', 'multi-vari#3']);
  });

  test('X-Beschriftung nur am letzten Streifen', () => {
    const strips = buildStrips(resultWith(3), display());
    assertDeepEqual(strips.map((s) => s.config.xLabel), ['', '', 'Achse']);
    assertDeepEqual(strips.map((s) => s.config.showXLabel), [false, false, true]);
  });

  test('gemeinsame y-Domäne, Referenzlinie und Schalter', () => {
    const [s] = buildStrips(resultWith(1), display({ showPoints: false }));
    assertEqual(s.config.sharedYMin, 1);
    assertEqual(s.config.sharedYMax, 9);
    assertEqual(s.config.refValue, 5);
    assertEqual(s.config.refLabel, 'Gesamtmittel');
    assertEqual(s.config.yLabel, 'Messwert');
    assertEqual(s.config.rowLabel, 'R0');
    assertEqual(s.config.showPoints, false);
    assertEqual(s.config.showLegend, true);
    assertTrue(typeof s.key === 'string');
  });

  test('mit showRefLine: false ist refValue null', () => {
    const strips = buildStrips(resultWith(2), display({ showRefLine: false }));
    assertDeepEqual(strips.map((s) => s.config.refValue), [null, null]);
  });
});

suite('Multi-Vari Viewmodel — Fehlertext', () => {
  test('ohne Messwert leer, sonst Schlüssel bzw. Engine-Text wie in der Altform', () => {
    assertEqual(errorTextOf(null, null, t), '');
    assertEqual(errorTextOf({ result: null, error: null, message: null }, null, t), '');
    assertEqual(errorTextOf({ result: null, error: 'errNeedFactors', message: null }, null, t), 'errNeedFactors');
    assertEqual(errorTextOf({ result: null, error: 'errNoData', message: null }, null, t), 'errNoData');
    // Gruppierung wirft: auch dann steht der übersetzte Satz um die Meldung der Engine.
    assertEqual(errorTextOf({ result: null, error: 'errCompute', message: 'kaputt' }, null, t), 'errCompute{"msg":"kaputt"}');
    // Zerlegung scheitert, das Ergebnis bleibt: errCompute mit der Meldung.
    assertEqual(errorTextOf({ result: resultWith(1), error: 'errCompute', message: 'singulär' }, null, t), 'errCompute{"msg":"singulär"}');
    // Der Lauf selbst wirft.
    assertEqual(errorTextOf(null, 'Absturz', t), 'errCompute{"msg":"Absturz"}');
  });
});

suite('Multi-Vari Viewmodel — Warnungstext', () => {
  test('Größengrenze nennt Spalte, Anzahl und Maximum', () => {
    const result = { limits: [{ code: 'tooManyAxisLevels', column: 'Nest', count: 40, max: 30 }] };
    assertEqual(warningText(result, 'tooManyAxisLevels', t), 'warn_tooManyAxisLevels{"col":"Nest","count":40,"max":30}');
  });
  test('Warnung ohne Grenze und verworfene Zeilen', () => {
    assertEqual(warningText({ limits: [] }, 'unbalanced', t), 'warn_unbalanced');
    assertEqual(warningText({ droppedRows: 3 }, 'droppedRows', t), 'warnDroppedRows{"count":3}');
  });
});

suite('multi-vari: Zahlen nach App-Sprache', () => {
  const result = {
    vc: {
      totalVariance: 4,
      terms: [
        { id: 'A', label: 'A', percent: 12.34, variance: 0.5 },
        { id: 'Error', label: 'Error', percent: 87.66, variance: 3.5 },
      ],
    },
  };

  test('fmt: vier Stellen, Komma in de, Punkt in en, Strich ohne Wert', () => {
    assertEqual(fmt(1.23456, 'de'), '1,2346');
    assertEqual(fmt(1.23456, 'en'), '1.2346');
    assertEqual(fmt(NaN, 'de'), '–');
  });

  test('pct: eine Stelle, Komma in de, Punkt in en', () => {
    assertEqual(pct(12.34, 'de'), '12,3');
    assertEqual(pct(12.34, 'en'), '12.3');
    assertEqual(pct(undefined, 'en'), '–');
  });

  test('vcView: Summenzeile und größter Anteil in der Sprache', () => {
    const de = vcView(result, t, 'de');
    assertEqual(de.totalVariance, '4,0000');
    assertEqual(de.totalSd, '2,0000');
    assertEqual(de.totalPercent, '100,0');
    assertEqual(de.largestPercent, '87,7 %');
    const en = vcView(result, t, 'en');
    assertEqual(en.totalVariance, '4.0000');
    assertEqual(en.largestPercent, '87.7 %');
    assertTrue(en.interpretation.includes('87.7'));
  });

  test('vcView: ohne Streuung kein größter Anteil, der Satz sagt es', () => {
    const terms = ['A', 'Error'].map((id) => ({ id, label: id, percent: 0, variance: 0 }));
    const view = vcView({ vc: { totalVariance: 0, terms } }, t, 'de');
    assertEqual(view.largest, null);
    assertEqual(view.interpretation, 'interpretationNone');
    assertEqual(vcView({ vc: null }, t, 'de').interpretation, '');
  });
});

suite('multi-vari: Tabellen-Export (Deskriptoren)', () => {
  const result = {
    vc: {
      totalVariance: 4,
      terms: [
        { id: 'A', label: 'Schicht', df: 1, ss: 2.5, ms: 2.5, variance: 0.5, sd: Math.sqrt(0.5), percent: 12.5 },
        { id: 'B', label: 'Nest', df: null, ss: NaN, ms: undefined, variance: 0, sd: 0, percent: 0 },
        { id: 'Error', label: 'Error', df: 6, ss: 21, ms: 3.5, variance: 3.5, sd: Math.sqrt(3.5), percent: 87.5 },
      ],
    },
  };

  test('vcTableDescriptor: Rohwerte, Rest übersetzt, nicht endliche Werte null, Summenzeile', () => {
    const d = vcTableDescriptor(result, t);
    assertEqual(d.title, 'vcTitle');
    assertDeepEqual(d.columns, [
      { label: 'tableTerm', type: 'text' },
      { label: 'tableDf', type: 'numeric' },
      { label: 'tableSs', type: 'numeric' },
      { label: 'tableMs', type: 'numeric' },
      { label: 'tableVariance', type: 'numeric' },
      { label: 'tableSd', type: 'numeric' },
      { label: 'tablePercent', type: 'numeric' },
    ]);
    assertDeepEqual(d.rows, [
      ['Schicht', 1, 2.5, 2.5, 0.5, Math.sqrt(0.5), 12.5],
      ['Nest', null, null, null, 0, 0, 0],
      ['termError', 6, 21, 3.5, 3.5, Math.sqrt(3.5), 87.5],
      ['tableTotal', null, null, null, 4, 2, 100],
    ]);
  });

  test('vcTableDescriptor: ohne Ergebnis oder ohne Zerlegung null', () => {
    assertEqual(vcTableDescriptor(null, t), null);
    assertEqual(vcTableDescriptor({ vc: null }, t), null);
    assertEqual(vcTableDescriptor({ vc: { totalVariance: 0, terms: [] } }, t), null);
  });

  test('factorTableDescriptor: Rolle und Spaltenname je Zeile, ohne Bezug null', () => {
    const factors = [{ id: 'f1', ref: ref('a') }, { id: 'f2', ref: null }];
    const nameOf = (r) => (r ? `Spalte ${r.columnId}` : null);
    assertDeepEqual(factorTableDescriptor(factors, nameOf, t), {
      title: 'factors',
      columns: [{ label: 'factorTableRole', type: 'text' }, { label: 'factorTableColumn', type: 'text' }],
      rows: [['factorRole_0', 'Spalte a'], ['factorRole_1', null]],
    });
    assertEqual(factorTableDescriptor([], nameOf, t), null);
  });

  test('Vorlage: beide Tabellen liegen in einem x-table-export-Element', async () => {
    const res = await fetch(new URL('../../../js/modules/multi-vari/resources/view.html', import.meta.url));
    const html = await res.text();
    for (const [name, dataRef] of [['factorTableExport', 'factor-table'], ['vcTableExport', 'vc-table']]) {
      const open = html.indexOf(`x-table-export="${name}"`);
      const table = html.lastIndexOf('<table', html.indexOf(`data-ref="${dataRef}"`));
      assertTrue(open >= 0 && open < table, `${dataRef} ohne x-table-export="${name}"`);
      assertTrue(html.slice(open, table).match(/<table\b/g) === null, `${dataRef}: anderes <table> dazwischen`);
    }
  });
});
