/**
 * Course widget `fit-plot` (R² lesson): line visibility, squares, the split of
 * the variation, pivot, reverse R², band, presets, x window, degenerate data.
 * Reference values as in fit-data.test.js.
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import { WIDGETS } from '../../../js/pages/training/widgets/index.js';
import { WIDGET_COMPONENTS } from '../../../js/pages/training/widgets/registry.js';

suite('fit-plot widget', () => {
  const mount = (params, api) => {
    const sim = WIDGET_COMPONENTS['fit-plot'].factory({ i18n: { t: (k) => k } });
    const events = [];
    sim.setup({ dispatchEvent: (e) => events.push(e) }, params, api);
    return { sim, events, last: () => events[events.length - 1].detail };
  };
  const shapesOf = (sim, prefix) => sim.chartConfig().shapes.filter((s) => s.key && s.key.startsWith(prefix));
  const hasShape = (sim, key) => sim.chartConfig().shapes.some((s) => s.key === key);

  test('WIDGETS and WIDGET_COMPONENTS both list fit-plot', () => {
    assertTrue(WIDGETS.includes('fit-plot'));
    assertEqual(WIDGET_COMPONENTS['fit-plot'].component, 'trainingFitPlot');
  });

  test('setup drops unknown options and presets', () => {
    const { sim } = mount({ r2: true, bogus: true, presets: ['nope', 'curve', 'original'] });
    assertDeepEqual(sim.options, ['r2']);
    assertDeepEqual(sim.presetChoices, ['curve', 'original']);
    assertEqual(sim.preset, 'curve');
  });

  test('ls stats match reference', () => {
    const { sim } = mount({ ssTable: true, r2: true, sRow: true });
    assertEqual(sim.ssTotalAttr(), '133.5294');
    assertEqual(sim.ssErrorAttr(), '22.8090');
    assertEqual(sim.ssRegAttr(), '110.7204');
    assertEqual(sim.r2Attr(), '0.8292');
    assertEqual(sim.sAttr(), '1.2331');
    assertEqual(sim.lineMode, 'ls');
  });

  test('baseline without withLine shows no line', () => {
    const { sim } = mount({ baseline: true, totalSquares: true });
    assertTrue(hasShape(sim, 'baseline'));
    assertTrue(!hasShape(sim, 'line'));
    assertEqual(shapesOf(sim, 'square-').length, 0);
  });

  test('withLine toggles baseline and line', () => {
    const { sim, last } = mount({ baseline: true, totalSquares: true, withLine: true, residualSquares: true });
    sim.toggleAllSquares();
    assertTrue(hasShape(sim, 'baseline') && !hasShape(sim, 'line'));
    assertEqual(shapesOf(sim, 'total-square-').length, 17);
    assertEqual(shapesOf(sim, 'square-').length, 0);
    assertEqual(sim.withLineAttr(), 'off');
    sim.toggleWithLine();
    assertTrue(hasShape(sim, 'line') && !hasShape(sim, 'baseline'));
    assertEqual(shapesOf(sim, 'square-').length, 17);
    assertEqual(shapesOf(sim, 'total-square-').length, 0);
    assertEqual(sim.withLineAttr(), 'on');
    assertEqual(last().values.withLine.on, 1);
    assertEqual(last().values.showSquares.on, 1);
  });

  test('only the selected point gets a square until all are shown', () => {
    const { sim } = mount({ baseline: true, totalSquares: true });
    assertEqual(shapesOf(sim, 'total-square-').length, 0);
    sim.select(3);
    assertDeepEqual(shapesOf(sim, 'total-square-').map((s) => s.key), ['total-square-3']);
  });

  test('selected point decomposes', () => {
    const { sim } = mount({ decomposition: true, ssTable: true });
    sim.select(12);
    const p = sim.selectedParts();
    assertTrue(Math.abs(p.explained + p.residual - p.dev) < 1e-9);
    assertTrue(Math.abs(p.dev - (44 - 41.705882352941174)) < 1e-9);
    assertTrue(hasShape(sim, 'explained-12') && hasShape(sim, 'rest-12'));
  });

  test('distinct selections count choices', () => {
    const { sim, last } = mount({ residuals: true });
    sim.select(1);
    sim.select(1);
    sim.select(2);
    assertEqual(last().choices, 2);
    sim.nextPoint();
    assertEqual(last().choices, 3);
  });

  test('pivot span 0 to 0.44 keeps R² in [0, R²max]', () => {
    const { sim, last } = mount({ line: 'pivot', ssTable: true, r2: true });
    assertEqual(sim.ssRegAttr(), '');
    for (let i = 0; i < 100; i++) sim.stepSlope(-0.01);
    assertEqual(sim.slope, 0);
    assertEqual(sim.r2Attr(), '0.0000');
    for (let i = 0; i < 100; i++) sim.stepSlope(0.01);
    assertEqual(sim.slope, 0.44);
    assertEqual(sim.r2Attr(), '0.5064');
    assertDeepEqual(Object.keys(last().values.turn).sort(), ['above', 'below']);
    assertTrue(!sim.rows().some((r) => r.key === 'ssReg'), 'no SS regression row in pivot mode');
  });

  test('reverse R² equals R²', () => {
    const { sim } = mount({ r2: true, reverseLine: true });
    assertEqual(sim.r2ReverseAttr(), '');
    sim.toggleReverse();
    assertEqual(sim.r2ReverseAttr(), sim.r2Attr());
    assertTrue(hasShape(sim, 'reverse'));
  });

  test('band counts 16 of 17', () => {
    const { sim, last } = mount({ sRow: true, band: true });
    assertTrue(!hasShape(sim, 'band-upper'));
    sim.toggleBand();
    assertTrue(hasShape(sim, 'band-upper') && hasShape(sim, 'band-lower'));
    assertEqual(sim.bandCountAttr(), '16');
    assertEqual(last().values.band.on, 1);
  });

  test('presets report non-original only', () => {
    const { sim, last } = mount({ r2: true, presets: ['original', 'curve'] });
    sim.setPreset('original');
    assertTrue(!last().values.preset, 'original is not recorded');
    sim.setPreset('curve');
    assertEqual(last().values.preset.curve, 1);
  });

  test('window 170–180', () => {
    const { sim, last } = mount({ r2: true, xWindow: [170, 180] });
    assertEqual(sim.windowAttr(), 'off');
    sim.toggleWindow();
    assertEqual(sim.windowAttr(), 'on');
    assertEqual(sim.r2Attr(), '0.5844');
    assertEqual(sim.chartConfig().series[0].colors.filter(Boolean).length, 11);
    assertEqual(last().values.window.on, 1);
    const line = shapesOf(sim, 'line')[0];
    assertEqual(line.x0, 170);
    assertEqual(line.x1, 180);
  });

  test('preset change drops an out-of-range selection', () => {
    const { sim } = mount({ residuals: true, presets: ['outlier', 'original'] });
    sim.select(17);
    assertEqual(sim.selectedAttr(), '17');
    sim.setPreset('original');
    assertEqual(sim.selectedAttr(), '');
  });

  test('NaN fit draws no line and shows dashes', () => {
    const { sim } = mount({ r2: true, ssTable: true, drag: true });
    const cmd = sim.chartConfig().onCommand;
    for (let i = 0; i < 17; i++) cmd('movePoint', { series: 0, index: i, x: 170, y: 40 + (i % 3) });
    assertTrue(!hasShape(sim, 'line'));
    assertEqual(sim.r2Attr(), '');
    assertEqual(sim.cell('r2'), '–');
  });

  test('labels of the template carry help anchors', async () => {
    const html = await (await fetch(new URL('../../../js/pages/training/training.html', import.meta.url))).text();
    for (const key of ['withLine', 'allSquares', 'reverse', 'band', 'window', 'slopeLabel', 'presets', 'prevPoint', 'nextPoint']) {
      assertTrue(html.includes(`data-help-key="training.course.fit.help.${key}"`), key);
    }
  });

  test('ss bar stacks regression and error', () => {
    const { sim } = mount({ ssBar: true });
    const cfg = sim.ssBarConfig();
    assertEqual(cfg.stacked, true);
    assertEqual(cfg.categories.length, 1);
    assertEqual(cfg.groups.length, 2);
    assertTrue(Math.abs(cfg.groups[0].values[0] - 110.72040240433147) < 1e-9);
    assertTrue(Math.abs(cfg.groups[1].values[0] - 22.809009360374414) < 1e-9);
  });

  test('residual plot mirrors residuals and selection', () => {
    const { sim } = mount({ residuals: true, residualPlot: true });
    const before = sim.residualConfig().series[0];
    assertEqual(before.y.length, 17);
    assertTrue(Math.abs(before.y[12] - sim.selectedPartsAt(12).residual) < 1e-12);
    sim.select(4);
    const colors = sim.residualConfig().series[0].colors;
    assertTrue(colors[4] !== colors[3], 'selected point highlighted');
    assertEqual(colors[3], colors[5]);
  });

  test('selectPoint from the residual chart selects in both', () => {
    const { sim } = mount({ residuals: true, residualPlot: true });
    sim.residualConfig().onCommand('selectPoint', { series: 0, index: 7 });
    assertEqual(sim.selectedAttr(), '7');
    assertTrue(sim.chartConfig().shapes.some((s) => s.key === 'residual-7' && s.strokeWidth > 2));
  });

  test('residual y range is symmetric and covers the outlier', () => {
    const { sim } = mount({ residualPlot: true, presets: ['outlier'] });
    const cfg = sim.residualConfig();
    const top = Math.max(...cfg.series[0].y.map(Math.abs));
    assertEqual(cfg.yMin, -cfg.yMax);
    assertTrue(cfg.yMax >= top && cfg.yMax >= 3);
    assertEqual(cfg.xMin, 150);
    assertEqual(cfg.xMax, 200);
  });

  test('residual y range fits a small bow instead of a fixed ±3', () => {
    const { sim } = mount({ residualPlot: true, presets: ['curve'] });
    const cfg = sim.residualConfig();
    const top = Math.max(...cfg.series[0].y.map(Math.abs));
    assertTrue(cfg.yMax >= top, `yMax ${cfg.yMax} covers ${top}`);
    assertTrue(cfg.yMax <= 2 * top, `yMax ${cfg.yMax} at most twice the largest residual ${top}`);
  });

  test('NaN fit gives an empty residual plot', () => {
    const { sim } = mount({ residualPlot: true, drag: true });
    const cmd = sim.chartConfig().onCommand;
    for (let i = 0; i < 17; i++) cmd('movePoint', { series: 0, index: i, x: 170, y: 40 + (i % 3) });
    assertEqual(sim.residualConfig().series[0].y.length, 0);
  });
});
