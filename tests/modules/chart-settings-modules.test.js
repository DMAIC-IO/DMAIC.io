/**
 * Chart settings (`<Widget>.edits()`) of every module are content fields: read and
 * written through the api, part of `hasContent()`, and stored states keep them.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual, assertThrows } from '../test-utils.js';
import { schemaOf, setFields } from '../../js/core/model.js';
import { schemaApiEntry } from '../../js/core/api/api-schema.js';

/** Module → settings field → a valid key for a map of settings, `null` for a single chart. */
const FIELDS = {
  'attribute-capability': { controlChart: null, cumulativeChart: null, sizeChart: null, histogramChart: null, bayesChart: null },
  'attribute-control-chart': { controlChartEdits: null },
  'attribute-test': { bayesChart: null },
  'bar': { chart: null },
  'boxplot': { chart: null },
  'ce-matrix': { paretoEdits: null },
  'contour-plot': { chartEdits: null },
  'control-chart': { charts: 'xbar' },
  'correlation': { ccfEdits: null, pairEdits: null, matrixEdits: '0-1' },
  'data-transformation': { histOrigEdits: null, histTransEdits: null, ppOrigEdits: null, ppTransEdits: null },
  'distribution-fit': { chart: null },
  'fmea': { burndownEdits: null },
  'gage-run-chart': { runStripEdits: '0' },
  'glm-regression': { residualsEdits: null, qqEdits: null, cooksEdits: null, rocEdits: null, probabilityEdits: 'ws|s1|c1' },
  'heatmap': { chart: null },
  'histogram': { histogramChart: null },
  'hypothesis-test': { residFittedChart: null, residProbChart: null, residHistChart: null, residOrderChart: null, equivChart: null, spreadChart: null, bayesChart: null },
  'individual-value-plot': { chart: null },
  'ishikawa': { paretoEdits: null },
  'kano': { scatterEdits: null },
  'mosaic': { chart: null },
  'msa-typ1': { runChartEdits: null, histogramChart: null },
  'msa-typ2': { componentsEdits: null, byPartEdits: null, byOperatorEdits: null, interactionEdits: null, xbarEdits: null, rEdits: null, runStripEdits: '0' },
  'msa-typ4': { linearityChart: null, pctBiasChart: null, perRefChart: null, residualChart: null },
  'msa-typ5': { kappaEdits: null, effectivenessEdits: null, sdtEdits: null, runStripEdits: '0', heatmapEdits: '0' },
  'msa-typ6': { primaryChart: null, secondaryChart: null, driftChart: null },
  'multi-vari': { stripEdits: '0' },
  'multivariate-control-chart': { chart: null },
  'outlier-test': { chart: null },
  'pareto': { chart: null },
  'pie-chart': { chart: null },
  'probability-plot': { chart: null },
  'process-capability': { histogramChart: null, probabilityPlot: null, locationChart: null, dispersionChart: null },
  'random-generator': { histogramEdits: null, paretoEdits: null },
  'rare-event-chart': { chart: null },
  'regression': { scatterEdits: null, residualsEdits: null, orderEdits: null, qqEdits: null, histogramEdits: null, pieEdits: null, barEdits: null, effectsParetoEdits: '0', effectsNormalEdits: '0', mainEffectsEdits: '0', interactionEdits: '0' },
  'resampling': { bootChartEdits: null, permChartEdits: null },
  'response-optimization': { contourEdits: null },
  'run-chart': { chart: null },
  'sample-size': { powerCurveEdits: null },
  'short-run-chart': { charts: 'mr' },
  'time-weighted-chart': { charts: 'ewma' },
  'transformed-imr-chart': { chart: null, mrChart: null },
  'xy-plot': { chart: null },
};

const VALID = {
  title: 'Über die API',
  plotFill: { mode: 'solid', color: '#eef' },
  refLines: [{ dir: 'h', value: 1, label: 'Ziel', color: '#123456' }],
};
const plain = (v) => JSON.parse(JSON.stringify(v));
const isSettings = (s) => s?.chartSettings === true || s?.value?.chartSettings === true;

for (const [id, table] of Object.entries(FIELDS)) {
  const { State } = await import(`../../js/modules/${id}/domain/model.js`);
  // Charts without axes (pie) have no reference lines.
  const allowed = (field) => { const s = State.schema.fields[field]; return (s.kind === 'map' ? s.value : s).shape; };
  const wrap = (key, value) => (key === null ? value : { [key]: value });

  suite(`${id} — chart settings as content`, () => {
    test('all settings fields are content, none is a view field', () => {
      const s = schemaOf(State);
      assertDeepEqual(Object.keys(s.fields).filter((k) => isSettings(s.fields[k])).sort(), Object.keys(table).sort());
      assertDeepEqual(Object.keys(s.view).filter((k) => isSettings(s.view[k])), []);
    });

    for (const [field, key] of Object.entries(table)) {
      const valid = Object.fromEntries(Object.entries(VALID).filter(([k]) => Object.hasOwn(allowed(field), k)));
      const stored = (settings) => ({ ...new State().toJSON(), [field]: wrap(key, settings) });

      test(`${field}: settable and read`, () => {
        const entry = schemaApiEntry(State);
        assertTrue(entry.settable.includes(field));
        assertTrue(!entry.viewFields.includes(field));
      });

      test(`${field}: a stored state loads unchanged`, () => {
        assertDeepEqual(plain(State.fromJSON(stored(valid))[field]), wrap(key, valid));
      });

      test(`${field}: an unreadable colour goes alone, the other settings stay`, () => {
        const m = State.fromJSON(stored({ ...valid, titleColor: 'blau' }), { repair: true });
        assertDeepEqual(plain(m[field]), wrap(key, valid));
      });

      test(`${field}: a title alone makes the instance content`, () => {
        const m = new State();
        setFields(m, { [field]: wrap(key, { title: 'Nur ein Titel' }) });
        assertEqual(m.hasContent(), true);
      });

      test(`${field}: an invalid colour is rejected`, () => {
        assertThrows(() => setFields(new State(), { [field]: wrap(key, { titleColor: 'blau' }) }), /titleColor/);
      });
    }
  });
}

for (const id of ['control-chart', 'short-run-chart', 'time-weighted-chart']) {
  suite(`${id} — unknown sub-chart keys`, () => {
    const key = FIELDS[id].charts;
    test('an old state keeps the known sub-charts', async () => {
      const { State } = await import(`../../js/modules/${id}/domain/model.js`);
      const m = State.fromJSON({ ...new State().toJSON(), charts: { [key]: VALID, gone: VALID } }, { repair: true });
      assertDeepEqual(plain(m.charts), { [key]: VALID });
    });
    test('the api rejects an unknown sub-chart', async () => {
      const { State } = await import(`../../js/modules/${id}/domain/model.js`);
      assertThrows(() => setFields(new State(), { charts: { gone: VALID } }), /chartKeys/);
    });
  });
}
