/**
 * MSA Typ 2: Viewmodel-Bausteine (viewmodel/present.js) ohne DOM.
 *
 * Die Ableitung `analysis` läuft hier über den echten Kern (`computed.js`)
 * mit der Reaktivität aus `@vue/reactivity`; das Arbeitsblatt ist eine
 * reaktive Attrappe für `ctx.data`. Geprüft werden die Ableitung, der
 * Meldungstext, Typ 3 und die Aufteilung in Streifen.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { reactive, effect, stop } from '@vue/reactivity';
import { defineComputedSlots, bindComputed } from '../../../js/core/computed.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { applyEdits, diffEdits, pickShown } from '../../../js/core/chart-edits.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';
import { State } from '../../../js/modules/msa-typ2/domain/model.js';
import {
  readAnalysis, analysisMessage, resultOf, byOperatorChart, interactionChart, runStrips,
  componentsChart, byPartChart, xbarChart, rChart, varCompRows, anovaRows,
  anovaTableDescriptor, varCompTableDescriptor,
} from '../../../js/modules/msa-typ2/viewmodel/present.js';

const ref = (col) => ({ instanceId: 'ws1', sheetId: 's1', columnId: col });

/** Übersetzer, der Schlüssel und Parameter sichtbar zurückgibt. */
const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);

/**
 * Gekreuzte Studie: `parts` Teile × 2 Prüfer × 2 Wiederholungen.
 * @param {number} parts
 */
function study(parts) {
  const p = [], o = [], m = [];
  for (let i = 0; i < parts; i++) {
    for (const [oi, op] of ['A', 'B'].entries()) {
      for (let r = 0; r < 2; r++) {
        p.push(`T${i + 1}`);
        o.push(op);
        m.push(10 + i * 0.5 + oi * 0.03 + (r ? 0.02 : -0.01) + ((i * 7 + r * 3 + oi) % 5) * 0.004);
      }
    }
  }
  return { part: p, op: o, meas: m };
}

/**
 * Viewmodel-Attrappe: reaktives Model und Arbeitsblatt, `analysis` als
 * computed über `readAnalysis` wie im view-Block.
 * @param {{ parts?: number, engine?: object }} [opts]
 */
function host({ parts = 4, engine } = {}) {
  const sheet = reactive(study(parts));
  const data = sheetSource(sheet);
  const comp = { model: new State() };
  defineComputedSlots(comp, ['analysis']);
  const vm = reactive(comp);
  vm.model.part = ref('part');
  vm.model.operator = ref('op');
  vm.model.measurement = ref('meas');
  // Ein schlichter Läufer ohne Alpines Effect-Optionen: der Kern rechnet dann
  // bei jeder Änderung sofort neu, statt beim nächsten Lesen.
  const shim = {
    effect: (fn) => { const runner = effect(fn); return Object.assign(() => runner(), { runner }); },
    release: (h) => stop(h.runner),
  };
  const release = bindComputed(shim, vm, {
    analysis() { return readAnalysis(this.model, data, engine); },
  });
  return { vm, sheet, release };
}

suite('MSA Typ 2 Viewmodel — analysis', () => {
  test('ohne Messwertspalte: analysis null, keine Meldung', () => {
    const h = host();
    h.vm.model.measurement = null;
    assertEqual(h.vm.analysis, null);
    assertEqual(analysisMessage(h.vm.analysis, t), '');
    assertEqual(resultOf(h.vm.analysis), null);
    h.release();
  });

  test('mit Prüferspalte: Typ 2, by-operator und Wechselwirkung gesetzt', () => {
    const h = host();
    const r = resultOf(h.vm.analysis);
    assertEqual(r.mode, 'typ2');
    assertTrue(byOperatorChart(r, t) !== null);
    assertTrue(interactionChart(r, t) !== null);
    assertEqual(analysisMessage(h.vm.analysis, t), '');
    h.release();
  });

  test('Prüferspalte leeren: Typ 3 ohne by-operator, Wechselwirkung und Legende', () => {
    const h = host();
    h.vm.model.operator = null;
    const r = resultOf(h.vm.analysis);
    assertEqual(r.mode, 'typ3');
    assertEqual(byOperatorChart(r, t), null);
    assertEqual(interactionChart(r, t), null);
    // Typ 3 hat keine Prüferserien: wie die Altform kein Streifen, also auch keine Legende.
    assertEqual(runStrips(r, t).length, 0);
    h.release();
  });

  test('Änderung im Arbeitsblatt rechnet neu', () => {
    const h = host();
    const before = resultOf(h.vm.analysis);
    assertEqual(before.p, 4);
    const next = study(5);
    h.sheet.part = next.part;
    h.sheet.op = next.op;
    h.sheet.meas = next.meas;
    const after = resultOf(h.vm.analysis);
    assertTrue(after !== before);
    assertEqual(after.p, 5);
    h.release();
  });

  test('ungültige Daten: Meldung aus dem Schlüssel der Prüfung', () => {
    const h = host();
    h.sheet.op = h.sheet.op.map(() => 'A');
    assertDeepEqual(Object.keys(h.vm.analysis), ['invalid']);
    assertEqual(resultOf(h.vm.analysis), null);
    assertEqual(analysisMessage(h.vm.analysis, t), 'modules.msa-typ2.errTooFewOperators{"n":1}');
    h.release();
  });

  test('analyze wirft: errCompute ohne den Text der Engine', () => {
    const engine = { validate: () => ({ valid: true }), analyze: () => { throw new Error('kaputt'); } };
    const h = host({ engine });
    assertEqual(resultOf(h.vm.analysis), null);
    assertEqual(analysisMessage(h.vm.analysis, t), t('errCompute'));
    h.release();
  });
});

suite('MSA Typ 2 Viewmodel — Streifen', () => {
  test('12 Teile: zwei Streifen, alte Editor-Schlüssel, X-Beschriftung nur am letzten', () => {
    const h = host({ parts: 12 });
    const strips = runStrips(resultOf(h.vm.analysis), t);
    assertEqual(strips.length, 2);
    assertDeepEqual(strips.map((s) => s.legacyEditKey), ['gage-run-chart', 'gage-run-chart#2']);
    assertDeepEqual(strips.map((s) => s.config.xLabel), ['', 'parts']);
    assertDeepEqual(strips.map((s) => s.config.showXLabel), [false, true]);
    assertDeepEqual(strips.map((s) => s.config.panels.length), [10, 2]);
    assertDeepEqual(strips.map((s) => s.config.showLegend), [true, true]);
    assertEqual(strips[0].config.sharedYMin, strips[1].config.sharedYMin);
    assertEqual(strips[0].config.sharedYMax, strips[1].config.sharedYMax);
    assertDeepEqual(strips[0].config.operators, ['A', 'B']);
    assertEqual(new Set(strips.map((s) => s.key)).size, 2);
    h.release();
  });

  test('auf 8 Teile gekürzt: ein Streifen mit dem ersten Schlüssel', () => {
    const h = host({ parts: 12 });
    const next = study(8);
    h.sheet.part = next.part;
    h.sheet.op = next.op;
    h.sheet.meas = next.meas;
    const strips = runStrips(resultOf(h.vm.analysis), t);
    assertEqual(strips.length, 1);
    assertEqual(strips[0].legacyEditKey, 'gage-run-chart');
    assertEqual(strips[0].config.xLabel, 'parts');
    h.release();
  });

  test('Mittelwerte und Referenzwert aus den Zellen; ohne Ergebnis keine Streifen', () => {
    const r = {
      partLabels: ['T1'], operatorLabels: ['A', 'B'],
      cellData: { T1: { A: [1, 2], B: [3, 4] } },
    };
    const [s] = runStrips(r, t);
    assertDeepEqual(s.config.panels[0].series.map((x) => x.mean), [1.5, 3.5]);
    assertEqual(s.config.refValue, 2.5);
    assertDeepEqual(runStrips(null, t), []);
  });

  test('NaN in Diagrammwerten wird null bzw. 0 (Widget-Eingaben kennen kein NaN)', () => {
    const entry = { variance: 0, sigma: 0, studyVar: 0, pctContribution: NaN, pctStudyVar: NaN, pctTolerance: null, pctProcess: null };
    const r = {
      mode: 'typ2', o: 2, partLabels: ['T1'], operatorLabels: ['A', 'B'], grandMean: 1,
      cellData: { T1: { A: [1, 1], B: [1, 1] } }, cellMeans: { T1: { A: NaN, B: 1 } },
      cellRanges: { T1: { A: NaN, B: 0 } }, partMeans: { T1: NaN },
      varComp: { grr: entry, repeatability: entry, reproducibility: entry, part: entry },
      controlChart: { xbarUCL: 1, xbarCL: 1, xbarLCL: 1, rUCL: 0, rCL: 0, rLCL: 0 },
    };
    assertDeepEqual(componentsChart(r, t).groups[0].values, [0, 0, 0, 0]);
    assertDeepEqual(interactionChart(r, t).series[0].y, [null]);
    assertEqual(byPartChart(r, t).series.at(-1).y[0], null);
    assertDeepEqual(xbarChart(r).series[0].y, [null, 1]);
    assertDeepEqual(rChart(r).series[0].y, [null, 0]);
  });

  test('Varianztabelle: Unterzeilen mit geschützten Leerzeichen eingerückt (normale fielen im HTML weg)', () => {
    const h = host();
    const rows = varCompRows(resultOf(h.vm.analysis), t);
    const label = (key) => rows.find((r) => r.key === key).label;
    assertEqual(label('grr'), 'gageRR');
    assertEqual(label('repeatability'), '\u00a0\u00a0repeatability');
    assertEqual(label('reproducibility'), '\u00a0\u00a0reproducibility');
    assertEqual(label('operator'), '\u00a0\u00a0\u00a0\u00a0sourceOperator');
    assertEqual(label('interact'), '\u00a0\u00a0\u00a0\u00a0sourceInteract');
    assertEqual(label('part'), 'partToPartVar');
    h.release();
  });

  test('Varianztabelle und ANOVA: Zahlen nach Sprache', () => {
    const h = host();
    const r = resultOf(h.vm.analysis);
    const grrEn = varCompRows(r, t, 'en').find((x) => x.key === 'grr');
    const grrDe = varCompRows(r, t, 'de').find((x) => x.key === 'grr');
    assertTrue(/^\d+\.\d{4}$/.test(grrEn.pctStudyVar), grrEn.pctStudyVar);
    assertTrue(/^\d+,\d{4}$/.test(grrDe.pctStudyVar), grrDe.pctStudyVar);
    const anDe = anovaRows(r, t, 'de')[0];
    assertTrue(anDe.ms.includes(',') && !anDe.ms.includes('.'), anDe.ms);
    h.release();
  });
});

suite('MSA Typ 2 Viewmodel — Tabellenexport', () => {
  test('ANOVA: Rohwerte, null wo die Tabelle einen Strich zeigt', () => {
    const h = host();
    const r = resultOf(h.vm.analysis);
    const d = anovaTableDescriptor(r, t);
    assertEqual(d.title, 'anovaTitle');
    assertDeepEqual(d.columns.map((c) => c.label), ['anovaSource', 'SS', 'df', 'MS', 'F', 'p']);
    assertDeepEqual(d.rows.map((row) => row[0]), anovaRows(r, t, 'de').map((row) => row.label));
    assertDeepEqual(d.rows[0], ['sourcePart', r.anova.part.ss, r.anova.part.df, r.anova.part.ms, r.anova.part.f, r.anova.part.pValue]);
    const equip = d.rows.at(-2);
    assertEqual(equip[3], r.anova.equip.ms);
    assertDeepEqual(equip.slice(4), [null, null]);
    assertDeepEqual(d.rows.at(-1), ['sourceTotal', r.anova.total.ss, r.anova.total.df, null, null, null]);
    assertEqual(anovaTableDescriptor(null, t), null);
    h.release();
  });

  test('Varianzkomponenten: Rohwerte in Prozent wie die Tabelle, Quellen ohne Einrückung', () => {
    const h = host();
    const r = resultOf(h.vm.analysis);
    const d = varCompTableDescriptor(r, t);
    assertEqual(d.title, 'varCompTitle');
    const hasTol = r.varComp.grr.pctTolerance != null;
    const hasProcess = r.varComp.grr.pctProcess != null;
    assertEqual(d.columns.length, 6 + (hasTol ? 1 : 0) + (hasProcess ? 1 : 0));
    assertDeepEqual(d.columns.slice(0, 6).map((c) => c.label), ['anovaSource', 'σ²', 'σ', 'studyVarK', '%contribution', '%studyVar']);
    assertDeepEqual(d.rows.map((row) => row[0]), ['gageRR', 'repeatability', 'reproducibility', 'sourceOperator', 'sourceInteract', 'partToPartVar', 'sourceTotal']);
    const grr = r.varComp.grr;
    assertDeepEqual(d.rows[0].slice(1, 6), [grr.variance, grr.sigma, grr.studyVar, grr.pctContribution, grr.pctStudyVar]);
    assertEqual(varCompTableDescriptor(null, t), null);
    h.release();
  });

  test('Varianzkomponenten: %Toleranz und %Prozess nur, wenn es sie gibt; nicht endliche Werte als null', () => {
    const vc = (extra = {}) => ({ variance: 1, sigma: 1, studyVar: 6, pctContribution: NaN, pctStudyVar: 50, ...extra });
    const keys = ['grr', 'repeatability', 'reproducibility', 'operator', 'interact', 'part', 'total'];
    const r = { mode: 'typ2', varComp: Object.fromEntries(keys.map((k) => [k, vc({ pctTolerance: 12.5, pctProcess: 8 })])) };
    const d = varCompTableDescriptor(r, t);
    assertDeepEqual(d.columns.slice(6).map((c) => c.label), ['%tolerance', '%process']);
    assertDeepEqual(d.rows[0].slice(1), [1, 1, 6, null, 50, 12.5, 8]);
  });
});

suite('MSA Typ 2 Viewmodel — role keys', () => {
  test('per-operator series and groups are keyed by the operator level, computed ones by role', () => {
    const h = host();
    const r = resultOf(h.vm.analysis);
    const bp = byPartChart(r, t);
    assertDeepEqual(bp.series.map((s) => s.key), ['level:A', 'level:B', 'part-mean']);
    // v2.9.0 keyed the operator series by the bare level: that key stays readable.
    assertDeepEqual(bp.series.map((s) => s.legacyKeys), [['A'], ['B'], undefined]);
    assertDeepEqual(bp.moduleRefLines.map((l) => l.key), ['l:mean']);
    const bo = byOperatorChart(r, t);
    assertDeepEqual(bo.groups.map((g) => g.key), ['A', 'B']);
    assertDeepEqual(bo.moduleRefLines.map((l) => l.key), ['l:mean']);
    assertDeepEqual(interactionChart(r, t).series.map((s) => s.key), ['A', 'B']);
    for (const c of [xbarChart(r), rChart(r)]) {
      assertDeepEqual(c.series.map((s) => s.key), ['values']);
      assertDeepEqual(c.moduleRefLines.map((l) => l.key), ['l:ucl', 'l:cl', 'l:lcl']);
    }
    h.release();
  });

  test('an operator named part-mean does not share its key with the part-mean role series', () => {
    const h = host();
    h.sheet.op = h.sheet.op.map((o) => (o === 'B' ? 'part-mean' : o));
    const cfg = byPartChart(resultOf(h.vm.analysis), t);
    h.release();
    const keys = cfg.series.map((s) => s.key);
    assertDeepEqual(keys, ['level:A', 'level:part-mean', 'part-mean']);
    assertEqual(new Set(keys).size, keys.length);
    // A colour set on the operator in the editor stays with the operator.
    const ed = scatterChart.editable;
    const shown = pickShown(applyEdits(cfg, {}, ed, new Set()), ed, cfg);
    const after = { series: shown.series.map((s, i) => (i === 1 ? { ...s, color: '#12ab34' } : s)) };
    const { next } = diffEdits({}, shown, after, ed, new Set(), cfg);
    assertDeepEqual(applyEdits(cfg, next, ed, new Set()).series.map((s) => s.color),
      [cfg.series[0].color, '#12ab34', cfg.series[2].color]);
  });

  test('editor rows stored under the v2.9.0 operator keys still match, each exactly once', () => {
    const h = host();
    h.sheet.op = h.sheet.op.map((o) => (o === 'B' ? 'part-mean' : o));
    const cfg = byPartChart(resultOf(h.vm.analysis), t);
    h.release();
    const ed = scatterChart.editable;
    // v2.9.0: operator A under its bare level; 'part-mean' was read by the operator and the role alike.
    const stored = { series: [{ key: 'A', name: 'A', color: 'red' }, { key: 'part-mean', name: 'x̄ Part', color: 'blue' }] };
    assertDeepEqual(applyEdits(cfg, stored, ed, new Set()).series.map((s) => s.color),
      ['red', cfg.series[1].color, 'blue']);
    // The next edit of operator A moves its old row to the new key.
    const shown = pickShown(applyEdits(cfg, stored, ed, new Set()), ed, cfg);
    const after = { series: shown.series.map((s, i) => (i === 0 ? { ...s, symbol: 'square' } : s)) };
    const { next } = diffEdits(stored, shown, after, ed, new Set(), cfg);
    assertDeepEqual(next.series, [
      { key: 'level:A', name: 'A', color: 'red', symbol: 'square' },
      { key: 'part-mean', name: 'x̄ Part', color: 'blue' },
    ]);
  });

  test('type 3: one value series; component groups by role', () => {
    const h = host();
    h.vm.model.operator = null;
    const r = resultOf(h.vm.analysis);
    assertDeepEqual(byPartChart(r, t).series.map((s) => s.key), ['values', 'part-mean']);
    h.vm.model.lsl = 9;
    h.vm.model.usl = 13;
    const groups = componentsChart(resultOf(h.vm.analysis), t).groups;
    assertDeepEqual(groups.map((g) => g.key), ['contribution', 'study-var', 'tolerance']);
    h.release();
  });
});
