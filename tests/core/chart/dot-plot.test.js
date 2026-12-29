/**
 * Dot plot chart type: stacks, rows, note on values per dot, tooltip, editor.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import DotPlot from '../../../js/core/chart/types/dot-plot.js';
import de from '../../../i18n/de.json' with { type: 'json' };

const i18n = {
  t(key) {
    const val = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), de);
    return typeof val === 'string' ? val : key;
  },
};
const ED = de.chart.editor.dotPlot;

/** Render one chart; the host is removed by `done`. */
function mount(config, { height = 300 } = {}) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = `${height}px`;
  document.body.appendChild(host);
  const chart = new DotPlot(host, config, { language: 'de', i18n });
  chart.render();
  const all = (sel) => [...host.querySelectorAll(sel)];
  return {
    host, chart,
    dots: (row = 0) => all(`[data-part="dot"][data-row="${row}"]`).map((e) => ({ x: Number(e.getAttribute('cx')), y: Number(e.getAttribute('cy')), r: Number(e.getAttribute('r')) })),
    note: () => host.querySelector('.chart-dot-plot__note')?.textContent ?? null,
    editor: () => { chart._editorOpen = true; chart._buildEditor(); return chart._editorInner; },
    done: () => { chart.destroy(); host.remove(); },
  };
}
const near = (a, b) => Math.abs(a - b) < 0.01;

suite('dot-plot: stacks and rows', () => {
  test('equal values stand above each other on their value', () => {
    const m = mount({ groups: [{ name: 'A', values: [1, 2, 2, 3, 3, 3] }] });
    const dots = m.dots();
    assertEqual(dots.length, 6);
    for (const [v, n] of [[1, 1], [2, 2], [3, 3]]) assertEqual(dots.filter((d) => near(d.x, m.chart._xScale(v))).length, n, `value ${v}`);
    const three = dots.filter((d) => near(d.x, m.chart._xScale(3))).map((d) => d.y);
    assertTrue(three[0] > three[1] && three[1] > three[2], 'upwards');
    assertTrue(three[0] - three[1] >= 2 * dots[0].r, 'no overlap');
    assertEqual(m.note(), null);
    m.done();
  });

  test('groups are rows from top to bottom on the same columns', () => {
    const m = mount({ groups: [{ name: 'A', values: [1, 2] }, { name: 'B', values: [2, 2] }] });
    const [a, b] = [m.dots(0), m.dots(1)];
    assertTrue(Math.max(...a.map((d) => d.y)) < Math.min(...b.map((d) => d.y)), 'A above B');
    assertTrue(near(a[1].x, b[0].x), 'same column');
    m.done();
  });

  test('a hidden group gives its row away and keeps the colours of the others', () => {
    const groups = [{ name: 'A', values: [1, 2] }, { name: 'B', values: [2, 3] }];
    const both = mount({ groups });
    const fillB = both.host.querySelector('[data-row="1"]').getAttribute('fill');
    both.done();
    const m = mount({ groups: [{ ...groups[0], visible: false }, groups[1]] });
    assertEqual(m.dots(0).length, 2);
    assertEqual(m.dots(1).length, 0);
    assertEqual(m.host.querySelector('[data-row="0"]').getAttribute('fill'), fillB);
    m.done();
  });

  test('every dot stays inside the plot, also for one value, 30 rows and 5 000 values', () => {
    const many = Array.from({ length: 5000 }, (_, i) => 50 + 10 * Math.sin(i) * Math.cos(i * 0.7));
    const cases = [
      [{ name: 'one', values: [7] }],
      Array.from({ length: 30 }, (_, i) => ({ name: `G${i}`, values: [1, 2, 2, 3 + i] })),
      [{ name: 'many', values: many }, { name: 'more', values: many.map((v) => v + 5) }],
    ];
    for (const groups of cases) {
      const m = mount({ groups });
      const pa = m.chart._plotArea;
      groups.forEach((_, i) => {
        const base = pa.y + pa.h * (i + 1) / groups.length;
        for (const d of m.dots(i)) {
          assertTrue(d.y - d.r >= base - pa.h / groups.length - 0.5 && d.y + d.r <= base + 0.5, `${groups[0].name}: row ${i}`);
          assertTrue(d.x >= pa.x && d.x <= pa.x + pa.w, `${groups[0].name}: x`);
        }
      });
      m.done();
    }
  });

  test('many values: the chart says how many one dot stands for', () => {
    const m = mount({ groups: [{ name: 'A', values: Array.from({ length: 2000 }, (_, i) => i % 5) }] });
    const { perDot } = m.chart._drawn;
    assertTrue(perDot > 1, `perDot ${perDot}`);
    assertEqual(m.note(), de.chart.dotPlot.perDot.replace('{k}', String(perDot)));
    assertEqual(m.dots().length, 5 * Math.ceil(400 / perDot));
    m.done();
  });

  test('empty configuration and groups without values draw nothing and do not throw', () => {
    for (const groups of [[], [{ name: 'A', values: [] }], [{ name: 'A', values: [1], visible: false }]]) {
      const m = mount({ groups });
      assertEqual(m.dots().length, 0);
      m.done();
    }
  });

  test('a horizontal reference line does not move the rows', () => {
    const groups = [{ name: 'A', values: [1, 2] }];
    const m = mount({ groups, refLines: [{ dir: 'h', value: 40 }] });
    assertDeepEqual([m.chart._yDomain.min, m.chart._yDomain.max], [-0.5, 0.5]);
    m.done();
  });

  test('the baseline between two rows has the colour of the plot frame', () => {
    const root = document.documentElement;
    const before = root.style.getPropertyValue('--color-border-primary');
    root.style.setProperty('--color-border-primary', '#123456');
    const m = mount({ groups: [{ name: 'A', values: [1, 2] }, { name: 'B', values: [2] }] });
    assertEqual(m.host.querySelector('.chart-dot-plot__baseline').getAttribute('stroke'), 'rgb(18, 52, 86)');
    m.done();
    root.style.setProperty('--color-border-primary', before);
  });

  test('names of low rows are thinned out so that they do not overlap', () => {
    const names = (n) => {
      const m = mount({ groups: Array.from({ length: n }, (_, i) => ({ name: `Row ${i + 1}`, values: [1, 2] })) });
      const ys = [...m.host.querySelectorAll('.chart-dot-plot__name')].map((e) => Number(e.getAttribute('y')));
      m.done();
      return ys;
    };
    assertEqual(names(5).length, 5);
    const ys = names(40);
    assertTrue(ys.length > 3 && ys.length < 40, `${ys.length} names`);
    for (let i = 1; i < ys.length; i++) assertTrue(ys[i] - ys[i - 1] >= 11, `distance ${ys[i] - ys[i - 1]}`);
  });

  test('resizing changes the dots, not the columns', () => {
    const groups = [{ name: 'A', values: Array.from({ length: 300 }, (_, i) => Math.sin(i)) }];
    const at = (height) => { const m = mount({ groups }, { height }); const c = m.chart._drawn.stacks.columns.map((x) => x.at); m.done(); return c; };
    assertDeepEqual(at(200), at(500));
  });
});

suite('dot-plot: tooltip', () => {
  test('names group, value and count over a stack, nothing beside it', () => {
    const m = mount({ groups: [{ name: 'A', values: [1.5, 2.5, 2.5] }, { name: 'B', values: [1.5] }] });
    const text = (x, y) => m.chart._findNearby(x, y, 10)[0]?.node.textContent ?? null;
    const y = m.chart._yScaleInv(m.dots(0).at(-1).y);
    assertEqual(text(2.5, y), 'A2,5n = 2');
    assertEqual(text(2.0, y), null);
    m.done();
  });

  test('gives the class limits when values are classed', () => {
    const m = mount({ binWidth: 2, groups: [{ name: 'A', values: [1.5, 2.5, 6] }] });
    const y = m.chart._yScaleInv(m.dots(0)[0].y);
    assertEqual(m.chart._findNearby(2, y, 10)[0].node.textContent, 'A1 – 3n = 2');
    m.done();
  });
});

suite('dot-plot: editor', () => {
  const type = (input, value) => { input.value = value; input.dispatchEvent(new Event('change')); };

  test('bin width: applied, refused at 0, cleared to automatic', () => {
    const m = mount({ groups: [{ name: 'A', values: [1, 2, 3, 4] }] });
    const field = () => m.editor().querySelector('input[data-ed="binWidth"]');
    type(field(), '2,5');
    assertEqual(m.chart.config.binWidth, 2.5);
    const f = field();
    type(f, '0');
    assertEqual(m.chart.config.binWidth, 2.5);
    assertEqual(f.title, ED.binWidthInvalid);
    type(field(), '');
    assertEqual(m.chart.config.binWidth, null);
    assertEqual(m.chart._drawn.stacks.exact, true);
    m.done();
  });

  test('a bin width that needs too many stacks is kept, marked and not applied', () => {
    const m = mount({ binWidth: 0.001, groups: [{ name: 'A', values: [1, 2, 3, 4] }] });
    const f = m.editor().querySelector('input[data-ed="binWidth"]');
    assertEqual(f.getAttribute('aria-invalid'), 'true');
    assertEqual(f.title, ED.binWidthTooSmall);
    assertEqual(m.dots().length, 4);
    m.done();
  });
});
