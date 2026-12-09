/**
 * Course widget `shuffle-f` (regression ANOVA lesson): permutation draws of R²
 * or F, one pile per dataset (all 17 / 170–180 cm), the observed value and the
 * share at least as extreme, the F-density curve with the exact p, and the
 * marker of an observed F beyond the axis. Reference values as in
 * anova-data.test.js (window: exact permutation p 88/720 = 0.122).
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import { WIDGETS } from '../../../js/pages/training/widgets/index.js';
import { WIDGET_COMPONENTS } from '../../../js/pages/training/widgets/registry.js';
import { fPValue } from '../../../js/engines/math-utils.js';

suite('shuffle-f widget', () => {
  const mount = (params, lang) => {
    const i18n = { t: (k, vars) => (vars && 'value' in vars ? `${k}:${vars.value}` : k), getLanguage: () => lang || 'en' };
    const sim = WIDGET_COMPONENTS['shuffle-f'].factory({ i18n });
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params);
    return { sim, events, last: () => events[events.length - 1].detail };
  };
  const counts = (sim) => sim.bins().map((b) => b.count);

  test('WIDGETS and WIDGET_COMPONENTS both list shuffle-f', () => {
    assertTrue(WIDGETS.includes('shuffle-f'));
    assertEqual(WIDGET_COMPONENTS['shuffle-f'].component, 'trainingShuffleF');
  });

  test('seeded shuffles are reproducible', () => {
    const a = mount({ statistic: 'f', seed: 7 }).sim;
    const b = mount({ statistic: 'f', seed: 7 }).sim;
    a.draw(100);
    b.draw(100);
    assertDeepEqual(counts(a), counts(b));
    assertEqual(counts(a).reduce((s, v) => s + v, 0), 100);
  });

  test('piles are kept per dataset', () => {
    const { sim, last } = mount({ statistic: 'r2', window: [170, 180], seed: 3 });
    sim.draw(100);
    sim.toggleDataset();
    assertEqual(sim.datasetAttr(), 'window');
    sim.draw(10);
    assertEqual(sim.countAttr(), '10');
    sim.toggleDataset();
    assertEqual(sim.countAttr(), '100');
    assertDeepEqual(last().values, { shuffled: { all: 100, window: 10 } });
    assertEqual(last().count, 110);
  });

  test('observed follows the dataset', () => {
    const r2 = mount({ statistic: 'r2', window: [170, 180] }).sim;
    assertEqual(Number(r2.observedAttr()).toFixed(4), '0.8292');
    r2.toggleDataset();
    assertEqual(Number(r2.observedAttr()).toFixed(4), '0.5844');
    const f = mount({ statistic: 'f', window: [170, 180] }).sim;
    assertEqual(Number(f.observedAttr()).toFixed(2), '72.81');
    f.toggleDataset();
    assertEqual(Number(f.observedAttr()).toFixed(3), '5.625');
  });

  test('far counts at least as extreme', () => {
    const { sim } = mount({ statistic: 'f', window: [170, 180], seed: 12345 });
    sim.toggleDataset();
    sim.draw(1000);
    const share = Number(sim.farAttr()) / Number(sim.countAttr());
    assertTrue(Math.abs(share - 0.122) <= 0.03, `share ${share}`);
  });

  test('all 17: no shuffle reaches the observed F', () => {
    const { sim } = mount({ statistic: 'f', seed: 5 });
    sim.draw(1000);
    assertEqual(sim.farAttr(), '0');
  });

  test('observed beyond axis is pinned to the edge', () => {
    const { sim } = mount({ statistic: 'f', seed: 1 }, 'de');
    const cfg = sim.histConfig();
    const marker = cfg.refLines.find((l) => l.key === 'observed');
    assertEqual(marker.value, cfg.xMax);
    assertTrue(marker.label.includes('72,81'), marker.label);
  });

  test('F bins end in an overflow bin', () => {
    const { sim } = mount({ statistic: 'f', seed: 2 });
    const bins = sim.bins();
    assertEqual(bins[0].x0, 0);
    assertEqual(bins[bins.length - 2].x1, 15);
    assertTrue(bins[bins.length - 1].overflow === true);
    const r2 = mount({ statistic: 'r2' }).sim.bins();
    assertEqual(r2.length, 40);
    assertEqual(r2[r2.length - 1].x1, 1);
  });

  test('F axis label names the overflow bin', () => {
    const { sim } = mount({ statistic: 'f', seed: 2 });
    assertEqual(sim.histConfig().xLabel, 'training.course.shuffle.axisOverflow:15');
    assertEqual(mount({ statistic: 'r2' }).sim.histConfig().xLabel, 'training.course.shuffle.stat.r2');
  });

  test('curve shows exact p and a density curve', () => {
    const { sim } = mount({ statistic: 'f', window: [170, 180], curve: true, seed: 4 });
    sim.toggleDataset();
    assertEqual(sim.pExactAttr(), '');
    assertEqual(sim.histConfig().densityCurves.length, 0);
    sim.toggleCurve();
    assertEqual(sim.curveAttr(), 'on');
    assertTrue(Math.abs(Number(sim.pExactAttr()) - fPValue(5.625, 1, 4)) < 1e-9);
    const curve = sim.histConfig().densityCurves;
    assertEqual(curve.length, 1);
    assertTrue(curve[0].points.length >= 100);
    const windowPeak = curve[0].points[10][1];
    sim.toggleDataset();
    assertTrue(Math.abs(Number(sim.pExactAttr()) - fPValue(72.81359790005838, 1, 15)) < 1e-9);
    assertTrue(sim.histConfig().densityCurves[0].points[10][1] !== windowPeak, 'F(1, 15) differs from F(1, 4)');
  });

  test('exact p uses the module p rule (floor below 0.0001)', () => {
    const { sim } = mount({ statistic: 'f', window: [170, 180], curve: true, seed: 4 });
    sim.toggleCurve();
    assertEqual(sim.cell('p'), '< 0.0001');
    sim.toggleDataset();
    assertEqual(sim.cell('p'), '0.0767');
  });

  test('curve is not offered for R²', () => {
    const { sim } = mount({ statistic: 'r2', curve: true });
    assertTrue(!sim.curveOffered());
    sim.toggleCurve();
    assertEqual(sim.curveAttr(), 'off');
  });

  test('scatter shows the last shuffle with its line', () => {
    const { sim } = mount({ statistic: 'r2', seed: 9 });
    assertEqual(sim.scatterConfig().series[0].x.length, 0);
    sim.draw(1);
    const cfg = sim.scatterConfig();
    assertEqual(cfg.series[0].x.length, 17);
    assertTrue(cfg.shapes.some((s) => s.key === 'line'));
  });

  test('memory is constant', () => {
    const { sim } = mount({ statistic: 'f', seed: 6 });
    for (let i = 0; i < 5; i++) sim.draw(1000);
    assertEqual(sim.bins().length, 31);
    const arrays = Object.values(sim).filter(Array.isArray);
    assertTrue(arrays.every((a) => a.length <= 40), 'no per-draw arrays on the component');
  });

  test('template carries the shuffle-f contract', async () => {
    const html = await (await fetch(new URL('../../../js/pages/training/training.html', import.meta.url))).text();
    const start = html.indexOf("isWidget(b, 'shuffle-f')");
    assertTrue(start > 0, 'template present');
    const block = html.slice(start, start + 5000);
    for (const needle of ['x-data="trainingShuffleF"', ':data-statistic=', ':data-dataset=', ':data-observed=', ':data-count=', ':data-far=', ':data-p-exact=', ':data-curve=', 'training-shuffle__dataset', 'training-shuffle__curve', 'training-shuffle__hist', 'training-shuffle__scatter']) {
      assertTrue(block.includes(needle), needle);
    }
  });
});
