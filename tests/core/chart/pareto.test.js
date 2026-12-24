/**
 * D.Mike — Pareto chart type — cumulative line and "other" bucket
 *
 * Findings A-010 / B1-016: when more categories exist than `maxItems`, the
 * cumulative % must still refer to the grand total of all categories (as in
 * Minitab), and the "other" bucket label comes from i18n, not a hardcoded
 * German default.
 */

import { suite, test, assertEqual, assertAlmostEqual, assertTrue } from '../../test-utils.js';
import ParetoChart from '../../../js/core/chart/types/pareto.js';

/** 30 flat items 100, 99, …, 71 — grand total 2565. */
const flatItems = () => Array.from({ length: 30 }, (_, i) => ({ name: `X${i + 1}`, value: 100 - i }));

function mount(cfg, context = { language: 'de' }) {
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new ParetoChart(host, cfg, context);
  chart.render();
  return { host, chart };
}

function unmount({ host, chart }) {
  chart.destroy();
  host.remove();
}

suite('Pareto type — cumulative % against the grand total', () => {
  test('truncated without bucket: bar 20 shows the true share, not 100 %', () => {
    const m = mount({ items: flatItems() });
    const items = m.chart._getItems();
    assertEqual(items.length, 20);
    const pcts = m.chart._cumulativePercents(items);
    // sum(100..81) = 1810 → 1810 / 2565
    assertAlmostEqual(pcts[19], 1810 / 2565 * 100, 1e-9);
    unmount(m);
  });

  test('with bucket the last bar closes at 100 %', () => {
    const m = mount({ items: flatItems(), otherBucket: true });
    const items = m.chart._getItems();
    assertEqual(items.length, 20);
    const pcts = m.chart._cumulativePercents(items);
    assertAlmostEqual(pcts[19], 100, 1e-9);
    unmount(m);
  });

  test('untruncated data is unchanged', () => {
    const m = mount({ items: [{ name: 'a', value: 3 }, { name: 'b', value: 1 }] });
    const pcts = m.chart._cumulativePercents(m.chart._getItems());
    assertAlmostEqual(pcts[0], 75, 1e-9);
    assertAlmostEqual(pcts[1], 100, 1e-9);
    unmount(m);
  });
});

suite('Pareto type — values agree with the table', () => {
  test('a negative value counts as 0 in the cumulative share and in the bucket', () => {
    const items = [{ name: 'a', value: 10 }, { name: 'b', value: 5 }, { name: 'c', value: -5 }];
    const m = mount({ items });
    const pcts = m.chart._cumulativePercents(m.chart._getItems());
    assertAlmostEqual(pcts[0], 10 / 15 * 100, 1e-9);
    assertAlmostEqual(pcts[2], 100, 1e-9);
    unmount(m);
    const b = mount({ items, maxItems: 2, otherBucket: true });
    assertEqual(b.chart._getItems()[1].value, 5);
    unmount(b);
  });

  test('tooltip shows small values like the table, not rounded to 0.0', () => {
    const m = mount({ items: [{ name: 'a', value: 0.034 }] }, { language: 'en' });
    const [hit] = m.chart._findNearby(0, 0.01, 5);
    assertTrue(hit.node.textContent.includes('0.034'), hit.node.textContent);
    unmount(m);
  });
});

suite('Pareto type — bar labels', () => {
  const labels = (cfg) => {
    const m = mount({ items: [{ name: 'a', value: 23.333333 }, { name: 'b', value: 0.034 }], ...cfg }, { language: 'en' });
    const out = [...m.host.querySelectorAll('.dmike-pareto__value')].map((t) => t.textContent);
    unmount(m);
    return out.join(' ');
  };

  test('same number format as the table', () => assertEqual(labels({}), '23.33 0.034'));

  test('a module whose table has fixed decimals sets them for labels and tooltip', () => {
    assertEqual(labels({ valueDecimals: 1 }), '23.3 0.0');
    assertEqual(labels({ valueDecimals: 1, axisFormat: { yDec: 2 } }), '23.33 0.03');
    const m = mount({ items: [{ name: 'a', value: 7.3333 }], valueDecimals: 1 }, { language: 'en' });
    const [hit] = m.chart._findNearby(0, 1, 5);
    assertTrue(hit.node.textContent.startsWith('a7.3Σ'), hit.node.textContent);
    unmount(m);
  });

  test('decimals and exponent from the chart editor win', () => {
    assertEqual(labels({ axisFormat: { yDec: 1 } }), '23.3 0.0');
    assertEqual(labels({ axisFormat: { yDec: 2, yExp: 1 } }), '2.33 0.00');
  });

  test('without the marker of the axis the exponent does not apply', () => {
    assertEqual(labels({ axisFormat: { yExp: 1 }, showYTicks: false }), '23.33 0.034');
  });
});

suite('Pareto type — "other" bucket label', () => {
  test('default label comes from i18n chart.pareto.other', () => {
    const i18n = { t: (k) => (k === 'chart.pareto.other' ? 'Other' : k) };
    const m = mount({ items: flatItems(), otherBucket: true }, { language: 'en', i18n });
    const items = m.chart._getItems();
    assertEqual(items[19].name, 'Other');
    unmount(m);
  });

  test('an explicit otherLabel wins', () => {
    const m = mount({ items: flatItems(), otherBucket: true, otherLabel: 'Weitere' });
    assertEqual(m.chart._getItems()[19].name, 'Weitere');
    unmount(m);
  });
});

suite('Pareto type — right axis mirrors the left axis', () => {
  const setup = () => {
    const m = mount({ items: flatItems().slice(0, 5), yLabel: 'Σ Zeile', rightYLabel: 'Kumulativ %' });
    const texts = [...m.host.querySelectorAll('svg text')];
    return {
      m,
      pa: m.chart._getPlotArea(),
      leftTitle: texts.find(t => t.textContent === 'Σ Zeile'),
      rightTitle: texts.find(t => t.textContent === 'Kumulativ %'),
      leftTick: texts.find(t => t.classList.contains('tick-label') && t.getAttribute('text-anchor') === 'end'),
      rightTick: texts.find(t => /^100\s?%$/.test(t.textContent)),
    };
  };

  test('axis title keeps the same gap to its tick labels on both sides', () => {
    const { m, leftTitle, rightTitle } = setup();
    const texts = [...m.host.querySelectorAll('svg text.tick-label')];
    const leftTicks = texts.filter(t => t.getAttribute('text-anchor') === 'end').map(t => t.getBoundingClientRect());
    const rightTicks = texts.filter(t => t.getAttribute('text-anchor') === 'start').map(t => t.getBoundingClientRect());
    const gapLeft = Math.min(...leftTicks.map(r => r.left)) - leftTitle.getBoundingClientRect().right;
    const gapRight = rightTitle.getBoundingClientRect().left - Math.max(...rightTicks.map(r => r.right));
    assertTrue(Math.abs(gapLeft - gapRight) <= 1, `left=${gapLeft.toFixed(1)}, right=${gapRight.toFixed(1)}`);
    assertTrue(rightTitle.getBoundingClientRect().right <= m.host.querySelector('svg').getBoundingClientRect().right, 'right title inside');
    unmount(m);
  });

  test('tick labels keep the same distance from the axis on both sides', () => {
    const { m, pa, leftTick, rightTick } = setup();
    assertEqual(Number(rightTick.getAttribute('x')) - (pa.x + pa.w), pa.x - Number(leftTick.getAttribute('x')));
    unmount(m);
  });

  test('tick labels and titles use the same font on both sides', () => {
    const { m, leftTitle, rightTitle, leftTick, rightTick } = setup();
    assertEqual(rightTick.getAttribute('font-family'), leftTick.getAttribute('font-family'));
    assertEqual(rightTick.getAttribute('font-size'), leftTick.getAttribute('font-size'));
    assertEqual(rightTitle.getAttribute('font-size'), leftTitle.getAttribute('font-size'));
    unmount(m);
  });
});

suite('Pareto type — tooltip cumulative % follows the locale (Bug 11)', () => {
  const items = () => [{ name: 'A', value: 3 }, { name: 'B', value: 1 }];
  test('de: Σ 75,0 % with a no-break space', () => {
    const m = mount({ items: items() }, { language: 'de' });
    const [hit] = m.chart._findNearby(0, 1, 5);
    assertEqual(hit.node.textContent.includes('Σ 75,0 %'), true, hit.node.textContent);
    unmount(m);
  });
  test('en: Σ 75.0%', () => {
    const m = mount({ items: items() }, { language: 'en' });
    const [hit] = m.chart._findNearby(0, 1, 5);
    assertEqual(hit.node.textContent.includes('Σ 75.0%'), true, hit.node.textContent);
    unmount(m);
  });
});

suite('Pareto type — right-axis ticks and threshold label follow the locale (Bug 11)', () => {
  const items = () => [{ name: 'A', value: 3 }, { name: 'B', value: 1 }];
  const texts = (m) => [...m.host.querySelectorAll('svg text')].map(t => t.textContent);
  test('de: 0 % … 100 % with a no-break space, threshold 80 %', () => {
    const m = mount({ items: items() }, { language: 'de' });
    const all = texts(m);
    for (const p of [0, 25, 50, 75, 100]) {
      assertEqual(all.includes(`${p}\u00a0%`), true, `${p} % fehlt: ${all.join(' | ')}`);
    }
    assertEqual(all.filter(t => t === '80\u00a0%').length, 1, 'Schwellenlinie 80 %');
    assertEqual(all.some(t => /\d%$/.test(t)), false, 'kein „80%“ ohne Leerzeichen');
    unmount(m);
  });
  test('en: 0% … 100%, threshold 80%', () => {
    const m = mount({ items: items() }, { language: 'en' });
    const all = texts(m);
    for (const p of [0, 25, 50, 75, 100]) {
      assertEqual(all.includes(`${p}%`), true, `${p}% fehlt: ${all.join(' | ')}`);
    }
    assertEqual(all.filter(t => t === '80%').length, 1, 'threshold 80%');
    unmount(m);
  });
});

suite('Pareto type — right axis title', () => {
  test('without rightYLabel the title comes from i18n', () => {
    const i18n = { t: (k) => (k === 'chart.pareto.cumulative' ? 'Cumulative %' : k) };
    const m = mount({ items: flatItems() }, { language: 'en', i18n });
    const texts = Array.from(m.host.querySelectorAll('svg text'), (x) => x.textContent);
    assertTrue(texts.includes('Cumulative %'), texts.join(' | '));
    unmount(m);
  });

  test('rightYLabel appears as the rotated title of the right axis', () => {
    const m = mount({ items: flatItems(), rightYLabel: 'Kumuliert %' });
    const t = Array.from(m.host.querySelectorAll('svg text')).find((x) => x.textContent === 'Kumuliert %');
    assertTrue(!!t, 'rightYLabel drawn');
    assertTrue((t.getAttribute('transform') || '').startsWith('rotate(90'), 'rotated');
    unmount(m);
  });
});

suite('Pareto type — bars only (showCumulative: false)', () => {
  const bars = { items: [{ name: 'a', value: 3 }, { name: 'b', value: 5 }, { name: 'c', value: 0.5 }], yLabel: 'Y' };
  // What the chart editor may have stored while the line was still drawn.
  const stored = {
    refLineValue: 90, cumDotSymbol: 'square', cumDotSize: 6, cumDotFill: '#112233', cumDotStroke: '#445566', cumDotStrokeWidth: 3,
  };
  const bodies = (m) => [...m.host.querySelectorAll('svg rect[fill-opacity]')]
    .map((r) => ['x', 'y', 'width', 'height', 'fill'].map((a) => r.getAttribute(a)).join());

  test('no line, no dots, no threshold and no right axis; bars, order and values as with the line', () => {
    const on = mount({ ...bars });
    const off = mount({ ...bars, ...stored, showCumulative: false });
    assertEqual(on.host.querySelectorAll('svg polyline').length, 1, 'the default keeps the line');
    assertEqual(off.host.querySelectorAll('svg polyline').length, 0);
    const texts = [...off.host.querySelectorAll('svg text')].map((t) => t.textContent);
    assertEqual(texts.some((t) => t.includes('%') || t.includes('cumulative')), false, texts.join(' | '));
    const colours = off.host.querySelector('svg').innerHTML;
    for (const c of ['#ef4444', '#112233', '#445566', '239, 68, 68']) assertEqual(colours.includes(c), false, c);
    assertEqual(bodies(off).length, 3);
    assertEqual(bodies(off).join(' | '), bodies(on).join(' | '));
    const values = (m) => [...m.host.querySelectorAll('.dmike-pareto__value')].map((t) => t.textContent).join();
    assertEqual(values(off), values(on));
    unmount(on);
    unmount(off);
  });

  test('the tooltip shows no cumulative share', () => {
    const m = mount({ ...bars, showCumulative: false }, { language: 'en' });
    const [hit] = m.chart._findNearby(0, 1, 5);
    assertEqual(hit.node.textContent, 'b5');
    unmount(m);
  });

  test('the editor offers neither threshold nor marker, but still the categories', () => {
    const editor = (cfg) => {
      const m = mount({ ...bars, ...cfg });
      const box = document.createElement('div');
      m.chart._buildTypeEditor(box, (k) => k, () => {}, () => {});
      const out = [m.chart._getSeriesDescriptors().length, box.querySelectorAll('input[type="range"]').length, box.children.length];
      unmount(m);
      return out.join();
    };
    assertEqual(editor({}), '1,1,2');
    assertEqual(editor({ showCumulative: false }), '0,0,1');
  });
});

suite('Pareto type — colours', () => {
  test('a bar colour set only on an ancestor of the host (module container) resolves', () => {
    const scope = document.createElement('div');
    scope.style.setProperty('--test-pareto-cat', 'rgb(7, 8, 9)');
    document.body.appendChild(scope);
    const host = document.createElement('div');
    host.style.width = '900px';
    host.style.height = '400px';
    scope.appendChild(host);
    const chart = new ParetoChart(host, { items: [{ name: 'A', value: 5, color: 'var(--test-pareto-cat)' }, { name: 'B', value: 3 }] }, { language: 'de' });
    chart.render();
    const fills = Array.from(host.querySelectorAll('rect')).map((r) => r.getAttribute('fill'));
    assertTrue(fills.includes('rgb(7, 8, 9)'), JSON.stringify(fills));
    chart.destroy();
    scope.remove();
  });
});

suite('Pareto type — legend next to the right axis', () => {
  const groups = [{ name: 'Early shift', values: [6, 2] }, { name: 'Late shift with a long name', values: [3, 4] }];
  const plotRight = (m) => m.chart._plotArea.x + m.chart._plotArea.w;

  test('the legend starts right of the axis strip and ends inside the image', () => {
    const m = mount({ categories: ['a', 'b'], groups, showLegend: true });
    const items = [...m.host.querySelectorAll('[data-legend-item]')];
    assertEqual(items.length, 2);
    const ticks = [...m.host.querySelectorAll('text.tick-label')].filter((t) => /%/.test(t.textContent));
    const stripEnd = Math.max(...ticks.map((t) => t.getBBox().x + t.getBBox().width));
    for (const it of items) {
      const box = it.getBBox();
      assertTrue(box.x - 20 > stripEnd, `legend icon at ${box.x - 20}, ticks end at ${stripEnd}`);
      assertTrue(box.x + box.width <= 900, `legend text ends at ${box.x + box.width}`);
    }
    unmount(m);
  });

  test('without legend entries the plot keeps its width', () => {
    const items = [{ name: 'a', value: 3 }];
    const off = mount({ items, showLegend: false });
    const on = mount({ items, showLegend: true });
    assertEqual(plotRight(on), plotRight(off));
    unmount(off);
    unmount(on);
  });
});

suite('Pareto type — text on an own background colour', () => {
  const fills = (theme, cfg) => {
    const root = document.documentElement;
    const before = root.dataset.theme;
    root.dataset.theme = theme;
    const m = mount({ items: [{ name: 'a', value: 3 }], title: 'T', yLabel: 'Y', xLabel: 'X', rightYLabel: 'R', ...cfg });
    const out = Object.fromEntries(['T', 'Y', 'X', 'R', 'a'].map((k) => {
      const el = [...m.host.querySelectorAll('svg text')].find((t) => t.textContent === k);
      return [k, getComputedStyle(el).fill];
    }));
    unmount(m);
    if (before === undefined) delete root.dataset.theme; else root.dataset.theme = before;
    return out;
  };
  test('dark theme, light background: title and axis texts are those of the light theme', () => {
    const got = fills('dark', { bgColor: '#fff8e1' });
    assertEqual(got.T, 'rgb(29, 29, 31)');
    for (const k of Object.keys(got)) assertEqual(got[k], fills('light', { bgColor: '#fff8e1' })[k], k);
  });

  test('light theme, dark background: title and axis texts are light', () => {
    const got = fills('light', { bgColor: 'rgba(20,20,40,1)' });
    for (const k of Object.keys(got)) assertEqual(got[k], 'rgb(255, 255, 255)', k);
  });

  test('a background that suits the theme, or a transparent one, changes nothing', () => {
    for (const theme of ['light', 'dark']) {
      const plain = fills(theme, {});
      assertEqual(fills(theme, { bgColor: theme === 'dark' ? '#202020' : '#fff8e1' }).T, plain.T);
      assertEqual(fills(theme, { bgColor: 'rgba(255,255,255,0)' }).T, plain.T);
      assertEqual(fills(theme, { bgColor: 'rgba(0,0,0,0)' }).T, plain.T);
    }
  });

  test('a colour chosen in the editor wins', () => {
    assertEqual(fills('dark', { bgColor: '#fff8e1', titleColor: 'rgb(1, 2, 3)' }).T, 'rgb(1, 2, 3)');
  });
});
