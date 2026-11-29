/**
 * D.Mike — chart editor: the series swatch is a style picker. It shows the
 * fill colour framed by the series border, and opens the colour picker with
 * every style row of the series (symbol, size, border width, chart-type
 * rows). The border colour is a colour target of the same picker, no nested
 * picker. Non-style rows stay in the detail box below the header.
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';
import { paintSeriesSwatch } from '../../../js/core/chart/chart-editor.js';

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
  _seriesStyleRows() {
    const el = document.createElement('div');
    el.dataset.typeStyle = '';
    return [el];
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
    const content = popups()[0].querySelector('[data-cp-content]');
    assertTrue(!!content, 'picker content');
    assertEqual(content.querySelector('select').value, 'square');
    assertEqual(content.querySelector('.dmike-chart-ed-color-pair'), null);
    assertTrue(!!popups()[0].querySelector('[data-cp-target="stroke"]'), 'border colour target');
    assertEqual(content.querySelectorAll('input[type="range"]').length, 1);
    assertTrue(!!content.querySelector('[data-type-style]'), 'chart-type style row last');
    done(m);
  });

  test('changing the border width in the picker repaints the swatch frame', () => {
    const s = { color: 'red', symbol: 'circle', stroke: 'rgba(0,0,0,1)', strokeWidth: 1 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const range = popups()[0].querySelector('[data-cp-content] input[type="range"]');
    range.value = '3';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    assertEqual(s.strokeWidth, 3);
    assertEqual(swatchOf(m).style.borderWidth, '3px');
    done(m);
  });

  test('the target bar switches the channels to the border colour and writes stroke', () => {
    const s = { color: 'rgba(255,0,0,1)', symbol: 'circle', stroke: 'rgba(0,0,255,1)', strokeWidth: 2 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const popup = popups()[0];
    const main = popup.querySelector('[data-cp-target="main"]');
    const stroke = popup.querySelector('[data-cp-target="stroke"]');
    assertEqual(main.getAttribute('aria-pressed'), 'true');
    stroke.click();
    assertEqual(stroke.getAttribute('aria-pressed'), 'true');
    assertEqual(main.getAttribute('aria-pressed'), 'false');
    const hex = popup.querySelector('.dmike-chart-ed-cp-hex-input');
    assertEqual(hex.value.slice(0, 6).toLowerCase(), '0000ff');
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    assertTrue(s.stroke.includes('255'), `stroke written (${s.stroke})`);
    assertEqual(s.color, 'rgba(255,0,0,1)');
    assertEqual(swatchOf(m).style.borderColor, 'rgb(0, 255, 0)');
    assertEqual(popups().length, 1);
    done(m);
  });

  test('refreshEditor (module replot) reopens the picker on the same series, target and focus', () => {
    const s = { color: 'rgba(255,0,0,1)', symbol: 'circle', stroke: 'rgba(0,0,255,1)', strokeWidth: 2 };
    const m = mount(s);
    swatchOf(m).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    popups()[0].querySelector('[data-cp-target="stroke"]').click();
    popups()[0].querySelector('.dmike-chart-ed-cp-hex-input').focus();
    m.chart.refreshEditor();
    assertEqual(popups().length, 1);
    const popup = popups()[0];
    assertEqual(popup.querySelector('[data-cp-target="stroke"]').getAttribute('aria-pressed'), 'true');
    const hex = popup.querySelector('.dmike-chart-ed-cp-hex-input');
    assertEqual(document.activeElement, hex);
    hex.value = '00ff00';
    hex.dispatchEvent(new Event('input'));
    assertTrue(s.stroke.includes('255'), `stroke written after refresh (${s.stroke})`);
    assertEqual(swatchOf(m).style.borderColor, 'rgb(0, 255, 0)');
    done(m);
    assertEqual(popups().length, 0);
  });

  test('refreshEditor without an open picker opens none', () => {
    const m = mount({ color: 'rgba(255,0,0,1)', symbol: 'circle' });
    m.chart.refreshEditor();
    assertEqual(popups().length, 0);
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
});
