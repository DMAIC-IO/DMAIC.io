/**
 * Prozessfähigkeit: das Viewmodel im Browser (viewmodel/viewmodel.js) mit dem
 * echten Modul und der echten Vorlage, einem Fake-stateManager mit
 * Arbeitsblatt und einem Fake-chartManager. Prüft Kennzahlen und
 * Diagrammkonfiguration, den übersetzten Schätzerhinweis, die Leerzustände,
 * den Fall „referenzierte Spalte gelöscht“, das Leeren der ID-Spalte samt
 * Rückgängig und die Übernahme alter chartEdits beim Einhängen.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import mod from '../../js/modules/process-capability/viewmodel/viewmodel.js';
import { State } from '../../js/modules/process-capability/domain/model.js';
import { installWorksheetRevisions } from '../../js/core/worksheet-data.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { WIDGET_I18N } from '../widget-i18n.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';

const ID = 'process-capability';
const INST = 'pc-1';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
const mounted = [];
let prepared = false;
let UI = null;

/** Text des Moduls mit `{name}` gefüllt; sonst der Schlüssel. */
function tr(key, params) {
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), UI);
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (params && k in params ? String(params[k]) : `{${k}}`));
}

async function prepare() {
  if (!prepared) {
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    if (!Alpine.version) Alpine.start();
    UI = await (await fetch(new URL(`../../js/modules/${ID}/resources/i18n/ui.de.json`, import.meta.url), { cache: 'no-cache' })).json();
    prepared = true;
  }
  // Andere Tests legen unter demselben Schlüssel womöglich ein schlankes Gerüst ab: hier immer die echte Vorlage.
  const html = await (await fetch(new URL(`../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
  let tpl = document.querySelector(`template[data-tpl="${TPL_KEY}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', TPL_KEY);
    document.body.append(tpl);
  }
  tpl.innerHTML = html;
}

/** 30 Messwerte um 50 (Cpk am Altmodul: 0.7269). */
const VALUES = Array.from({ length: 30 }, (_, i) => 50 + ((i * 7) % 11 - 5) / 50);
/** Untergruppen-IDs zu VALUES, je fünf Werte eine Gruppe. */
const IDS = VALUES.map((_, i) => `G${Math.floor(i / 5) + 1}`);

/**
 * Arbeitsblatt mit zwei Blättern: s1 mit Messwerten (c0) und IDs (c1), s2 mit
 * Messwerten (c0).
 */
const SHEET = () => ({
  sheets: [
    {
      id: 's1',
      state: {
        rowCount: VALUES.length,
        columns: [
          { id: 'c0', name: 'Durchmesser', type: 'numeric', values: [...VALUES] },
          { id: 'c1', name: 'Charge', type: 'text', values: [...IDS] },
        ],
      },
    },
    {
      id: 's2',
      state: {
        rowCount: VALUES.length,
        columns: [{ id: 'c0', name: 'Länge', type: 'numeric', values: [...VALUES] }],
      },
    },
  ],
});
/** Nur eine Textspalte. */
const TEXT_SHEET = () => ({
  sheets: [{ id: 's1', state: { rowCount: 2, columns: [{ id: 'c0', name: 'Name', type: 'text', values: ['a', 'b'] }] } }],
});
const A1 = { instanceId: 'ws1', sheetId: 's1', columnId: 'c0' };
const A2 = { instanceId: 'ws1', sheetId: 's1', columnId: 'c1' };
const B1 = { instanceId: 'ws1', sheetId: 's2', columnId: 'c0' };

/** Gespeicherter Stand der neuen Form. */
const stored = (over = {}, params = {}) => {
  const base = new State().toJSON();
  return { ...base, columnRef: A1, ...over, params: { ...base.params, lsl: 49.8, usl: 50.2, target: 50, ...params } };
};

/** Ein Wert aus dem Model als einfaches Objekt. */
const plain = (v) => JSON.parse(JSON.stringify(v));

/**
 * Modul mit Fake-Diensten einhängen; das Arbeitsblatt liegt unter `ws1`.
 * @param {object|null} model gespeicherter Zustand der Instanz
 * @param {{ sheet?: any, worksheet?: boolean, chartEdits?: Record<string, any> }} [opts]
 */
async function mount(model, { sheet = SHEET(), worksheet = true, chartEdits = {} } = {}) {
  await prepare();
  while (mounted.length) {
    const old = mounted.pop();
    Alpine.destroyTree(old);
    old.remove();
  }
  const states = { [INST]: model, ws1: sheet };
  const handlers = [];
  const bus = {
    on: (n, fn) => handlers.push([n, fn]),
    off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
  };
  installWorksheetRevisions(bus);
  /** @type {any[]} */
  const charts = [];
  const chartManager = {
    create: async (el, type, config) => { const c = { el, type, config: { ...config } }; charts.push(c); return c; },
    update: (chart, config) => { Object.assign(chart.config, config); chart.updates = (chart.updates ?? 0) + 1; },
    destroy: () => {},
  };
  const phases = worksheet ? { measure: [{ instanceId: 'ws1', moduleId: 'worksheet' }] } : { measure: [] };
  const context = {
    instanceId: INST,
    instances: { list: () => [], read: async () => ({}), interact: async () => ({ ok: false, results: [] }) },
    stateManager: withStoredWorksheetReader({
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      getProjectCycle: () => 'dmaic',
      get: (path) => (path === 'phases' ? phases : undefined),
      getChartEdits: (inst, key) => chartEdits[inst]?.[key] ?? null,
      setChartEdit: (inst, key, k, v) => {
        const e = chartEdits[inst]?.[key];
        if (!e) return;
        if (v === null) delete e[k]; else e[k] = v;
      },
    }),
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
    eventBus: bus,
    chartManager,
    notify: () => {},
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  await mod.init(container, context);
  await settle();
  return {
    states, charts, container, chartEdits,
    vm: () => Alpine.$data(container.querySelector('[x-data]')),
  };
}

suite('process-capability: Viewmodel im Browser', () => {
  test('Messspalte mit 30 Werten und Grenzen: Cpk wie im Altmodul, Histogramm mit den Werten', async () => {
    const h = await mount(stored());
    const vm = h.vm();
    const cpk = vm.mainKpis.find((k) => k.key === 'cpk');
    assertEqual(cpk.value, '0,7269');
    assertEqual(cpk.label, 'Cpk (Tatsächlich)');
    assertEqual(cpk.sub, 'Grenzwert: ≥ 1,33 · Nicht fähig · KI 95%: [0,5051; 0,9488]');
    const sigmaRow = vm.statCols.find((c) => c.help.endsWith('Result.sigmaWithin'));
    assertTrue(/^\d+,\d{4} mm$/.test(sigmaRow.value), `σ innerhalb: ${sigmaRow.value}`);
    assertTrue(!/\d\.\d/.test(vm.zBenchLine), `Z.bench-Zeile ohne Dezimalpunkt: ${vm.zBenchLine}`);
    assertTrue(!/\d\.\d/.test(vm.withinLabel), `Beschriftung ohne Dezimalpunkt: ${vm.withinLabel}`);
    assertEqual(vm.chart.data.length, 30);
    assertEqual(vm.chart.normalCurveColor, 'var(--color-info)');
    assertEqual(vm.chart.barColor, 'var(--color-accent)');
    assertEqual(vm.chart.showNormalCurve, true);
    // Always present: the chart merges updates, a missing key would keep the last curve.
    assertDeepEqual(vm.chart.densityCurves, []);
    assertEqual(vm.chart.showLegend, true);
    assertEqual(vm.chart.moduleRefLines.length, 3);
    assertEqual(vm.chart.refLines, undefined, "Spezifikationsgrenzen sind Modul-Linien, keine Editor-Linien");
    assertEqual(vm.legacyEditKey, 'histogram');
    assertDeepEqual(h.charts.map((c) => c.type), ['control-chart', 'control-chart', 'histogram', 'probability-plot']);
    assertTrue(!!h.container.querySelector('[data-ref="kpi-main"] [data-kpi="cpk"]'), 'Cpk-Kachel fehlt');
  });

  test('KPI sub lines: the confidence interval anchors its own sentence, other sub lines carry none', async () => {
    const h = await mount(stored());
    const vm = h.vm();
    const subHelp = Object.fromEntries([...vm.mainKpis, ...vm.perfKpis].map((k) => [k.key, k.subHelp]));
    assertEqual(subHelp.cp, 'modules.process-capability.types.Result.CpCI');
    assertEqual(subHelp.cpk, 'modules.process-capability.types.Result.CpkCI');
    assertEqual(subHelp.pp, 'modules.process-capability.types.Result.PpCI');
    assertEqual(subHelp.ppk, 'modules.process-capability.types.Result.PpkCI');
    assertEqual(subHelp.cpl, '');
    assertEqual(subHelp.ppm, '');
    assertEqual(subHelp.sigma, '');
    const sub = h.container.querySelector('[data-kpi="cpk"] .dmike-kpi-sub');
    assertEqual(sub?.getAttribute('data-help-key'), 'modules.process-capability.types.Result.CpkCI');
  });

  test('Weibull: Kennzahlen aus den Quantilen, keine Spalte und Zeile für σ innerhalb, eigene Dichte', async () => {
    const h = await mount(stored({}, { evaluation: 'weibull' }));
    const vm = h.vm();
    assertDeepEqual(vm.mainKpis.map((k) => k.key), ['pp', 'ppk', 'ppl', 'ppu']);
    assertDeepEqual(vm.perfKpis.map((k) => k.key), ['ppm', 'zbench']);
    assertTrue([...vm.mainKpis, ...vm.perfKpis].every((k) => !/NaN|undefined|–$/.test(`${k.value}${k.sub}`)), 'Wert fehlt');
    assertDeepEqual(plain(vm.statsTableExport()).columns.map((c) => c.label), [...vm.statCols, ...vm.evaluationCols].map((c) => c.label));
    assertDeepEqual(vm.evaluationCols.map((c) => c.label), [tr('statQuantileLow'), tr('statQuantileMedian'), tr('statQuantileHigh'), 'k', 'λ']);
    assertEqual(h.container.querySelectorAll('[data-ref="evaluation-table"] td').length, 5);
    assertTrue([...vm.statCols, ...vm.evaluationCols].every((c) => c.help && !c.help.endsWith('sigmaWithin')), 'σ innerhalb oder Hilfe');
    assertDeepEqual(vm.ppmRows.map((r) => r.key), ['observed', 'overall']);
    assertEqual(vm.chart.showNormalCurve, false);
    assertEqual(vm.chart.densityCurves[0].label, 'Weibull-Verteilung');
    assertEqual(vm.formula, null);
    assertTrue(!/undefined|NaN/.test(h.container.textContent), 'Lücke in der Ansicht');
  });

  test('Wahrscheinlichkeitsnetz: neue Grenze zeichnet es nicht neu, neue Auswertung schon', async () => {
    const h = await mount(stored());
    const vm = h.vm();
    const [, , hist, prob] = h.charts;
    const before = { hist: hist.updates ?? 0, prob: prob.updates ?? 0 };
    vm.model.params.usl = 50.3;
    await settle();
    assertTrue((hist.updates ?? 0) > before.hist, 'Histogramm zeigt die neue Grenze nicht');
    assertEqual(prob.updates ?? 0, before.prob);
    const values = prob.config.series[0].values;
    vm.model.params.evaluation = 'weibull';
    await settle();
    assertTrue((prob.updates ?? 0) > before.prob, 'Netz zeigt die neue Auswertung nicht');
    assertTrue(prob.config.series[0].values[0] !== values[0], 'Netz zeigt noch die Rohwerte');
  });

  test('control charts: configs on the scale of the evaluation, a new limit does not redraw them', async () => {
    const h = await mount(stored());
    const vm = h.vm();
    const [location, dispersion] = h.charts;
    assertDeepEqual([...location.config.values], VALUES);
    assertEqual(dispersion.config.values[0], null);
    assertEqual(location.config.yLabel, 'Einzelwert');
    assertEqual(vm.stabilityText, tr('stabilityOk'));
    const before = location.updates ?? 0;
    vm.model.params.usl = 50.3;
    await settle();
    assertEqual(location.updates ?? 0, before);
    vm.model.params.evaluation = 'weibull';
    await settle();
    assertEqual(location.config.yLabel, 'z-Wert nach der Weibull-Verteilung');
    vm.model.params.evaluation = 'normal';
    vm.model.params.subgroupSize = 5;
    await settle();
    assertEqual(vm.controlCharts.location.title, 'X̄-Karte');
    assertEqual(vm.controlCharts.location.config.values.length, 6);
  });

  test('control charts: an outlier is named from 1, and the line warns; more than 25 values per subgroup give the reason', async () => {
    const sheet = SHEET();
    sheet.sheets[0].state.columns[0].values[11] = 52;
    const h = await mount(stored(), { sheet });
    const vm = h.vm();
    assertTrue(vm.stabilityText.includes('Einzelwerte 12; gleitende Spannweite 12, 13.'), vm.stabilityText);
    const line = h.container.querySelector('[data-ref="stability"]');
    assertTrue(line.classList.contains('field-hint--warn'), 'Hervorhebung fehlt');
    vm.model.params.subgroupSize = 26;
    await settle();
    assertEqual(vm.stabilityText, tr('stabilityTooLarge'));
    assertEqual(h.container.querySelectorAll('[data-ref="chart-location"]').length, 0);
    assertTrue(!!h.container.querySelector('[data-ref="no-control-charts"]'), 'Grund fehlt');
    assertTrue(vm.result !== null, 'Ergebnis fehlt');
  });

  test('Box-Cox: Formeln mit den transformierten Werten, gerundetes λ', async () => {
    const h = await mount(stored({}, { evaluation: 'boxcox', boxcoxLambda: 0 }));
    const vm = h.vm();
    assertEqual(vm.boxcoxLine, 'y = ln x (λ = 0)');
    assertEqual(vm.formula.sigmaWithin, vm.result.transformed.sigmaWithin);
    assertEqual(vm.formula.T, vm.result.transformed.usl - vm.result.transformed.lsl);
    assertTrue(!/undefined|NaN/.test(h.container.textContent), 'Lücke in der Ansicht');
  });

  test('die Achse des Histogramms heißt nach dem, was gezeichnet ist: Dichte', () => {
    assertEqual(tr('histogramYLabel'), 'Dichte');
  });

  test('λ steht ohne Rundung in Formel, Tabelle und Achse', async () => {
    const h = await mount(stored({}, { evaluation: 'boxcox', boxcoxLambda: 0.125 }));
    const vm = h.vm();
    const shown = () => [vm.boxcoxLine.split('λ = ')[1], vm.evaluationCols[0].value, vm.probabilityConfig().xLabel.match(/λ = ([^)]*)/)[1]];
    assertDeepEqual(shown(), ['0,125', '0,125', '0,125']);
    vm.model.params.boxcoxLambda = 0.001;
    await settle();
    assertDeepEqual(shown(), ['0,001', '0,001', '0,001']);
  });

  test('Z.bench: Wert auch ohne darstellbaren Ausschuss, ∞ erst jenseits des Zahlenbereichs', async () => {
    const h = await mount(stored({}, { evaluation: 'weibull', lsl: null, target: null, usl: 60 }));
    const vm = h.vm();
    const zbench = () => vm.perfKpis.find((k) => k.key === 'zbench');
    assertEqual(vm.result.ppmTotal, 0);
    assertTrue(vm.result.zBenchOverall > 37, String(vm.result.zBenchOverall));
    assertTrue(!/–|∞|NaN/.test(zbench().value + zbench().sub), zbench().value + zbench().sub);
    vm.model.params.usl = 1e300;
    await settle();
    assertEqual(vm.result.zBenchOverall, null);
    assertEqual(zbench().value, '∞');
    assertTrue(zbench().sub.endsWith('∞') && vm.zBenchLine.endsWith('∞'), `${zbench().sub} ${vm.zBenchLine}`);
  });

  test('Konfidenzniveau steht ungerundet an den Intervallen', async () => {
    const h = await mount(stored());
    h.vm().model.params.confidence = 99.9;
    await settle();
    assertTrue(h.vm().mainKpis.find((k) => k.key === 'cpk').sub.includes('KI 99,9%:'));
  });

  test('Tabellenexport: Kenngrößen und PPM mit Rohwerten, ohne Ergebnis null', async () => {
    const h = await mount(stored());
    const vm = h.vm();
    const r = vm.result;
    const stats = plain(vm.statsTableExport());
    assertEqual(stats.title, tr('statsTitle'));
    assertDeepEqual(stats.columns.map((c) => c.label), vm.statCols.map((c) => c.label));
    assertTrue(stats.columns.every((c) => c.type === 'numeric'), 'Kenngrößen nicht numerisch');
    assertEqual(stats.rows.length, 1);
    assertDeepEqual(stats.rows[0], [r.n, r.xbar, r.sigmaWithin, r.s, r.xmin, r.xmax, r.lsl, r.usl, r.T, r.targetVal]);
    assertEqual(typeof stats.rows[0][1], 'number');
    const ppm = plain(vm.ppmTableExport());
    assertEqual(ppm.title, tr('ppmTitle'));
    assertDeepEqual(ppm.columns, [
      { key: 'kind', label: tr('ppmColKind'), type: 'text' },
      { key: 'below', label: '< LSL', type: 'numeric' },
      { key: 'above', label: '> USL', type: 'numeric' },
      { key: 'total', label: tr('ppmColTotal'), type: 'numeric' },
    ]);
    assertDeepEqual(ppm.rows, [
      [tr('ppmRowObserved'), r.ppmObservedBelowLsl, r.ppmObservedAboveUsl, r.ppmObservedTotal],
      [tr('ppmRowWithin'), r.ppmWithinBelowLsl, r.ppmWithinAboveUsl, r.ppmWithinTotal],
      [tr('ppmRowOverall'), r.ppmBelowLsl, r.ppmAboveUsl, r.ppmTotal],
    ]);
    assertDeepEqual([stats.link, ppm.link], [{ table: 'stats', params: {} }, { table: 'ppm', params: {} }]);
    assertTrue(h.container.querySelector('[x-table-export="statsTableExport"] table.pc__stats-table') !== null, 'Kenngrößen ohne x-table-export');
    assertTrue(h.container.querySelector('[x-table-export="ppmTableExport"] table.pc__ppm-table') !== null, 'PPM ohne x-table-export');
    const indices = plain(vm.indicesTableExport());
    assertEqual(indices.link.table, 'indices');
    assertDeepEqual(indices.rows.map((r) => r[1]), ['Cp', 'Cpk', 'Pp', 'Ppk'].map((k) => vm.result[k]));
    assertTrue(h.container.querySelector('[x-table-export="indicesTableExport"] [data-ref="kpi-main"]') !== null, 'index cards without a table menu');

    const h2 = await mount(stored({}, { usl: null }));
    const ppm2 = plain(h2.vm().ppmTableExport());
    assertEqual(ppm2.rows[0][2], null, 'fehlende Grenze nicht null');

    const sheet = SHEET();
    sheet.sheets[0].state.columns.splice(0, 1);
    const h3 = await mount(stored(), { sheet });
    assertEqual(h3.vm().statsTableExport(), null);
    assertEqual(h3.vm().ppmTableExport(), null);
  });

  test('Schätzer sbar bei Größe 1: übersetzter Hinweis', async () => {
    const h = await mount(stored({}, { withinMethod: 'sbar' }));
    const vm = h.vm();
    const expected = tr('methodFallbackHint', {
      method: tr('withinMethodNames.sbar'),
      kind: tr('kindSubgroups'),
      fallback: tr('withinMethodNames.averageMR'),
    });
    assertTrue(!expected.includes('{'), 'Text nicht gefüllt');
    assertEqual(vm.withinHint, expected);
    assertEqual(h.container.querySelector('[data-ref="within-hint"]').textContent, expected);
  });

  test('Leerzustände: ohne Arbeitsblatt, nur Textspalten', async () => {
    let h = await mount(stored({ columnRef: null }), { worksheet: false });
    assertEqual(h.vm().hasWorksheet, false);
    assertEqual(h.vm().hasNumericColumns, false);
    h = await mount(stored({ columnRef: null }), { sheet: TEXT_SHEET() });
    assertEqual(h.vm().hasWorksheet, true);
    assertEqual(h.vm().hasNumericColumns, false);
    h = await mount(stored());
    assertEqual(h.vm().hasWorksheet, true);
    assertEqual(h.vm().hasNumericColumns, true);
  });

  test('referenzierte Messspalte gelöscht: Bezug bleibt im Model, kein Ergebnis, kein Wurf', async () => {
    const sheet = SHEET();
    sheet.sheets[0].state.columns.splice(0, 1);
    const h = await mount(stored(), { sheet });
    const vm = h.vm();
    assertDeepEqual(plain(vm.model.columnRef), A1);
    assertEqual(vm.analysis.result, null);
    assertDeepEqual(vm.mainKpis, []);
    assertEqual(vm.chart, null);
  });

  test('Modus Spalte: Messspalte wechselt aufs andere Blatt, ID-Spalte leert sich; ein Rückgängig holt beides', async () => {
    const h = await mount(stored({ subgroupColumnRef: A2 }, { subgroupMode: 'column' }));
    const vm = h.vm();
    assertTrue(!!vm.analysis.result, 'kein Ergebnis im Modus Spalte');
    vm.model.columnRef = B1;
    await settle();
    assertEqual(vm.model.subgroupColumnRef, null);
    assertTrue(mod.historyCan('undo'), 'kein Schritt zum Zurücknehmen');
    assertTrue(mod.historyStep('undo'), 'Rückgängig fehlgeschlagen');
    await settle();
    assertDeepEqual(plain(vm.model.columnRef), A1);
    assertDeepEqual(plain(vm.model.subgroupColumnRef), A2);
    await vm.$nextTick();
    await settle();
    assertDeepEqual(plain(vm.model.subgroupColumnRef), A2, 'Picker überschreibt die wiederhergestellte ID-Spalte');
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(mod.historyCan('redo'), true);
  });

  test('Modus Spalte mit einer Verteilung: der ID-Spalten-Wähler ist weg und kommt mit „normal“ zurück', async () => {
    const h = await mount(stored({ subgroupColumnRef: A2 }, { subgroupMode: 'column' }));
    const vm = h.vm();
    const picker = () => h.container.querySelector('[data-ref="subgroup-picker-wrap"]');
    assertTrue(!!picker(), 'Wähler fehlt im Modus Spalte');
    vm.model.params.evaluation = 'weibull';
    await settle();
    assertEqual(picker(), null);
    vm.model.params.evaluation = 'normal';
    await settle();
    assertTrue(!!picker(), 'Wähler kommt nicht zurück');
    assertDeepEqual(plain(vm.model.subgroupColumnRef), A2);
  });

  test('Modus Größe: Messspalte wechselt aufs andere Blatt, ID-Spalte bleibt', async () => {
    const h = await mount(stored({ subgroupColumnRef: A2 }));
    const vm = h.vm();
    vm.model.columnRef = B1;
    await settle();
    assertDeepEqual(plain(vm.model.subgroupColumnRef), A2);
  });

  test('Modus Größe → Messspalte wechselt aufs andere Blatt → zurück auf Spalte: veraltete ID-Spalte leert sich im selben Schritt', async () => {
    const h = await mount(stored({ subgroupColumnRef: A2 }));
    const vm = h.vm();
    vm.model.columnRef = B1;
    await settle();
    assertDeepEqual(plain(vm.model.subgroupColumnRef), A2);
    vm.model.params.subgroupMode = 'column';
    await settle();
    assertEqual(vm.model.subgroupColumnRef, null);
    assertTrue(mod.historyStep('undo'), 'Rückgängig fehlgeschlagen');
    await settle();
    await vm.$nextTick();
    await settle();
    assertEqual(vm.model.params.subgroupMode, 'size');
    assertDeepEqual(plain(vm.model.subgroupColumnRef), A2);
    assertTrue(mod.historyStep('undo'), 'zweites Rückgängig fehlgeschlagen');
    await settle();
    assertDeepEqual(plain(vm.model.columnRef), A1);
    assertEqual(mod.historyCan('undo'), false, 'zusätzlicher Schritt für das Leeren');
  });

  test('ID-Spalte ausschließen: excludeForSubgroup nennt die Messspalte', async () => {
    let h = await mount(stored());
    assertDeepEqual(plain(h.vm().excludeForSubgroup), [A1]);
    h = await mount(stored({ columnRef: null }));
    assertDeepEqual(plain(h.vm().excludeForSubgroup), []);
  });

  test('Altprojekt mit chartEdits.histogram: Titel im Feld, kein Verlaufsschritt', async () => {
    const legacy = {
      params: { name: '', lsl: '49,8', usl: '50.2', target: '', unit: 'mm', confidence: '95' },
      columnRef: A1,
    };
    const h = await mount(legacy, { chartEdits: { [INST]: { histogram: { title: 'T' } } } });
    const vm = h.vm();
    assertEqual(vm.model.histogramChart.title, 'T');
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(vm.mainKpis.find((k) => k.key === 'cpk').value, '0,7269');
  });
});
