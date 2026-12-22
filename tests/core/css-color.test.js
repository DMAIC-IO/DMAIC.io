/**
 * Tests for core/css-color.js and the field kind color() in core/model.js.
 */
import { suite, test, assertEqual, assertThrows, assertTrue } from '../test-utils.js';
import { isCssColor } from '../../js/core/css-color.js';
import { color, checkValue, describeType, defaultOf, object, number, list, text, defineModel } from '../../js/core/model.js';
import histogramChart from '../../js/widgets/histogram-chart/schema.js';
import { PLOT_FILL } from '../../js/widgets/chart-parts.js';
import scatterChart from '../../js/widgets/scatter-chart/schema.js';
import { ZONE_FILL } from '../../js/modules/msa-typ1/viewmodel/present.js';

suite('isCssColor — what chart settings accept as a colour', () => {
  test('hex, rgb(a), hsl(a), keywords, theme tokens and empty (theme default)', () => {
    for (const c of [
      '', '#abc', '#abcd', '#a1b2c3', '#A1B2C3D4',
      'rgb(1,2,3)', 'rgba(31,119,180,0.5)', 'rgba(31, 119, 180, .5)', 'rgb(10% 20% 30% / 0.4)',
      'hsl(120, 50%, 40%)', 'hsla(120deg 50% 40% / 50%)',
      'transparent', 'none', 'currentColor', 'red', 'RebeccaPurple',
      'color-mix(in srgb, var(--color-success) 6%, transparent)', 'color-mix(in srgb, #fff, rgba(1, 2, 3, 0.5) 40%)',
      'color-mix(in oklch longer hue, 20% red, color-mix(in srgb, red, blue))', 'var(--x, color-mix(in srgb, red 5%, blue))',
      'var(--color-chart-1)', 'var(--color-error, #f00)', 'var(--pmap-input)',
    ]) assertTrue(isCssColor(c), `accepts ${JSON.stringify(c)}`);
  });

  test('rejects anything else', () => {
    for (const c of [
      'blau', '#12', '#12345', 'rgb(1,2)', 'rgb(a,b,c)', 'url(#pattern)', 'var(color)',
      'color-mix(red, blue)', 'color-mix(in srgb, red)', 'color-mix(in srgb, red, blau)', 'color-mix(in srgb, red, blue, green)',
      'color-mix(in srgb, red 5% 5%, blue)', 'color-mix(in srgb, , red)', 'color-mix(in srgb, red, blue); fill: red', 'color-mix(in srgb, red, url(#x))',
      'expression(alert(1))', '#abc; fill: red', ' red', 42, null,
    ]) assertTrue(!isCssColor(c), `rejects ${JSON.stringify(c)}`);
  });
});

suite('chart config — colours a module computes', () => {
  test('the tolerance zone of the MSA type 1 run chart passes (a rejected config draws no chart)', () => {
    const area = { dir: 'y', min: 1, max: 2, color: ZONE_FILL };
    const cfg = checkValue(scatterChart.props.config, 'config', { series: [{ name: 'a', x: [1], y: [1] }], moduleRefAreas: [area] });
    assertEqual(cfg.moduleRefAreas[0].color, ZONE_FILL);
  });
});

suite('color() — field kind for colours', () => {
  test('is a text with format color: default empty, type string', () => {
    const s = color();
    assertEqual(s.kind, 'text');
    assertEqual(s.format, 'color');
    assertEqual(defaultOf(s), '');
    assertEqual(describeType(s), 'string');
    assertEqual(describeType(color({ nullable: true })), 'string|null');
  });

  test('accepts a colour, rejects other text with the allowed forms', () => {
    assertEqual(checkValue(color(), 'c', 'rgba(1,2,3,0.5)'), 'rgba(1,2,3,0.5)');
    assertThrows(() => checkValue(color(), 'titleColor', 'blau'), /titleColor[\s\S]*colour/);
  });

  test('nullable stays nullable', () => {
    assertEqual(checkValue(color({ nullable: true }), 'c', null), null);
  });
});

suite('object({ check }) — a rule over the keys of one object', () => {
  const Range = object({ lo: number(), hi: number() }, { check: { test: (v) => v.lo <= v.hi, allowed: 'lo at most hi' } });

  test('accepts a value that passes, rejects one that fails with the allowed text', () => {
    assertEqual(checkValue(Range, 'r', { lo: 1, hi: 2 }).hi, 2);
    assertThrows(() => checkValue(Range, 'r', { lo: 3, hi: 2 }), /invalid r .*allowed: lo at most hi/);
  });

  test('check must have a test function and an allowed text', () => {
    assertThrows(() => object({ a: number() }, { check: { test: 1, allowed: 'x' } }), /check/);
    assertThrows(() => object({ a: number() }, { check: { test: () => true } }), /check/);
  });
});

suite('PLOT_FILL — stop positions of an area gradient lie in 0…1', () => {
  const grad = (anchor, pos) => ({ mode: 'gradient', anchor, angle: 90, stops: [{ pos: 0, color: '#fff' }, { pos, color: '#000' }] });

  test('area: 0…1 accepted, outside rejected', () => {
    assertEqual(checkValue(PLOT_FILL, 'plotFill', grad('area', 1)).stops[1].pos, 1);
    assertThrows(() => checkValue(PLOT_FILL, 'plotFill', grad('area', 1.5)), /plotFill[\s\S]*0…1/);
    assertThrows(() => checkValue(PLOT_FILL, 'plotFill', grad(undefined, -0.1)), /plotFill/);
  });

  test('axis anchors take axis values; solid fills are not checked', () => {
    assertEqual(checkValue(PLOT_FILL, 'plotFill', grad('x', 250)).stops[1].pos, 250);
    assertEqual(checkValue(PLOT_FILL, 'plotFill', { mode: 'solid', color: '#abc', stops: [{ pos: 0, color: '#fff' }, { pos: 7, color: '#000' }] }).mode, 'solid');
  });

  test('a stop colour must be a colour', () => {
    assertThrows(() => checkValue(PLOT_FILL, 'plotFill', { mode: 'gradient', stops: [{ pos: 0, color: 'x' }, { pos: 1, color: '#000' }] }), /stops\[0\]\.color/);
  });
});

suite('edits() — loading an old state drops only invalid sub-values', () => {
  const Chart = defineModel({ fields: { chart: histogramChart.edits() } });

  test('invalid colours go, valid siblings stay; a broken fill goes alone', () => {
    const json = {
      chart: {
        title: 'Mein Titel', titleColor: 'blau', showLegend: false,
        plotFill: { mode: 'gradient', anchor: 'area', stops: [{ pos: 0, color: '#fff' }, { pos: 3, color: '#000' }] },
        series: [{ name: 'A', fillColor: 'kaputt', borderWidth: 2 }, { name: 'B', fillColor: '#123456' }],
      },
    };
    assertThrows(() => Chart.fromJSON(json));
    const reported = [];
    const m = Chart.fromJSON(json, { repair: true, onRepair: (k) => reported.push(k) });
    assertEqual(m.chart.title, 'Mein Titel');
    assertEqual(m.chart.showLegend, false);
    assertTrue(!('titleColor' in m.chart), 'invalid titleColor dropped');
    assertTrue(!('plotFill' in m.chart), 'invalid plotFill dropped');
    assertEqual(m.chart.series.length, 2);
    assertEqual(m.chart.series[0].name, 'A');
    assertEqual(m.chart.series[0].borderWidth, 2);
    assertTrue(!('fillColor' in m.chart.series[0]), 'invalid fillColor dropped');
    assertEqual(m.chart.series[1].fillColor, '#123456');
    assertEqual(reported[0], 'chart');
  });

  test('an unknown stored key goes alone', () => {
    const m = Chart.fromJSON({ chart: { title: 'T', oldKey: 1, series: [{ name: 'A', gone: true, borderWidth: 1 }] } }, { repair: true });
    assertEqual(m.chart.title, 'T');
    assertTrue(!('oldKey' in m.chart));
    assertEqual(m.chart.series[0].borderWidth, 1);
  });

  test('a row without its required name still goes as a whole', () => {
    const m = Chart.fromJSON({ chart: { series: [{ fillColor: '#fff' }, { name: 'B' }] } }, { repair: true });
    assertEqual(m.chart.series.length, 1);
    assertEqual(m.chart.series[0].name, 'B');
  });

  test('other objects keep the old repair: an invalid optional key drops the element', () => {
    const Plain = defineModel({ fields: { rows: list(object({ name: text(), c: color({ optional: true }) })) } });
    const m = Plain.fromJSON({ rows: [{ name: 'a', c: 'x' }, { name: 'b' }] }, { repair: true });
    assertEqual(m.rows.length, 1);
  });
});
