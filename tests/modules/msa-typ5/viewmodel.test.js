/**
 * MSA Typ 5: Viewmodel-Bausteine (viewmodel/present.js) ohne DOM.
 *
 * `levels` und `analysis` laufen über den echten Kern (`computed.js`) mit der
 * Reaktivität aus `@vue/reactivity`; das Arbeitsblatt ist eine reaktive
 * Attrappe für `ctx.source`, gefüllt aus den Beispielblättern.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { reactive, effect, stop } from '@vue/reactivity';
import { defineComputedSlots, bindComputed } from '../../../js/core/computed.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { State } from '../../../js/modules/msa-typ5/domain/model.js';
import { fromExample } from '../../../js/modules/msa-typ5/io/example.js';
import {
  readLevels, readAnalysis, ratingRowsOf, resultOf, analysisMessage,
  kappaChart, effectivenessChart, sdtChart, runStrips, heatmaps, swapPositive,
  criteriaTableDescriptor, perAppraiserTableDescriptor, pairTableDescriptor, vsRefTableDescriptor,
  perPartTableDescriptor, disagreementTableDescriptor, perPartRows, disagreementRows,
} from '../../../js/modules/msa-typ5/viewmodel/present.js';

/** Übersetzer, der Schlüssel und Parameter sichtbar zurückgibt. */
const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);

/** @param {string} path relativ zu resources/examples des Moduls @returns {Promise<any>} */
async function json(path) {
  const res = await fetch(new URL(`../../../js/modules/msa-typ5/resources/examples/${path}`, import.meta.url));
  assertTrue(res.ok, path);
  return res.json();
}

/**
 * Viewmodel-Attrappe aus einem Beispiel: reaktives Model und Arbeitsblatt,
 * `levels` und `analysis` als computed wie im view-Block.
 * @param {string} name Beispiel-Id
 * @param {{ engine?: object, model?: object }} [opts]
 */
async function host(name, { engine, model } = {}) {
  const project = await json(`projects/${name}.json`);
  const sheetFile = await json(`worksheets/${name}.json`);
  const ws = sheetFile.sheets[0];
  const sheet = reactive(Object.fromEntries(ws.state.columns.map((c) => [c.id, c.values])));
  const names = Object.fromEntries(ws.state.columns.map((c) => [c.id, c.name]));
  const data = sheetSource(sheet, { instanceId: '__source__', sheetId: ws.id, names });
  const comp = { model: model ?? State.fromJSON(fromExample(project)) };
  defineComputedSlots(comp, ['levels', 'analysis']);
  const vm = reactive(comp);
  const shim = {
    effect: (fn) => { const runner = effect(fn); return Object.assign(() => runner(), { runner }); },
    release: (h) => stop(h.runner),
  };
  const release = bindComputed(shim, vm, {
    levels() { return readLevels(this.model, data); },
    analysis() { return readAnalysis(this.model, data, engine); },
  });
  const ref = (col) => ({ instanceId: '__source__', sheetId: ws.id, columnId: col });
  return { vm, sheet, data, release, ref };
}

suite('MSA Typ 5 Viewmodel — levels und analysis', () => {
  test('ohne Bewertungsspalte: keine Stufen, keine Analyse', async () => {
    const h = await host('msa-typ5-binary-good');
    h.vm.model.rating = null;
    assertDeepEqual(h.vm.levels.all, []);
    assertEqual(h.vm.analysis, null);
    h.release();
  });

  test('nur Bewertungsspalte: Stufen ja, Analyse nein', async () => {
    const h = await host('msa-typ5-binary-good', { model: new State() });
    h.vm.model.rating = h.ref('c-rating');
    assertDeepEqual(h.vm.levels.all, ['nok', 'ok']);
    assertEqual(h.vm.analysis, null);
    h.release();
  });

  test('binär gut: Fehlerbalken, Heatmaps mit alten Schlüsseln, Streifen', async () => {
    const h = await host('msa-typ5-binary-good');
    const r = resultOf(h.vm.analysis);
    assertTrue(r !== null && Boolean(r.verdict));
    const kc = kappaChart(r, t, 'de');
    assertEqual(kc.series[0].errorBars.yMode, 'relative');
    assertEqual(kc.xTickLabels.length, kc.series[0].x.length);
    const refCount = Object.values(r.perAppraiser).filter((v) => v.confusionMatrix).length;
    const pairCount = Object.keys(r.betweenAppraisers.pairwiseCohenKappa).length;
    const hm = heatmaps(r, t);
    assertEqual(hm.length, refCount + pairCount);
    assertEqual(hm[0].legacyEditKey, 'heatmap');
    assertEqual(hm[1].legacyEditKey, 'heatmap#2');
    assertTrue(effectivenessChart(r, t) !== null);
    assertEqual(sdtChart(r, t).xLabel, 'charts.sdtCriterion');
    const strips = runStrips(r, ratingRowsOf(h.vm.model, h.data), h.vm.model.type, h.vm.levels, t);
    assertDeepEqual(strips.map((s) => s.legacyEditKey), ['gage-run-chart', 'gage-run-chart#2', 'gage-run-chart#3']);
    h.release();
  });

  test('breit: trials passt nicht → Meldung, kein Diagramm; passend → Ergebnis', async () => {
    const h = await host('msa-typ5-binary-wide');
    assertTrue(resultOf(h.vm.analysis) !== null);
    h.vm.model.trials = 2;
    assertDeepEqual(h.vm.analysis, { invalid: { key: 'errWideColumnsNotDivisible', vars: { columns: 9, trials: 2 } } });
    assertEqual(analysisMessage(h.vm.analysis, h.vm.model, t), t('errWideColumnsNotDivisible', { columns: 9, trials: 2 }));
    assertEqual(kappaChart(resultOf(h.vm.analysis), t, 'de'), null);
    h.vm.model.trials = 3;
    const r = resultOf(h.vm.analysis);
    assertTrue(r !== null && Boolean(r.verdict));
    assertEqual(analysisMessage(h.vm.analysis, h.vm.model, t), '');
    h.release();
  });

  test('Bewertungsspalte im Blatt gelöscht: keine Analyse, keine Stufen, keine Ausnahme', async () => {
    const h = await host('msa-typ5-binary-good');
    assertTrue(resultOf(h.vm.analysis) !== null);
    delete h.sheet['c-rating'];
    assertEqual(h.vm.analysis, null);
    assertDeepEqual(h.vm.levels.all, []);
    h.release();
  });

  test('breit: eine von sechs Bewertungsspalten gelöscht → Meldung statt Ergebnis', async () => {
    const h = await host('msa-typ5-binary-wide');
    h.vm.model.ratings = ['c-a1', 'c-a2', 'c-b1', 'c-b2', 'c-c1', 'c-c2'].map(h.ref);
    h.vm.model.trials = 2;
    assertTrue(resultOf(h.vm.analysis) !== null);
    delete h.sheet['c-b2'];
    assertDeepEqual(h.vm.analysis, { invalid: { key: 'errWideColumnsNotDivisible', vars: { columns: 5, trials: 2 } } });
    assertEqual(h.vm.model.ratings.length, 6);
    assertDeepEqual(h.vm.levels.all, ['nok', 'ok']);
    h.release();
  });

  test('Referenzspalte im Blatt gelöscht: Referenz aus dem Konsens wie ohne Referenz', async () => {
    const h = await host('msa-typ5-binary-good');
    assertEqual(resultOf(h.vm.analysis).meta.referenceSource, 'given');
    delete h.sheet['c-ref'];
    const r = resultOf(h.vm.analysis);
    assertTrue(r !== null && Boolean(r.verdict));
    assertEqual(r.meta.referenceSource, 'consensus');
    h.release();
  });

  test('nur eine Stufe: kein Messverlauf, swapPositive abgelehnt', async () => {
    const h = await host('msa-typ5-binary-good');
    h.sheet['c-rating'] = h.sheet['c-rating'].map(() => 'ok');
    assertEqual(h.vm.levels.negative, null);
    const r = resultOf(h.vm.analysis);
    assertDeepEqual(runStrips(r, ratingRowsOf(h.vm.model, h.data), h.vm.model.type, h.vm.levels, t), []);
    let err = null;
    try { swapPositive(h.vm); } catch (e) { err = e; }
    assertTrue(err !== null);
    assertEqual(err.param, 'positiveLevel');
    assertEqual(h.vm.model.positiveLevel, 'ok');
    h.release();
  });

  test('swapPositive bei zwei Stufen: positive = vorherige negative', async () => {
    const h = await host('msa-typ5-binary-good');
    const before = h.vm.levels.negative;
    assertEqual(before, 'nok');
    swapPositive(h.vm);
    assertEqual(h.vm.model.positiveLevel, before);
    assertEqual(h.vm.levels.positive, 'nok');
    h.release();
  });

  test('analyze wirft: errCompute', async () => {
    const engine = { analyze: () => { throw new Error('kaputt'); } };
    const h = await host('msa-typ5-binary-good', { engine });
    assertEqual(resultOf(h.vm.analysis), null);
    assertEqual(analysisMessage(h.vm.analysis, h.vm.model, t), t('errCompute'));
    h.release();
  });

  test('nominal: keine Kodierung, kein Messverlauf', async () => {
    const h = await host('msa-typ5-nominal-3classes');
    const r = resultOf(h.vm.analysis);
    assertTrue(r !== null);
    assertDeepEqual(runStrips(r, ratingRowsOf(h.vm.model, h.data), h.vm.model.type, h.vm.levels, t), []);
    h.release();
  });
});

suite('MSA Typ 5 Viewmodel — Tabellenexport', () => {
  test('Kriterien: Wert und Grenzen roh, Richtung als eigene Spalte', async () => {
    const h = await host('msa-typ5-binary-good');
    const r = resultOf(h.vm.analysis);
    const d = criteriaTableDescriptor(r, t);
    assertEqual(d.title, 'criteria.title');
    assertDeepEqual(d.columns.map((c) => c.label), [
      'criteria.criterion', 'criteria.value', 'criteria.appraiser', 'criteria.direction',
      'criteria.limitGood', 'criteria.limitMarginal', 'criteria.status',
    ]);
    assertEqual(d.rows.length, r.verdict.criteria.length);
    r.verdict.criteria.forEach((c, i) => {
      const row = d.rows[i];
      assertEqual(row[1], Number.isFinite(c.value) ? c.value : null);
      assertEqual(row[2], c.appraiser ?? null);
      assertEqual(row[3], c.direction === 'max' ? '≤' : '≥');
      assertEqual(row[4], c.limits.good);
      assertEqual(row[5], c.limits.marginal);
    });
    h.release();
  });

  test('Prüfer: Raten als Anteil 0…1, κ und p roh', async () => {
    const h = await host('msa-typ5-binary-good');
    const r = resultOf(h.vm.analysis);
    const d = perAppraiserTableDescriptor(r, t);
    assertEqual(d.title, 'table.appraiser');
    assertDeepEqual(d.columns.map((c) => c.label), [
      'table.appraiser', 'table.repeatability', 'table.effectiveness', 'table.missRate',
      'table.falseAlarmRate', 'table.biasRate', 'table.withinKappa', 'table.p',
    ]);
    const [id, v] = Object.entries(r.perAppraiser)[0];
    assertEqual(d.rows[0][0], id);
    assertEqual(d.rows[0][1], v.repeatability.rate);
    assertTrue(d.rows[0][1] >= 0 && d.rows[0][1] <= 1, 'Anteil');
    assertEqual(d.rows[0][2], v.vsReference.effectiveness.rate);
    assertEqual(d.rows[0][6], v.withinKappa.kappa);
    for (const row of d.rows) for (const cell of row) assertTrue(cell === null || typeof cell !== 'number' || Number.isFinite(cell), 'endlich');
    h.release();
  });

  test('Paare und gegen die Referenz: Intervall als zwei Spalten, Ampel als Text', async () => {
    const h = await host('msa-typ5-binary-good');
    const r = resultOf(h.vm.analysis);
    const pairs = pairTableDescriptor(r, t);
    assertEqual(pairs.title, 'table.pair — table.cohenKappa');
    assertDeepEqual(pairs.columns.map((c) => c.label), [
      'table.pair', 'table.cohenKappa', 'table.ci95Lower', 'table.ci95Upper', 'table.z', 'table.p', 'table.verdict',
    ]);
    const [pair, k] = Object.entries(r.betweenAppraisers.pairwiseCohenKappa)[0];
    assertDeepEqual(pairs.rows[0].slice(0, 4), [pair.replace('|', ' | '), k.kappa, k.ci95[0], k.ci95[1]]);
    assertTrue(/^verdict/.test(pairs.rows[0][6]), String(pairs.rows[0][6]));
    const vs = vsRefTableDescriptor(r, t);
    assertEqual(vs.title, 'table.vsReference');
    assertEqual(vs.columns[1].label, r.verdict.ruleSet === 'bosch' ? 'table.fleissKappa' : 'table.cohenKappa');
    assertEqual(vs.rows.length, Object.keys(r.perAppraiser).length);
    h.release();
  });

  test('Teile: Filter wie die Tabelle, je Prüfer eine Spalte; Verwechslungen mit Anzahl als Zahl', async () => {
    const h = await host('msa-typ5-binary-good');
    const r = resultOf(h.vm.analysis);
    const appraisers = Object.keys(r.perAppraiser);
    const all = perPartTableDescriptor(r, t, false);
    assertEqual(all.title, 'table.perPart');
    assertDeepEqual(all.columns.map((c) => c.label), ['table.part', 'table.reference', ...appraisers, 'table.vsRefErrors', 'table.mixedAppraisers']);
    assertEqual(all.rows.length, perPartRows(r, false).length);
    const disputed = perPartRows(r, true).length;
    const only = perPartTableDescriptor(r, t, true);
    assertEqual(only === null ? 0 : only.rows.length, disputed);
    const first = r.perPart[0];
    assertEqual(all.rows[0][appraisers.length + 3], first.mixedAppraisers);
    assertEqual(all.rows[0][2], (first.byAppraiser[appraisers[0]] || []).join(', ') || null);
    const dis = disagreementTableDescriptor(r, t);
    const rows = disagreementRows(r, t);
    if (rows.length) {
      assertEqual(dis.title, 'table.disagreement');
      assertEqual(dis.rows.length, rows.length);
      assertEqual(dis.rows[0][2], Number(rows[0].count));
    } else {
      assertEqual(dis, null);
    }
    h.release();
  });

  test('ohne Ergebnis: alle Exporte null', () => {
    for (const fn of [criteriaTableDescriptor, perAppraiserTableDescriptor, pairTableDescriptor, vsRefTableDescriptor, disagreementTableDescriptor]) {
      assertEqual(fn(null, t), null);
    }
    assertEqual(perPartTableDescriptor(null, t, false), null);
  });
});

suite('MSA Typ 5 Viewmodel — role keys', () => {
  test('kappa, effectiveness and signal detection key series and lines by role or appraiser', async () => {
    const h = await host('msa-typ5-binary-good');
    const r = resultOf(h.vm.analysis);
    const kc = kappaChart(r, t, 'de');
    assertDeepEqual(kc.series.map((s) => s.key), ['kappa']);
    assertDeepEqual(kc.moduleRefLines.map((l) => l.key), ['l:kappa-good', 'l:kappa-fair', 'l:fleiss-kappa']);
    const ec = effectivenessChart(r, t);
    assertDeepEqual(ec.series.map((s) => s.key), ['effectiveness']);
    assertDeepEqual(ec.moduleRefLines.map((l) => l.key), ['l:eff-90', 'l:eff-80']);
    const sc = sdtChart(r, t);
    assertDeepEqual(sc.series.map((s) => s.key), Object.keys(r.signalDetection.perAppraiser));
    assertDeepEqual(sc.moduleRefLines.map((l) => l.key), ['l:c-zero', 'l:dprime-zero']);
    h.release();
  });
});
