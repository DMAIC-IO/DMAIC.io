/**
 * D.Mike — Legend entries the chart type draws itself carry stable keys:
 * operator strips of the gage run chart by level (`s:level:<value>`), the
 * data-mode entries of the histogram by role (`s:histogram`, `s:normal`, …),
 * and a scatter series' `legacyKeys` reach its legend entry. Old label keys
 * still match exactly once; a keyed entry never takes over a stale key.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import GageRunChartType from '../../../js/core/chart/types/gage-run-chart.js';
import HistogramChart from '../../../js/core/chart/types/histogram.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';

/** @param {any} Type @param {object} cfg */
function mount(Type, cfg) {
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '360px';
  document.body.appendChild(host);
  const chart = new Type(host, { showLegend: true, ...cfg }, { language: 'de' });
  chart.render();
  return { host, chart };
}

/** @param {{ host: HTMLElement, chart: any }} m */
const done = (m) => { m.chart.destroy(); m.host.remove(); };

/** @param {{ host: HTMLElement }} m */
const legendTexts = (m) => [...m.host.querySelectorAll('[data-legend-item]')].map((el) => el.textContent);

/** Two parts × two appraisers × two repeats. */
function gageRun(extra = {}) {
  const series = (operator, values) => ({ operator, values, mean: (values[0] + values[1]) / 2 });
  return {
    panels: [
      { part: 'P1', series: [series('A', [10, 12]), series('B', [20, 22])] },
      { part: 'P2', series: [series('A', [11, 13]), series('B', [21, 23])] },
    ],
    operators: ['A', 'B'],
    refValue: 16,
    ...extra,
  };
}

suite('Gage run chart — operator strips keyed by level', () => {
  test('each operator gets s:level:<value>, its label key stays as legacy key', () => {
    const m = mount(GageRunChartType, gageRun());
    const entries = m.chart._legendEntries();
    assertDeepEqual(entries.map((e) => e.key), ['s:level:A', 's:level:B']);
    assertDeepEqual(entries.map((e) => e.legacyKeys), [['s:A'], ['s:B']]);
    done(m);
  });

  test('a renamed operator keeps its stored place and eye', () => {
    const m = mount(GageRunChartType, gageRun({
      seriesStyles: [{ name: 'A', label: 'Anna' }],
      legendOrder: ['s:level:B', 's:level:A'], legendHidden: ['s:level:B'],
    }));
    assertDeepEqual(m.chart._legendEntries().map((e) => e.label), ['B', 'Anna']);
    assertDeepEqual(legendTexts(m), ['Anna']);
    done(m);
  });

  test('an old label key matches once; a stale key is not taken over', () => {
    const m = mount(GageRunChartType, gageRun({
      seriesStyles: [{ name: 'A', label: 'Anna' }],
      legendOrder: ['s:B', 's:Anna'], legendHidden: ['s:Old'],
    }));
    const entries = m.chart._legendEntries();
    assertDeepEqual(entries.map((e) => e.storedKey), ['s:B', 's:Anna']);
    assertDeepEqual(legendTexts(m), ['B', 'Anna']);
    done(m);
  });

  test('an operator literally named like a role keeps a key of its own', () => {
    const m = mount(GageRunChartType, gageRun({ operators: ['A', 'part-mean'] }));
    assertDeepEqual(m.chart._legendEntries().map((e) => e.key), ['s:level:A', 's:level:part-mean']);
    done(m);
  });
});

suite('Histogram (data mode) — entries keyed by role', () => {
  const data = [1, 2, 2, 3, 3, 3, 4, 4, 5];

  test('bars and normal curve get s:histogram and s:normal, the label keys stay as legacy keys', () => {
    const m = mount(HistogramChart, { data, showNormalCurve: true });
    const entries = m.chart._legendEntries();
    assertDeepEqual(entries.map((e) => e.key), ['s:histogram', 's:normal']);
    assertDeepEqual(entries.map((e) => e.legacyKeys), [['s:Histogram'], ['s:Normal']]);
    done(m);
  });

  test('a hidden normal curve stored under its old label key stays hidden', () => {
    const m = mount(HistogramChart, { data, showNormalCurve: true, legendHidden: ['s:Normal'] });
    assertDeepEqual(legendTexts(m), ['Histogram']);
    done(m);
  });

  test('labelled density curves share the role density, repeated with #n', () => {
    const pts = [[1, 0.1], [3, 0.3], [5, 0.1]];
    const m = mount(HistogramChart, {
      data, densityCurves: [{ label: 'Weibull', points: pts }, { label: 'Lognormal', points: pts }],
      legendOrder: ['s:density#2', 's:density', 's:histogram'],
    });
    const entries = m.chart._legendEntries();
    assertDeepEqual(entries.map((e) => e.label), ['Lognormal', 'Weibull', 'Histogram']);
    assertDeepEqual(entries.map((e) => e.key), ['s:density#2', 's:density', 's:histogram']);
    done(m);
  });

  test('series mode keeps its own keys', () => {
    const m = mount(HistogramChart, { series: [{ key: 'r1', name: 'A', values: data }] });
    assertEqual(m.chart._legendEntries()[0].key, 's:r1');
    done(m);
  });
});

suite('Scatter — legacy keys of a series reach its legend entry', () => {
  const pts = { x: [0, 1, 2], y: [1, 2, 3] };

  test('an old stored series key matches the renamed series exactly once', () => {
    const m = mount(ScatterChart, {
      series: [
        { key: 'level:A', legacyKeys: ['A'], name: 'Anna', ...pts },
        { key: 'level:B', legacyKeys: ['B'], name: 'B', ...pts },
      ],
      legendOrder: ['s:B', 's:A'], legendHidden: ['s:A'],
    });
    const entries = m.chart._legendEntries();
    assertDeepEqual(entries.map((e) => e.storedKey), ['s:B', 's:A']);
    assertDeepEqual(legendTexts(m), ['B']);
    done(m);
  });

  test("a level named like a role: no #n, and the role keeps its own stored key", () => {
    const m = mount(ScatterChart, {
      series: [
        { key: 'level:part-mean', legacyKeys: ['part-mean'], name: 'part-mean', ...pts },
        { key: 'part-mean', name: 'x̄ Part', ...pts },
      ],
      legendHidden: ['s:part-mean'],
    });
    const entries = m.chart._legendEntries();
    assertDeepEqual(entries.map((e) => e.key), ['s:level:part-mean', 's:part-mean']);
    assertDeepEqual(entries.map((e) => e.storedKey), ['s:level:part-mean', 's:part-mean']);
    assertDeepEqual(legendTexts(m), ['part-mean']);
    done(m);
  });
});
