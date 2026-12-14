/**
 * D.Mike — chart editor: the title section holds a text style swatch, the
 * title text and an eye toggle on its right (like the series rows). The
 * swatch's colour picker holds the title colour and, on request, the title
 * font size; there is no "show title" checkbox and no "title text" label.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import { edTitleSection } from '../../../js/core/chart/chart-editor.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

const t = (k) => k;

suite('chart editor — title section', () => {
  test('the title row holds the input and an eye toggle, no label, no checkbox', () => {
    const sec = edTitleSection({ title: 'T', showTitle: true }, () => {}, t);
    const row = sec.querySelector('.dmike-chart-ed-inline-row');
    const kids = [...row.children];
    assertEqual(kids.length, 3);
    assertEqual(kids[0].dataset.key, 'titleStyle');
    assertTrue(kids[0].classList.contains('dmike-chart-ed-text-swatch'), 'text style swatch');
    assertEqual(kids[0].textContent, 'A');
    assertEqual(kids[1].dataset.key, 'title');
    assertEqual(kids[1].value, 'T');
    assertEqual(kids[2].dataset.key, 'showTitle');
    assertTrue(kids[2].classList.contains('dmike-chart-ed-vis-toggle'), 'eye toggle');
    assertEqual(sec.querySelector('input[type="checkbox"]'), null);
    assertEqual(row.querySelector('label'), null);
  });

  test('the eye toggles showTitle and reports the edit', () => {
    const cfg = { title: 'T', showTitle: true };
    const edits = []; let updates = 0;
    const sec = edTitleSection(cfg, () => { updates++; }, t, (k, v) => edits.push([k, v]));
    const eye = sec.querySelector('[data-key="showTitle"]');
    assertEqual(eye.getAttribute('aria-pressed'), 'true');
    eye.click();
    assertEqual(cfg.showTitle, false);
    assertEqual(eye.getAttribute('aria-pressed'), 'false');
    eye.click();
    assertEqual(cfg.showTitle, true);
    assertEqual(JSON.stringify(edits), JSON.stringify([['showTitle', false], ['showTitle', true]]));
    assertEqual(updates, 2);
  });

  test('a hidden title starts with the eye released', () => {
    const sec = edTitleSection({ title: '', showTitle: false }, () => {}, t);
    assertEqual(sec.querySelector('[data-key="showTitle"]').getAttribute('aria-pressed'), 'false');
  });

  test('fontSize puts the title font size slider into the swatch picker', () => {
    const cfg = { title: '', showTitle: true, titleSize: 18 };
    let changes = 0;
    let opts;
    const fakePicker = (e, color, onChange, o) => { opts = o; return { close() {} }; };
    const sec = edTitleSection(cfg, () => { changes++; }, t, undefined, {}, { fontSize: true, openColorPicker: fakePicker });
    assertEqual(sec.querySelector('.dmike-slider-row'), null, 'no section slider');
    sec.querySelector('[data-key="titleStyle"]').click();
    assertDeepEqual(opts.slider.label, { text: 'titleFontSize', help: 'chart.editor.help.titleFontSize' });
    assertEqual(opts.slider.value, 18);
    opts.slider.onInput(22);
    assertEqual(cfg.titleSize, 22);
    assertEqual(changes, 1);
  });

  test('without a titleSize the picker slider starts at 15', () => {
    let opts;
    const fakePicker = (e, color, onChange, o) => { opts = o; return { close() {} }; };
    const sec = edTitleSection({}, () => {}, t, undefined, {}, { fontSize: true, openColorPicker: fakePicker });
    sec.querySelector('[data-key="titleStyle"]').click();
    assertEqual(opts.slider.value, 15);
  });

  test('without fontSize the picker has no slider (pie)', () => {
    let opts;
    const fakePicker = (e, color, onChange, o) => { opts = o; return { close() {} }; };
    const sec = edTitleSection({ title: '' }, () => {}, t, undefined, {}, { openColorPicker: fakePicker });
    assertEqual(sec.querySelector('input[type="range"]'), null);
    sec.querySelector('[data-key="titleStyle"]').click();
    assertEqual(opts.slider, undefined);
    assertEqual(opts.auto.label, 'autoColor');
  });

  test('a picked colour writes titleColor and tints the swatch', () => {
    const cfg = {};
    let pick;
    const fakePicker = (e, color, onChange) => { pick = onChange; return { close() {} }; };
    const sec = edTitleSection(cfg, () => {}, t, undefined, {}, { fontSize: true, openColorPicker: fakePicker });
    const sw = sec.querySelector('[data-key="titleStyle"]');
    sw.click();
    pick('rgba(0,0,255,1)');
    assertEqual(cfg.titleColor, 'rgba(0,0,255,1)');
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'rgba(0,0,255,1)');
  });

  test('"Automatic" drops titleColor and titleSize and repaints the swatch', () => {
    const cfg = { titleColor: 'rgba(0,0,255,1)', titleSize: 20 };
    let changes = 0;
    let opts;
    const fakePicker = (e, color, onChange, o) => { opts = o; return { close() {} }; };
    const sec = edTitleSection(cfg, () => { changes++; }, t, undefined, {}, { fontSize: true, openColorPicker: fakePicker });
    const sw = sec.querySelector('[data-key="titleStyle"]');
    sw.click();
    opts.auto.onClick();
    assertEqual('titleColor' in cfg, false);
    assertEqual('titleSize' in cfg, false);
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'var(--color-text-primary)');
    assertEqual(changes, 1);
  });

  test('ChartBase draws the title in titleColor, 15px without a titleSize', () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '400px';
    document.body.appendChild(host);
    class Plain extends ChartBase {
      _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
      _getLegendItems() { return []; }
    }
    const chart = new Plain(host, { title: 'TT', titleColor: 'rgba(0,128,0,1)' }, { language: 'de' });
    chart.render();
    const text = () => [...host.querySelectorAll('svg text')].find(el => el.textContent === 'TT');
    assertEqual(text().getAttribute('font-size'), '15px');
    assertEqual(text().getAttribute('fill'), 'rgba(0,128,0,1)');
    chart.update({ titleSize: 24 });
    assertEqual(text().getAttribute('font-size'), '24px');
    assertTrue(ChartBase.editorKeys.includes('titleColor'), 'titleColor in editorKeys');
    chart.destroy();
    host.remove();
  });
});
