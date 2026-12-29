/**
 * D.Mike — Shared chart palette (PALETTE) in both themes: values, contrast,
 * text on the colours, colour picker and export.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { PALETTE } from '../../../js/core/chart/chart-data-prep.js';
import { parseRGBA, resolveColor } from '../../../js/core/chart/chart-core.js';
import BarChart from '../../../js/core/chart/types/bar.js';
import MosaicChart from '../../../js/core/chart/types/mosaic.js';
import ParetoChart from '../../../js/core/chart/types/pareto.js';
import PieChart from '../../../js/core/chart/types/pie.js';
import { CHART_COLORS } from '../../../js/core/chart/chart-colors.js';

const DARK_BG = [28, 28, 30];

/** Run `fn` in a theme. @param {'light'|'dark'} theme @param {() => any} fn */
function inTheme(theme, fn) {
  const root = document.documentElement;
  const before = root.dataset.theme;
  root.dataset.theme = theme;
  try {
    return fn();
  } finally {
    if (before === undefined) delete root.dataset.theme; else root.dataset.theme = before;
  }
}

/** Draw a chart, hand it to `fn`, remove it. */
function withChart(Type, config, fn) {
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '480px';
  document.body.appendChild(host);
  const chart = new Type(host, { showLegend: true, ...config }, { language: 'de' });
  try {
    chart.render();
    return fn(chart);
  } finally {
    chart.destroy();
    host.remove();
  }
}

/** @param {string} color @returns {number[]} */
const rgb = (color) => { const c = parseRGBA(resolveColor(color)); return [c.r, c.g, c.b]; };
const linear = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const luminance = (c) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** CIE76 colour difference. */
function difference(a, b) {
  const lab = (c) => {
    const [r, g, bl] = c.map(linear);
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const groups = () => PALETTE.map((color, i) => ({ name: `G${i}`, values: [5], color }));
const slices = () => PALETTE.map((color, i) => ({ name: `S${i}`, value: 5, color }));

suite('Shared chart palette', () => {
  test('the light theme keeps its colours', () => {
    assertDeepEqual(inTheme('light', () => PALETTE.map(rgb)), [
      [44, 95, 138], [39, 174, 96], [231, 76, 60], [243, 156, 18], [142, 68, 173], [52, 152, 219],
      [230, 126, 34], [26, 188, 156], [241, 196, 15], [192, 57, 43], [44, 62, 80], [127, 140, 141],
    ]);
  });

  test('every colour stands out from the dark background, also as a translucent bar', () => {
    for (const c of inTheme('dark', () => PALETTE.map(rgb))) {
      const bar = c.map((v, i) => v * 0.75 + DARK_BG[i] * 0.25);
      assertTrue(contrast(bar, DARK_BG) >= 3, `${c}: ${contrast(bar, DARK_BG).toFixed(2)}`);
    }
  });

  test('neighbouring colours differ in the dark theme', () => {
    const dark = inTheme('dark', () => PALETTE.map(rgb));
    dark.forEach((c, i) => {
      const next = dark[(i + 1) % dark.length];
      assertTrue(difference(c, next) >= 25, `${i + 1}: ${difference(c, next).toFixed(0)}`);
    });
  });
});

suite('Shared chart palette — drawing', () => {
  const CASES = [
    ['bar', BarChart, () => ({ categories: ['A'], groups: groups() })],
    ['mosaic', MosaicChart, () => ({ categories: ['A'], groups: groups() })],
    ['pareto', ParetoChart, () => ({ items: slices() })],
    ['pie', PieChart, () => ({ slices: slices() })],
  ];
  for (const [name, Type, config] of CASES) {
    test(`${name}: the exported SVG holds the resolved colours of the theme`, () => {
      const { svg, first } = inTheme('dark', () => withChart(Type, config(), (chart) => ({
        svg: chart.toSVGString(), first: resolveColor(PALETTE[0]),
      })));
      assertTrue(svg.includes(`fill="${first}"`), first);
      assertEqual(svg.match(/.{0,60}var\(.{0,40}/)?.[0] ?? '', '');
    });
  }

  test('pie: the label is readable on every slice', () => {
    inTheme('dark', () => withChart(PieChart, { slices: slices(), showLegend: false, labelMode: 'percent' }, (chart) => {
      const labels = [...chart._svg.querySelectorAll('text')];
      const paths = [...chart._svg.querySelectorAll('path[data-slice]')];
      assertEqual(labels.length, PALETTE.length);
      const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      paths.forEach((p, i) => {
        const ratio = contrast(rgb(p.getAttribute('fill')), hexRgb(labels[i].getAttribute('fill')));
        assertTrue(ratio >= 3, `${i + 1}: ${ratio.toFixed(2)}`);
      });
    }));
  });

  test('pie: the hovered slice is a darker shade of its colour', () => {
    withChart(PieChart, { slices: slices() }, (chart) => {
      chart._hoveredSlice = 1;
      chart.render();
      const fill = chart._svg.querySelector('path[data-slice="1"]').getAttribute('fill');
      assertDeepEqual(rgb(fill), rgb(PALETTE[1]).map((v) => Math.round(v * 0.88)));
    });
  });

  test('mosaic: the count is readable in every cell of the dark theme', () => {
    inTheme('dark', () => PALETTE.forEach((color, i) => {
      withChart(MosaicChart, { categories: ['A'], groups: [{ name: 'G', values: [5], color }], showLegend: false, showCellLabels: true }, (chart) => {
        const label = [...chart._svg.querySelectorAll('text')].find((t) => t.textContent === '5');
        const cell = rgb(color).map((v, k) => v * 0.78 + DARK_BG[k] * 0.22);
        const ratio = contrast(cell, rgb(label.getAttribute('fill')));
        assertTrue(ratio >= 3.5, `${i + 1}: ${ratio.toFixed(2)}`);
      });
    }));
  });

  test('mosaic: the light theme keeps the text colour on every cell', () => {
    inTheme('light', () => PALETTE.forEach((color) => {
      withChart(MosaicChart, { categories: ['A'], groups: [{ name: 'G', values: [5], color }], showLegend: false, showCellLabels: true }, (chart) => {
        const label = [...chart._svg.querySelectorAll('text')].find((t) => t.textContent === '5');
        assertEqual(label.getAttribute('fill'), resolveColor('var(--color-text-primary)'));
      });
    }));
  });

  for (const [name, Type] of [['bar', BarChart], ['mosaic', MosaicChart]]) {
    test(`${name}: the colour picker starts at the colour shown`, () => {
      withChart(Type, { categories: ['A'], groups: groups() }, (chart) => {
        const [d] = chart._getSeriesDescriptors();
        assertDeepEqual(parseRGBA(d.getColor()), { r: 44, g: 95, b: 138, a: 1 });
        if (d.getStroke) assertDeepEqual(parseRGBA(d.getStroke()), { r: 44, g: 95, b: 138, a: 1 });
      });
    });
  }

  test('a colour picked by the user stays as it is in both themes', () => {
    const picked = 'rgba(44,95,138,1)';
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      inTheme(theme, () => withChart(PieChart, { slices: [{ name: 'A', value: 1, color: picked }] }, (chart) => {
        assertEqual(chart._svg.querySelector('path[data-slice]').getAttribute('fill'), picked);
      }));
    }
  });
});

suite('Chart colour sequence (--color-chart-*) in the pie', () => {
  // Regression and chart suggestion hand the pie `var(--color-chart-N)`.
  const seq = () => CHART_COLORS.map((color, i) => ({ name: `C${i}`, value: 5, color }));
  const plain = () => CHART_COLORS.map((_, i) => ({ name: `C${i}`, value: 5 }));
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const THEMES = /** @type {const} */ (['light', 'dark']);

  for (const theme of THEMES) {
    for (const [what, config] of [['given', seq], ['default', plain]]) {
      test(`${theme}, ${what} colours: the exported SVG holds resolved colours`, () => {
        const { svg, first } = inTheme(theme, () => withChart(PieChart, { slices: config() }, (chart) => ({
          svg: chart.toSVGString(), first: resolveColor(CHART_COLORS[0]),
        })));
        assertTrue(svg.includes(`fill="${first}"`), first);
        assertEqual(svg.match(/.{0,60}var\(.{0,40}/)?.[0] ?? '', '');
      });

      test(`${theme}, ${what} colours: the label is chosen against the slice colour`, () => {
        inTheme(theme, () => withChart(PieChart, { slices: config(), showLegend: false }, (chart) => {
          const labels = [...chart._svg.querySelectorAll('text')];
          const paths = [...chart._svg.querySelectorAll('path[data-slice]')];
          assertEqual(labels.length, CHART_COLORS.length);
          paths.forEach((p, i) => {
            assertDeepEqual(rgb(p.getAttribute('fill')), rgb(CHART_COLORS[i]));
            const ratio = contrast(rgb(p.getAttribute('fill')), hexRgb(labels[i].getAttribute('fill')));
            assertTrue(ratio >= 3, `${i + 1}: ${ratio.toFixed(2)}`);
          });
          // Light slices (orange, yellow, pink, …) get the dark label.
          assertTrue(labels.some((t) => t.getAttribute('fill') !== '#ffffff'), 'every label is white');
        }));
      });

      test(`${theme}, ${what} colours: the hovered slice keeps its hue, a shade darker`, () => {
        inTheme(theme, () => withChart(PieChart, { slices: config() }, (chart) => {
          chart._hoveredSlice = 1;
          chart.render();
          const fill = chart._svg.querySelector('path[data-slice="1"]').getAttribute('fill');
          assertDeepEqual(rgb(fill), rgb(CHART_COLORS[1]).map((v) => Math.round(v * 0.88)));
        }));
      });
    }
  }
});

suite('Pie chart: label colour with the higher contrast', () => {
  const DARK = [26, 26, 46]; // #1a1a2e
  const WHITE = [255, 255, 255];
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  /** Label colour on a slice of `color`. */
  const labelOn = (color, config = {}) => withChart(PieChart, { slices: [{ name: 'a', value: 1, color }], showLegend: false, ...config },
    (chart) => chart._svg.querySelector('text').getAttribute('fill'));
  const hoverOf = (color) => withChart(PieChart, { slices: [{ name: 'a', value: 1, color }], showLegend: false }, (chart) => {
    chart._hoveredSlice = 0;
    chart.render();
    return rgb(chart._svg.querySelector('path[data-slice]').getAttribute('fill'));
  });

  test('every palette colour gets the better of the two candidates, in both themes', () => {
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      inTheme(theme, () => {
        for (const color of [...PALETTE, ...CHART_COLORS]) {
          const best = Math.max(contrast(rgb(color), DARK), contrast(rgb(color), WHITE));
          assertEqual(contrast(rgb(color), hexRgb(labelOn(color))), best, `${theme} ${color}`);
        }
      });
    }
  });

  test('a medium colour below the old brightness threshold gets the dark label', () => {
    // --color-chart-5 had white at 3.16:1.
    assertEqual(labelOn('var(--color-chart-5)'), '#1a1a2e');
    assertEqual(labelOn('rgb(0, 0, 128)'), '#ffffff');
  });

  test('hex and named colours are read like rgb(), for label and hover', () => {
    for (const [name, value] of [['#ffff00', 'rgb(255, 255, 0)'], ['#ff0', 'rgb(255, 255, 0)'], ['navy', 'rgb(0, 0, 128)'], ['gold', 'rgb(255, 215, 0)']]) {
      assertEqual(labelOn(name), labelOn(value), name);
      assertDeepEqual(hoverOf(name), hoverOf(value), name);
    }
    assertEqual(labelOn('gold'), '#1a1a2e');
    assertDeepEqual(hoverOf('#ff0'), [224, 224, 0]);
  });

  test('a translucent slice is judged as it is seen on the background', () => {
    inTheme('light', () => assertEqual(labelOn('rgba(0, 0, 128, 0.15)'), '#1a1a2e'));
    inTheme('dark', () => assertEqual(labelOn('rgba(255, 255, 0, 0.1)'), '#ffffff'));
    assertEqual(labelOn('rgba(0, 0, 128, 0.15)', { bgColor: '#000000' }), '#ffffff');
  });
});
