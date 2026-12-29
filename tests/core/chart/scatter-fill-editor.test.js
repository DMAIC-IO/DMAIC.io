/**
 * D.Mike — Scatter chart type — editor section "filled areas" (`editFills`).
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import ScatterChart from '../../../js/core/chart/types/scatter.js';
import de from '../../../i18n/de.json' with { type: 'json' };

const i18n = {
  t(key) {
    const val = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), de);
    return typeof val === 'string' ? val : key;
  },
};
const fill = (extra = {}) => ({ series: 'A', to: 'value', value: 0, zone: 'all', color: 'rgba(1,2,3,0.25)', ...extra });

/** Mount a scatter chart with an open editor, hand it to `fn`, clean up. */
function withEditor(config, fn) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  let notified = 0;
  const chart = new ScatterChart(host, {
    editFills: true,
    series: [
      { name: 'Neu', key: 'A', x: [1, 2, 3], y: [3, 4, 5], color: 'rgba(10,20,30,1)' },
      { name: 'B', x: [1, 2, 3], y: [5, 4, 3] },
      { name: 'C', x: [1, 3, 2], y: [5, 4, 3] },
    ],
    onEditorChange: () => { notified++; },
    ...config,
  }, { language: 'de', i18n });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  const section = () => chart._editorInner.querySelector('[data-ed-section="fills"]');
  const ctl = (key) => section().querySelector(`[data-key="${key}"]`);
  const change = (key, value) => {
    const el = ctl(key);
    el.value = value;
    el.dispatchEvent(new Event('change'));
  };
  try {
    return fn({ chart, section, ctl, change, notified: () => notified, fills: () => chart.config.fills });
  } finally {
    closePickers();
    chart.destroy();
    host.remove();
  }
}
/** Close open colour pickers the way a user does, so their key handler goes too. */
const closePickers = () => document.querySelectorAll('.dmike-chart-ed-cp-overlay')
  .forEach((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const options = (sel) => [...sel.options].map((o) => o.textContent);
const problem = (m) => m.section().querySelector('[data-fill-problem]')?.textContent ?? null;

suite('Scatter type — filled areas in the editor', () => {
  test('without editFills there is no section', () => {
    withEditor({ editFills: false }, (m) => assertEqual(m.section(), null));
  });

  test('add presets the first series down to 0, semi-transparent', () => {
    withEditor({}, (m) => {
      m.ctl('addFill').click();
      assertDeepEqual(m.fills(), [{ series: 'A', to: 'value', value: 0, zone: 'all', color: 'rgba(10,20,30,0.25)' }]);
      assertEqual(m.notified(), 1);
      assertEqual(m.section().querySelectorAll('[data-fill-row]').length, 1);
    });
  });

  test('the second edge offers value, borders and the other series', () => {
    withEditor({ fills: [fill()] }, (m) => {
      assertDeepEqual(options(m.ctl('fillSeries')), ['Neu', 'B', 'C']);
      assertDeepEqual(options(m.ctl('fillTo')), ['Wert', 'Oberer Rand', 'Unterer Rand', 'B', 'C']);
      m.change('fillTo', 'series:B');
      assertEqual(m.fills()[0].to, 'series');
      assertEqual(m.fills()[0].toSeries, 'B');
      assertEqual(m.ctl('fillTo').value, 'series:B');
    });
  });

  test('choosing the second edge as the first one swaps the edges', () => {
    withEditor({ fills: [fill({ to: 'series', toSeries: 'B', value: 7 })] }, (m) => {
      m.change('fillSeries', 'B');
      assertDeepEqual(m.fills()[0], fill({ series: 'B', to: 'series', toSeries: 'A', value: 7 }));
    });
  });

  test('a stored name reference selects the series it resolves to and is replaced on change', () => {
    withEditor({ fills: [fill({ series: 'Neu', to: 'series', toSeries: 'B' })] }, (m) => {
      assertEqual(m.ctl('fillSeries').value, 'A');
      assertEqual(m.fills()[0].series, 'Neu', 'nothing is written on render');
      m.change('fillZone', 'above');
      assertEqual(m.fills()[0].series, 'Neu', 'an unrelated change keeps the reference');
      m.change('fillSeries', 'A');
      assertEqual(m.fills()[0].series, 'A');
    });
  });

  test('renaming a series renames it in the edge selects', () => {
    withEditor({ fills: [fill({ series: 'B' })] }, (m) => {
      const name = m.chart._editorInner.querySelector('.dmike-chart-ed-series-header input');
      name.value = 'Umsatz';
      name.dispatchEvent(new Event('change'));
      assertDeepEqual(options(m.ctl('fillSeries')), ['Umsatz', 'B', 'C']);
      assertTrue(options(m.ctl('fillTo')).includes('Umsatz'));
      assertTrue(name.isConnected, 'the name field stays, so does its focus');
    });
  });

  test('the value field belongs to the value edge', () => {
    withEditor({ fills: [fill()] }, (m) => {
      m.change('fillValue', '2,5');
      assertEqual(m.fills()[0].value, 2.5);
      m.change('fillTo', 'top');
      assertEqual(m.ctl('fillValue'), null);
      assertEqual(m.fills()[0].value, 2.5);
    });
  });

  test('an emptied x limit is open again', () => {
    withEditor({ fills: [fill()] }, (m) => {
      m.change('fillXMin', '2');
      assertEqual(m.fills()[0].xMin, 2);
      m.change('fillXMin', '');
      assertEqual(m.fills()[0].xMin, null);
      assertEqual(m.ctl('fillXMin').getAttribute('aria-invalid'), null);
    });
  });

  test('above/below has a second colour with its own transparency', () => {
    withEditor({ fills: [fill()] }, (m) => {
      const open = () => m.section().querySelector('.dmike-chart-ed-color-swatch').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      open();
      assertEqual(document.querySelector('[data-cp-target="below"]'), null);
      closePickers();

      m.change('fillZone', 'split');
      assertEqual(m.fills()[0].colorBelow, 'rgba(192,57,43,0.25)');
      open();
      document.querySelector('[data-cp-target="below"]').click();
      const alpha = document.querySelector('input.dmike-chart-ed-cp-a');
      alpha.value = '60';
      alpha.dispatchEvent(new Event('input'));
      assertEqual(m.fills()[0].colorBelow, 'rgba(192,57,43,0.60)');
      assertEqual(m.fills()[0].color, 'rgba(1,2,3,0.25)');
    });
  });

  test('a pattern is chosen and taken away again', () => {
    withEditor({ fills: [fill()] }, (m) => {
      assertEqual(m.ctl('fillPattern').value, '');
      assertEqual(m.ctl('fillPatternBelow'), null);
      m.change('fillPattern', 'x');
      assertEqual(m.fills()[0].pattern, 'x');
      assertEqual(m.chart._svg.querySelectorAll('.chart-fill-pattern').length, 1);
      m.change('fillPattern', '');
      assertDeepEqual(m.fills()[0], fill(), 'no key without a pattern');
    });
  });

  test('above/below offers one pattern per part', () => {
    withEditor({ fills: [fill({ zone: 'split', colorBelow: 'rgba(4,5,6,0.25)' })] }, (m) => {
      m.change('fillPatternBelow', '.');
      m.change('fillPattern', '/');
      assertEqual(m.fills()[0].patternBelow, '.');
      assertEqual(m.fills()[0].pattern, '/');
      assertEqual(m.ctl('fillPatternBelow').value, '.');
    });
  });

  test('a row says why its area is not drawn', () => {
    const textOf = (f, extra = {}) => withEditor({ fills: [fill(f)], ...extra }, problem);
    assertEqual(textOf({}), null);
    assertEqual(textOf({ series: 'X' }), 'Die Datenreihe ist nicht mehr vorhanden.');
    assertEqual(textOf({ series: 'C' }), 'Die X-Werte laufen vor und zurück. Im Arbeitsblatt nach X sortieren.');
    assertEqual(textOf({ xMin: 50 }), 'Kein gemeinsamer X-Bereich.');
    assertEqual(textOf({}, { series: [{ name: 'A', visible: false, x: [1, 2], y: [1, 2] }] }), 'Die Datenreihe ist ausgeblendet.');
  });

  test('a missing series stays selected', () => {
    withEditor({ fills: [fill({ series: 'X', to: 'series', toSeries: 'Y' })] }, (m) => {
      assertEqual(m.ctl('fillSeries').value, 'X');
      assertEqual(m.ctl('fillTo').value, 'series:Y');
    });
  });

  test('delete removes the area', () => {
    withEditor({ fills: [fill(), fill({ series: 'B' })] }, (m) => {
      m.section().querySelector('[data-fill-row] button.danger').click();
      assertEqual(m.fills().length, 1);
      assertEqual(m.fills()[0].series, 'B');
      assertTrue(m.notified() > 0);
    });
  });

  test('a name-referenced area stays drawn when its series is renamed in the editor', () => {
    withEditor({ fills: [fill({ series: 'B' })] }, (m) => {
      m.chart._getSeriesDescriptors()[1].setName('Bee');
      m.chart.render();
      assertEqual(m.chart.config.series[1].sourceName, 'B');
      assertTrue(m.chart._svg.querySelectorAll('.chart-fill').length > 0, 'area drawn');
      assertEqual(m.fills()[0].series, 'B', 'nothing written on render');
    });
  });

  test('renaming a fill in the editor keeps its legend place and its eye', () => {
    withEditor({ fills: [fill({ label: 'Old' })], legendOrder: ['f:Old', 's:Neu', 's:B', 's:C'], legendHidden: ['f:Old'] }, (m) => {
      const name = m.section().querySelector('.dmike-chart-ed-ref-item input[type="text"]');
      name.value = 'New';
      name.dispatchEvent(new Event('change'));
      // The series keyed 'A' (shown as 'Neu') moves from its old label key to its own key on the same edit.
      assertDeepEqual(m.chart.config.legendOrder, ['f:New', 's:A', 's:B', 's:C']);
      assertDeepEqual(m.chart.config.legendHidden, ['f:New']);
      const entry = m.chart._legendEntries().find((e) => e.label === 'New');
      assertEqual(entry.keyed, undefined, 'a fill is not keyed by its label');
    });
  });
});
