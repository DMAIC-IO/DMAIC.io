/**
 * Regelkarte für Variablen: die SPC-Kachel (tile/tile.js) ohne DOM. Prüft
 * die Anzeige-Zahlen gegen das Modul (beide Altprojekte und drei Beispiele,
 * `en` und `de`; mit Stufen, Ausschlüssen und eingefrorenen Grenzen), den
 * Fehlerfall ohne Wurf, gelöschte Spalten, die Einstellungen und `enumerate`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tile from '../../../js/modules/control-chart/tile/tile.js';
import { engineRuns, analyze, inputsOf, resultOf } from '../../../js/modules/control-chart/domain/analyze.js';
import { State } from '../../../js/modules/control-chart/domain/model.js';
import { kpiOf } from '../../../js/modules/control-chart/viewmodel/present.js';
import { createSource } from '../../../js/core/source-reader.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sourceColumns } from '../../../js/core/source-columns.js';
import { readSettings, checkValue } from '../../../js/core/model.js';
import { Settings } from '../../../js/modules/control-chart/tile/settings.js';
import { validateSchema, resolveSettings } from '../../../js/pages/dashboard/tile-settings.js';
import controlChartWidget from '../../../js/widgets/control-chart/schema.js';
import { withStoredWorksheetReader } from '../../helpers/worksheet-reader.js';
import { DURCHMESSER, LAENGE, RIESIG } from './analyze.test.js';
import { LEGACY, LEGACY_XBAR } from './migrations.test.js';

const ALL_RULES = [1, 2, 3, 4, 5, 6, 7, 8];
const UI = {};

/** Texte des Moduls je Sprache (einmal geladen). */
async function prepare() {
  for (const lang of ['de', 'en']) {
    if (UI[lang]) continue;
    const res = await fetch(new URL(`../../../js/modules/control-chart/resources/i18n/ui.${lang}.json`, import.meta.url), { cache: 'no-cache' });
    UI[lang] = await res.json();
  }
}

/** Text unter `key` mit `{name}` gefüllt; sonst der Schlüssel. @param {object} ui @param {string} key @param {object} [p] */
function lookup(ui, key, p) {
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), ui);
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (p && k in p ? String(p[k]) : `{${k}}`));
}

/** i18n wie im Dashboard: `modules.control-chart.*` aus `ui.<lang>.json`, alles andere als Schlüssel. */
function i18nOf(lang) {
  const prefix = 'modules.control-chart.';
  return {
    language: lang,
    getLanguage: () => lang,
    t: (k, p) => (k.startsWith(prefix) ? lookup(UI[lang], k.slice(prefix.length), p) : k),
    tf: () => (k, p) => lookup(UI[lang], k, p),
  };
}

/** stateManager mit Arbeitsblättern Instanz-Id → gespeicherter Stand (gelesen wie `readSync`). */
function stateManagerOf(sheets) {
  return withStoredWorksheetReader({
    get: (p) => (p === 'phases' ? { control: Object.keys(sheets).map((instanceId) => ({ instanceId, moduleId: 'worksheet' })) } : null),
    getModuleState: (id) => sheets[id] ?? null,
  });
}

/** Ein Blatt mit einer Spalte als gespeicherter Stand. */
const oneSheet = (sheetId, columns) => ({
  sheets: [{ id: sheetId, name: 'S', state: { rowCount: Math.max(...columns.map((c) => c.values.length)), columns } }],
});

const WS = LEGACY.columnRef.instanceId;
/** Arbeitsblatt beider Altprojekte (Spalten wie in den Fixtures). */
const LEGACY_SHEETS = {
  [WS]: oneSheet(LEGACY.columnRef.sheetId, [
    { id: LEGACY.columnRef.columnId, name: 'Durchmesser', type: 'numeric', values: DURCHMESSER },
    { id: LEGACY_XBAR.columnRef.columnId, name: 'Laenge', type: 'numeric', values: LAENGE },
  ]),
};

/**
 * Die drei Beispiele mit Kachel-Literalen: Arbeitsblatt (`shared/…` unter
 * `examples/`, sonst in der Modulablage), Blatt, Spalte, Stand.
 */
const EXAMPLES = [
  ['control-chart-capability', 'worksheets/spc-subgroups-stable.json', 'sheet-xbar-r', 'c-diameter',
    { chartTypeId: 'xbar-r', subgroupSize: 5, usl: 10.25, lsl: 9.75, enabledRules: ALL_RULES }],
  ['control-chart-imr-annotated-frozen', 'shared/worksheets/spc-imr-shift.json', 'sheet-imr-shift', 'c-value', {
    baselineCount: 29, enabledRules: [1],
    annotations: { 13: { comment: 'Werkzeugwechsel / tool change', excluded: true } },
    frozenLimits: {
      chartTypeId: 'i-mr', subgroupSize: 1, columnRef: { instanceId: 'ws-ex', sheetId: 'sheet-imr-shift', columnId: 'c-value' }, baselineEnd: 29,
      primary: { cl: 9.974160714285713, ucl: 10.181934855038577, lcl: 9.766386573532849, sigma: 0.0692580469176214 },
      secondary: { cl: 0.07812307692307693, ucl: 0.25522809230769233, lcl: 0, sigma: 0.059035005128205136 },
      excludedIndices: [13],
    },
  }],
  ['control-chart-imr-shift', 'shared/worksheets/spc-imr-shift.json', 'sheet-imr-shift', 'c-value', { enabledRules: ALL_RULES }],
];

/** Stand und stateManager eines Beispiels. */
async function exampleCase([, file, sheetId, columnId, over]) {
  const url = file.startsWith('shared/') ? `../../../examples/${file}` : `../../../js/modules/control-chart/resources/examples/${file}`;
  const res = await fetch(new URL(url, import.meta.url), { cache: 'no-cache' });
  const ws = await res.json();
  const state = {
    chartTypeId: 'i-mr', subgroupSize: 1, baselineCount: null, stagesText: '', usl: null, lsl: null,
    enabledRules: [1], annotations: {}, frozenLimits: null, exampleWorksheetId: null,
    columnRef: { instanceId: 'ws-ex', sheetId, columnId }, ...over,
  };
  return { state, sm: stateManagerOf({ 'ws-ex': ws }) };
}

/**
 * Was die Kachel zeigt, in der Form der Altkachel: Kopf, Kennwerte, Kennzahlen, Diagramm.
 * @param {any} vm
 */
function shown(vm) {
  return {
    empty: vm.empty, typeLabel: vm.typeLabel, colName: vm.colName,
    stats: vm.stats.map((s) => [s.label, s.value]),
    metrics: [vm.violations, vm.outOfSpec, vm.cpk].filter(Boolean).map((m) => [m.modifier, m.value, m.label, m.sub]),
  };
}

const settingsOf = (t, over = {}) => resolveSettings(validateSchema(t.settings), over);
const args = (t, state, sm, lang = 'en', over = {}) => ({
  tileId: 'spc:i', instanceId: 'i', state, settings: settingsOf(t, over), i18n: i18nOf(lang),
  theme: 'light', chartManager: null, stateManager: sm,
});
const vmOf = (state, sm, lang, over) => tile.viewModel(args(tile, state, sm, lang, over));

/** Die KPI-Leiste des Moduls zum selben Stand. */
function moduleKpi(state, sm, lang = 'en') {
  const m = State.fromJSON(state, { repair: true });
  const a = analyze(inputsOf(m, sourceColumns(createSource(sm))));
  return { a, kpi: kpiOf(a, (k, p) => lookup(UI[lang], k, p), lang) };
}

/** Kachel und Modul zeigen dieselben Zahlen. */
function assertSameAsModule(state, sm, id) {
  const vm = vmOf(state, sm);
  const { a, kpi } = moduleKpi(state, sm);
  const p = Object.values(resultOf(a).subcharts)[0];
  assertEqual(vm.empty, null, id);
  assertDeepEqual(vm.stats.map((s) => s.value), [p.cl, p.ucl, p.lcl, p.sigma].map((v) => v.toFixed(4)), id);
  assertEqual(vm.stats[0].value, kpi.cl, id);
  assertEqual(vm.violations.value, String(kpi.violations), id);
  assertEqual(vm.cpk?.value ?? '', kpi.cpk, id);
  assertEqual(vm.cpk?.sub ?? '', kpi.cpText, id);
  return vm;
}

suite('control-chart Kachel: dieselben Zahlen wie das Modul', () => {
  test('Altprojekt I-MR: eingefrorene Grenzen und Ausschluss', async () => {
    await prepare();
    const vm = assertSameAsModule(LEGACY, stateManagerOf(LEGACY_SHEETS), 'legacy-project');
    assertDeepEqual(shown(vm), {
      empty: null, typeLabel: 'I-MR', colName: 'Durchmesser',
      stats: [['CL', '10.0000'], ['UCL', '10.3000'], ['LCL', '9.7000'], ['σ̂', '0.1000']],
      metrics: [
        ['dashboard-spc__metric--bad', '3', 'dashboard.spcViolations', 'dashboard.spcOf'],
        ['dashboard-spc__metric--warn', '1', 'dashboard.spcOutOfSpec', 'dashboard.spcOf'],
        ['dashboard-spc__metric--ok', '1.667', 'Cpk', 'Cp = 1.833'],
      ],
    });
    assertEqual(vm.stageNote, '');
    assertEqual(vm.chart.baselineEnd, 20);
    assertDeepEqual(vm.chart.cl, [10]);
    assertDeepEqual(vm.chart.violationIndices, [20, 28]);
    assertDeepEqual(vm.chart.excludedIndices, [20]);
    assertDeepEqual([vm.chart.usl, vm.chart.lsl], [10.5, 9.4]);
  });

  test('ohne Phase II: der Ausschluss wirkt in der Kachel', async () => {
    await prepare();
    const sm = stateManagerOf(LEGACY_SHEETS);
    const live = { ...LEGACY, baselineCount: null, frozenLimits: null };
    const vm = assertSameAsModule(live, sm, 'mit Ausschluss');
    assertTrue(vm.statCL.value !== vmOf({ ...live, annotations: {} }, sm).statCL.value, 'Ausschluss ohne Wirkung');
  });

  test('Altprojekt X̄-R mit Stufen: Zahlen der letzten Stufe, mit Hinweis; Diagramm mit Stufen', async () => {
    await prepare();
    const sm = stateManagerOf(LEGACY_SHEETS);
    const vm = assertSameAsModule(LEGACY_XBAR, sm, 'legacy-project-xbar');
    assertDeepEqual(shown(vm).stats, [['CL', '10.4987'], ['UCL', '10.5833'], ['LCL', '10.4140'], ['σ̂', '0.0282']]);
    assertEqual(vm.stageNote, lookup(UI.en, 'tile.stageNote', { n: 2 }));
    assertEqual(vm.cpk.value, '3.708');
    assertDeepEqual(vm.specCheck, { outOfSpec: 0, total: 3 });
    assertEqual(vm.chart.values.length, 8);
    assertEqual(vm.chart.cl.length, 8);
    assertDeepEqual(vm.chart.stageBoundaries, [5]);
    assertEqual(vm.chart.baselineEnd, null);
  });

  test('Diagrammausschnitt: Stufengrenzen und Ausschlüsse wandern mit', async () => {
    await prepare();
    const sm = stateManagerOf(LEGACY_SHEETS);
    const cut = vmOf(LEGACY_XBAR, sm, 'en', { lastN: 4 });
    assertDeepEqual([cut.chart.cl.length, cut.chart.stageBoundaries], [4, [1]]);
    checkValue(controlChartWidget.props.config, 'chart', cut.chart);
    assertDeepEqual(vmOf(LEGACY_XBAR, sm, 'en', { lastN: 2 }).chart.stageBoundaries, [], 'Grenze vor dem Ausschnitt');
    assertDeepEqual(vmOf(LEGACY, sm, 'en', { lastN: 12 }).chart.excludedIndices, [2]);
    assertDeepEqual(vmOf(LEGACY, sm, 'en', { lastN: 5 }).chart.excludedIndices, []);
  });

  test('stage and label column: names and labels move with the window, the note names the stage', async () => {
    await prepare();
    const col = (id, type, values) => ({ id, name: id, type, values });
    const three = LAENGE.map((_, i) => (i < 10 ? 'A' : i < 30 ? 'B' : 'C'));
    const sm = stateManagerOf({ [WS]: oneSheet(LEGACY.columnRef.sheetId, [
      col(LEGACY_XBAR.columnRef.columnId, 'numeric', LAENGE), col('s', 'text', three), col('l', 'text', LAENGE.map((_, i) => `d${i}`)),
    ]) });
    const at = (columnId) => ({ ...LEGACY_XBAR.columnRef, columnId });
    const state = { ...LEGACY_XBAR, _schema: { name: 'control-chart', version: '1.6' }, stagesText: '', stageRef: at('s'), labelRef: at('l') };
    const all = vmOf(state, sm);
    assertDeepEqual([all.chart.stageBoundaries, all.chart.stageNames], [[2, 6], ['A', 'B', 'C']]);
    assertEqual(all.stageNote, 'Limits and Cpk: C');
    const cut = vmOf(state, sm, 'en', { lastN: 4 }).chart;
    assertDeepEqual([cut.stageBoundaries, cut.stageNames, cut.labels], [[2], ['B', 'C'], ['d20', 'd25', 'd30', 'd35']]);
    checkValue(controlChartWidget.props.config, 'chart', cut);
  });

  test('Beispiele capability, imr-annotated-frozen, imr-shift', async () => {
    await prepare();
    for (const ex of EXAMPLES) {
      const { state, sm } = await exampleCase(ex);
      assertSameAsModule(state, sm, ex[0]);
    }
  });

  test('de: Dezimalkomma in Kennwerten, Cpk und „Cp = …“', async () => {
    await prepare();
    const vm = vmOf(LEGACY, stateManagerOf(LEGACY_SHEETS), 'de');
    assertDeepEqual(shown(vm).stats, [['CL', '10,0000'], ['UCL', '10,3000'], ['LCL', '9,7000'], ['σ̂', '0,1000']]);
    assertDeepEqual([vm.cpk.value, vm.cpk.label, vm.cpk.sub], ['1,667', 'Cpk', 'Cp = 1,833']);
  });

  test('Kachel und Modul teilen eine Rechnung', async () => {
    await prepare();
    const sm = stateManagerOf(LEGACY_SHEETS);
    moduleKpi(LEGACY, sm);
    const n = engineRuns();
    shown(vmOf(LEGACY, sm));
    assertEqual(engineRuns(), n);
  });
});

suite('control-chart tile: figures are the derived result', () => {
  test('chart type, limits and violations equal evaluateDerived(...).result', async () => {
    await prepare();
    const sm = stateManagerOf(LEGACY_SHEETS);
    for (const state of [LEGACY, LEGACY_XBAR]) {
      const { result } = evaluateDerived(State.fromJSON(state, { repair: true }), createSource(sm), ['result']);
      const vm = vmOf(state, sm);
      const p = Object.values(result.subcharts)[0];
      assertEqual(vm.typeLabel, lookup(UI.en, `tile.typeLabel_${result.chartType}`));
      assertDeepEqual(vm.stats.map((s) => s.value), [p.cl, p.ucl, p.lcl, p.sigma].map((v) => v.toFixed(4)));
      assertEqual(vm.violations.value, String(result.signals.length));
      assertEqual(vm.violations.sub, 'dashboard.spcOf');
      assertEqual(vm.violations.note, state === LEGACY ? 'MR chart: 2' : '', 'signals of the second subchart are named');
    }
  });
});

suite('control-chart Kachel: Leer- und Fehlerfälle', () => {
  const COL = { instanceId: 'w', sheetId: 's', columnId: 'v' };
  const STATE = { chartTypeId: 'i-mr', subgroupSize: 1, columnRef: COL };
  const sm = (values, name = 'Messwert') => stateManagerOf({ w: oneSheet('s', [{ id: 'v', name, type: 'numeric', values }]) });

  test('ohne Spalte spcEmpty, ohne Stand ebenso; unter zwei Werten spcNoData', async () => {
    await prepare();
    assertEqual(vmOf({ ...STATE, columnRef: null }, sm([1, 2])).empty, 'dashboard.spcEmpty');
    assertEqual(vmOf(undefined, sm([1, 2])).empty, 'dashboard.spcEmpty');
    const one = vmOf(STATE, sm([10]));
    assertEqual(one.empty, 'dashboard.spcNoData');
    assertEqual(one.chart, null);
    assertEqual(one.typeLabel, '');
    assertDeepEqual(one.stats.map((s) => s.value), ['—', '—', '—', '—']);
  });

  test('Werte um 1,7·10³⁰⁸: keine Daten statt NaN, kein Wurf, eine Warnung', async () => {
    await prepare();
    const warn = console.warn;
    let warned = 0;
    console.warn = () => { warned++; };
    try {
      const vm = vmOf(STATE, sm(RIESIG));
      assertDeepEqual(vm.analysis, { status: 'error', reason: 'errCompute' });
      assertEqual(vm.empty, 'dashboard.spcNoData');
      assertEqual(vm.chart, null);
      assertEqual(vm.cpk, null);
      assertEqual(vm.outOfSpec, null);
      assertEqual(vm.violations.value, '0');
      assertTrue(vm.stats.every((s) => s.value === '—'));
    } finally {
      console.warn = warn;
    }
    assertEqual(warned, 1, 'eine Rechnung je Rendern');
  });

  test('gelöschte Spalte oder unbekanntes Arbeitsblatt: keine Daten, Spaltenname „?“', async () => {
    await prepare();
    const gone = vmOf({ ...STATE, columnRef: { ...COL, columnId: 'weg' } }, sm([1, 2, 3]));
    assertEqual(gone.empty, 'dashboard.spcNoData');
    assertEqual(gone.colName, '?');
    assertEqual(vmOf({ ...STATE, columnRef: { ...COL, instanceId: 'fremd' } }, sm([1, 2, 3])).empty, 'dashboard.spcNoData');
  });

  test('Text und Leerzellen fallen heraus wie in der Altkachel', async () => {
    await prepare();
    const values = [10, '2,5', null, 10.2, 9.8, '', 10.1];
    const vm = vmOf(STATE, sm(values));
    assertEqual(vm.chart.values.length, 4);
    assertDeepEqual(shown(vm), {
      empty: null, typeLabel: 'I-MR', colName: 'Messwert',
      stats: [['CL', '10.0250'], ['UCL', '10.8229'], ['LCL', '9.2271'], ['σ̂', '0.2660']],
      metrics: [['dashboard-spc__metric--ok', '0', 'dashboard.spcViolations', 'dashboard.spcOf']],
    });
  });

  test('Diagrammkonfiguration erfüllt das Schema des Widgets', async () => {
    await prepare();
    const vm = vmOf(LEGACY, stateManagerOf(LEGACY_SHEETS), 'en', { lastN: 5 });
    checkValue(controlChartWidget.props.config, 'chart', vm.chart);
    assertEqual(vm.chart.values.length, 5);
    assertEqual(vm.chart.xOffset, 25);
    for (const k of ['showTitle', 'showXLabel', 'showYLabel', 'showXTicks', 'showYTicks', 'showLegend']) assertEqual(vm.chart[k], false, k);
    assertEqual(vm.chart.showZones, true);
    assertEqual(vm.chart.xLabel, UI.en.xLabelSample);
    assertEqual(vmOf(LEGACY, stateManagerOf(LEGACY_SHEETS), 'en', { showChart: false }).chart, null);
  });
});

suite('control-chart Kachel: Vertrag und Einstellungen', () => {
  test('enumerate: eine Kachel je Instanz mit tileId spc:<id> und Titel „SPC — …“', async () => {
    await prepare();
    const ctx = { i18n: i18nOf('de'), findInstances: (id) => (id === 'control-chart' ? [{ instanceId: 'a', customName: 'Linie 2' }, { instanceId: 'b' }] : []) };
    assertDeepEqual(tile.enumerate(ctx), [
      { tileId: 'spc:a', instanceId: 'a', title: 'SPC — Linie 2' },
      { tileId: 'spc:b', instanceId: 'b', title: `SPC — ${UI.de.name}` },
    ]);
  });

  test('Größe, Präfix und refreshOn (mit Arbeitsblattänderung)', () => {
    assertDeepEqual(tile.size, { defaultW: 3, defaultH: 10, minW: 2, minH: 6 });
    assertEqual(tile.titlePrefix, 'SPC');
    assertDeepEqual(tile.refreshOn, ['state:saved', 'resize', 'worksheet:dataChanged']);
    assertEqual(tile.template, 'js/modules/control-chart/resources/tile.html');
  });

  test('Einstellungen wie die Altkachel: lastN 0–500 ganzzahlig, showChart; Labels fallen auf dashboard.tileSettings zurück', () => {
    const s = tile.settings;
    assertDeepEqual(Object.keys(s), ['lastN', 'showChart']);
    assertDeepEqual([s.lastN.type, s.lastN.min, s.lastN.max, s.lastN.step, s.lastN.default], ['number', 0, 500, 1, 0]);
    assertDeepEqual([s.showChart.type, s.showChart.default], ['boolean', true]);
    assertDeepEqual(s.lastN.label, ['modules.control-chart.tile.settings.lastN.label', 'dashboard.tileSettings.lastN']);
    assertEqual(s.showChart.helpKey, 'modules.control-chart.tile.settings.showChart.help');
    const warnings = [];
    validateSchema(s, (m) => warnings.push(m));
    assertDeepEqual(warnings, []);
  });

  test('gespeicherte Einstellungen der Altkachel gelten unverändert, Ungültiges fällt auf die Vorgabe', () => {
    assertDeepEqual(readSettings(Settings, { lastN: 30, showChart: false }), { lastN: 30, showChart: false });
    assertDeepEqual(readSettings(Settings, { lastN: 12, showChart: true }), { lastN: 12, showChart: true });
    assertDeepEqual(readSettings(Settings, { lastN: 900, showChart: 'ja' }), { lastN: 0, showChart: true });
    assertDeepEqual(readSettings(Settings, undefined), { lastN: 0, showChart: true });
  });
});
