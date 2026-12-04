/**
 * D.Mike — chart editor: the series swatch is a style picker. It shows the
 * fill colour framed by the series border, and opens the colour picker with
 * every style setting of the series: sections for fill and border, tabs when
 * the chart type adds one. Non-style rows stay in the detail box below the
 * header.
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';
import { edMarkerSection, paintSeriesSwatch } from '../../../js/core/chart/chart-editor.js';
import MultiVariChart from '../../../js/core/chart/types/multi-vari.js';
import GageRunChart from '../../../js/core/chart/types/gage-run-chart.js';
import ProbabilityPlot from '../../../js/core/chart/types/probability-plot.js';
import de from '../../../i18n/de.json' with { type: 'json' };
import en from '../../../i18n/en.json' with { type: 'json' };

class StyledSeries extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }; }
  _getLegendItems() { return []; }
  _getSeriesDescriptors() {
    const s = this.config.s;
    return [{
      index: 0, getName: () => 'A', setName: () => {},
      getColor: () => s.color, setColor: (c) => { s.color = c; },
      isVisible: () => true, setVisible: () => {},
      getSymbol: () => s.symbol, setSymbol: (v) => { s.symbol = v; },
      getStroke: () => s.stroke, setStroke: (c) => { s.stroke = c; },
      getStrokeWidth: () => s.strokeWidth, setStrokeWidth: (v) => { s.strokeWidth = v; },
    }];
  }
  _seriesBorderRows() {
    const el = document.createElement('div');
    el.dataset.typeStyle = '';
    return [el];
  }
  _seriesStyleTabs() {
    return this.config.s.extraTab ? [{ key: 'extra', label: 'Extra', sections: [{ key: 'extra', rows: [document.createElement('input')] }] }] : [];
  }
  _seriesDetailRows() {
    const el = document.createElement('div');
    el.dataset.typeDetail = '';
    return [el];
  }
}

function mount(s) {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  document.body.appendChild(host);
  const chart = new StyledSeries(host, { s }, { language: 'de' });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return { host, chart, inner: chart._editorInner };
}

const popups = () => [...document.querySelectorAll('.dmike-chart-ed-cp-popup')];
const swatchOf = (m) => m.inner.querySelector('.dmike-chart-ed-series-header .dmike-chart-ed-color-swatch');
function done(m) { m.chart.destroy(); m.host.remove(); }

suite('chart editor — series style picker', () => {
  test('paintSeriesSwatch: fill plus a frame in the border colour, at most 3 px', () => {
    const sw = document.createElement('div');
    paintSeriesSwatch(sw, { getColor: () => 'rgba(255,0,0,1)', getStroke: () => 'rgba(0,0,255,1)', getStrokeWidth: () => 5 });
    assertEqual(sw.style.background, 'rgb(255, 0, 0)');
    assertEqual(sw.style.borderColor, 'rgb(0, 0, 255)');
    assertEqual(sw.style.borderWidth, '3px');
    assertTrue(sw.classList.contains('dmike-chart-ed-color-swatch--framed'));
  });

  test('paintSeriesSwatch: no border width shows a dashed neutral frame; no stroke, no frame', () => {
    const sw = document.createElement('div');
    paintSeriesSwatch(sw, { getColor: () => 'red', getStroke: () => 'blue', getStrokeWidth: () => 0 });
    assertEqual(sw.style.borderStyle, 'dashed');
    const plain = document.createElement('div');
    paintSeriesSwatch(plain, { getColor: () => 'red' });
    assertEqual(plain.style.border, '');
    assertTrue(!plain.classList.contains('dmike-chart-ed-color-swatch--framed'));
  });

  test('the header swatch shows the border; style rows only in the picker', () => {
    const m = mount({ color: 'rgba(255,0,0,1)', symbol: 'square', stroke: 'rgba(0,128,0,1)', strokeWidth: 2 });
    assertEqual(swatchOf(m).style.borderColor, 'rgb(0, 128, 0)');
    assertEqual(swatchOf(m).style.borderWidth, '2px');
    const item = m.inner.querySelector('.dmike-chart-ed-series-item');
    assertEqual(item.querySelectorAll('select').length, 0);
    assertTrue(!!item.querySelector('.dmike-chart-ed-series-details [data-type-detail]'), 'detail row stays');
    assertEqual(item.querySelector('[data-type-style]'), null);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const part = (key) => popups()[0].querySelector(`[data-cp-section="${key}"]`);
    assertEqual(popups()[0].querySelector('[role="tablist"]'), null);
    assertEqual(part('general').querySelector('select').value, 'square');
    assertTrue(!!part('fill').querySelector('.dmike-chart-ed-cp-hex-input'), 'fill colour');
    assertTrue(!!part('border').querySelector('.dmike-chart-ed-cp-hex-input'), 'border colour');
    assertTrue(!!part('border').querySelector('.dmike-slider-row input[type="range"]'), 'border width');
    assertTrue(!!part('border').querySelector('[data-type-style]'), 'chart-type border row');
    done(m);
  });

  test('changing the border width in the picker repaints the swatch frame', () => {
    const s = { color: 'red', symbol: 'circle', stroke: 'rgba(0,0,0,1)', strokeWidth: 1 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const range = popups()[0].querySelector('[data-cp-section="border"] .dmike-slider-row input[type="range"]');
    range.value = '3';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    assertEqual(s.strokeWidth, 3);
    assertEqual(swatchOf(m).style.borderWidth, '3px');
    done(m);
  });

  test('the border section writes the stroke, not the fill', () => {
    const s = { color: 'rgba(255,0,0,1)', symbol: 'circle', stroke: 'rgba(0,0,255,1)', strokeWidth: 2 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const hex = popups()[0].querySelector('[data-cp-section="border"] .dmike-chart-ed-cp-hex-input');
    assertEqual(hex.value, '0000ffff');
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    assertEqual(s.stroke, 'rgba(0,255,0,1.00)');
    assertEqual(s.color, 'rgba(255,0,0,1)');
    assertEqual(swatchOf(m).style.borderColor, 'rgb(0, 255, 0)');
    assertEqual(popups().length, 1);
    done(m);
  });

  test('refreshEditor (module replot) reopens the picker on the same series, tab and focus', () => {
    const m = mount({ color: 'rgba(255,0,0,1)', symbol: 'circle', stroke: 'rgba(0,0,255,1)', strokeWidth: 2, extraTab: true });
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    popups()[0].querySelector('[data-cp-tab="extra"]').click();
    popups()[0].querySelector('[data-cp-section="extra"] input').focus();
    m.chart.refreshEditor();
    assertEqual(popups().length, 1);
    assertEqual(popups()[0].querySelector('[data-cp-tab="extra"]').getAttribute('aria-selected'), 'true');
    assertEqual(document.activeElement, popups()[0].querySelector('[data-cp-section="extra"] input'));
    done(m);
    assertEqual(popups().length, 0);
  });

  test('refreshEditor without an open picker opens none', () => {
    const m = mount({ color: 'rgba(255,0,0,1)', symbol: 'circle' });
    m.chart.refreshEditor();
    assertEqual(popups().length, 0);
    done(m);
  });

  test('after close the symbol and border width write nothing either', () => {
    const s = { color: 'rgba(255,0,0,1)', symbol: 'circle', stroke: 'rgba(0,0,255,1)', strokeWidth: 2 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const symbol = popups()[0].querySelector('[data-cp-section="general"] select');
    const width = popups()[0].querySelector('[data-cp-section="border"] .dmike-slider-row input[type="range"]');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    symbol.value = 'star';
    symbol.dispatchEvent(new Event('change'));
    width.value = '5';
    width.dispatchEvent(new Event('input'));
    assertEqual(s.symbol, 'circle');
    assertEqual(s.strokeWidth, 2);
    done(m);
  });

  test('after close the picker writes nothing', () => {
    const s = { color: 'rgba(255,0,0,1)', symbol: 'circle', stroke: 'rgba(0,0,255,1)', strokeWidth: 2 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const hex = popups()[0].querySelector('.dmike-chart-ed-cp-hex-input');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    assertEqual(popups().length, 0);
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    assertEqual(s.color, 'rgba(255,0,0,1)');
    done(m);
  });

  test('the marker section (boxplot outliers, contour points) has translated labels', () => {
    for (const texts of [de, en]) {
      const asked = [];
      const t = (key) => { asked.push(key); return key; };
      edMarkerSection('Marker', {
        getSymbol: () => 'circle', getSize: () => 8, getColor: () => 'red', getStroke: () => 'blue', getStrokeWidth: () => 1,
      }, t);
      const lookup = (key) => key.split('.').reduce((o, k) => o?.[k], texts.chart.editor.marker);
      assertEqual(asked.filter((key) => typeof lookup(key) !== 'string').join(), '');
    }
  });

  test('a series whose border colour cannot be set offers no border colour', () => {
    const of = (Type, self) => Type.prototype._getSeriesDescriptors.call(self);
    const [vari] = of(MultiVariChart, { config: { seriesLevels: ['A'] } });
    const [gage] = of(GageRunChart, { config: { operators: ['A'] } });
    assertEqual(typeof vari.getStroke, 'undefined');
    assertEqual(typeof gage.getStroke, 'undefined');
  });

  test('the fit line of a probability plot has one colour', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const chart = new ProbabilityPlot(host, { series: [{ name: 'A', values: [1, 2, 3, 4, 5] }] }, { language: 'de' });
    chart.render();
    const fit = chart._getSeriesDescriptors().at(-1);
    assertEqual(typeof fit.getSymbol, 'undefined', 'the fit line, not the markers');
    assertEqual(typeof fit.getStroke, 'undefined');
    chart.destroy();
    host.remove();
  });
});
