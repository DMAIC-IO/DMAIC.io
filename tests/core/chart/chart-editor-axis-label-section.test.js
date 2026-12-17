/**
 * D.Mike — chart editor: the axis label section. Per axis one row — the label
 * ("X axis" / "Y axis"), the title input and an eye at its end that shows or
 * hides the axis title — plus, in front of the input, a text style swatch
 * whose colour picker also holds that axis' title font size.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import * as chartEditor from '../../../js/core/chart/chart-editor.js';
import { edAxisLabelSection, edAxisTickSection } from '../../../js/core/chart/chart-editor.js';
import ChartBase from '../../../js/core/chart/chart-base.js';
import { openColorPicker } from '../../../js/core/color-picker.js';

const t = (k) => k;
const eye = (sec, key) => sec.querySelector(`button[data-key="${key}"]`);

suite('chart editor — axis label section', () => {
  test('one row per axis: swatch, label, input, eye at the end; no checkboxes', () => {
    const sec = edAxisLabelSection({ xLabel: 'A', yLabel: 'B' }, () => {}, t);
    assertEqual(sec.querySelector('input[type="checkbox"]'), null);
    for (const [axis, label] of [['x', 'xLabelText'], ['y', 'yLabelText']]) {
      const inp = sec.querySelector(`input[data-key="${axis}Label"]`);
      const row = inp.closest('.dmike-chart-ed-inline-row');
      assertEqual(row.querySelector('label').textContent, label);
      assertEqual(row.lastElementChild, eye(sec, `show${axis.toUpperCase()}Label`));
    }
  });

  test('the eye shows the state and names its axis for screen readers', () => {
    const sec = edAxisLabelSection({ showXLabel: false }, () => {}, t);
    assertEqual(eye(sec, 'showXLabel').getAttribute('aria-pressed'), 'false');
    assertEqual(eye(sec, 'showYLabel').getAttribute('aria-pressed'), 'true');
    assertEqual(eye(sec, 'showXLabel').getAttribute('aria-label'), 'showXLabel');
    assertEqual(eye(sec, 'showYLabel').getAttribute('aria-label'), 'showYLabel');
  });

  test('clicking the eye toggles the flag, reports the edit and updates', () => {
    const cfg = {};
    const edits = [];
    let updates = 0;
    const sec = edAxisLabelSection(cfg, () => { updates++; }, t, (k, v) => edits.push([k, v]));
    eye(sec, 'showYLabel').click();
    assertEqual(cfg.showYLabel, false);
    assertEqual(eye(sec, 'showYLabel').getAttribute('aria-pressed'), 'false');
    eye(sec, 'showYLabel').click();
    assertEqual(cfg.showYLabel, true);
    assertDeepEqual(edits, [['showYLabel', false], ['showYLabel', true]]);
    assertEqual(updates, 2);
  });

  test('each row starts with a text style swatch: theme colour and "A" until a colour is set', () => {
    const sec = edAxisLabelSection({ yLabelColor: 'rgba(200,0,0,1)' }, () => {}, t, null, {}, { fontSize: true });
    for (const axis of ['x', 'y']) {
      const row = sec.querySelector(`input[data-key="${axis}Label"]`).closest('.dmike-chart-ed-inline-row');
      const sw = row.firstElementChild;
      assertTrue(sw.classList.contains('dmike-chart-ed-text-swatch'), sw.className);
      assertEqual(sw.dataset.key, `${axis}LabelStyle`);
      assertEqual(sw.textContent, 'A');
      assertEqual(sw.getAttribute('aria-label'), `${axis}LabelStyle`);
    }
    assertEqual(sec.querySelector('[data-key="xLabelStyle"]').style.getPropertyValue('--text-swatch-color'), 'var(--color-text-primary)');
    assertEqual(sec.querySelector('[data-key="yLabelStyle"]').style.getPropertyValue('--text-swatch-color'), 'rgba(200,0,0,1)');
    assertEqual(sec.querySelectorAll('.dmike-slider-row').length, 0, 'no section slider any more');
  });

  test('the swatch opens the colour picker with the font size slider of its axis', () => {
    const cfg = { labelSize: 14 };
    let changes = 0;
    const calls = [];
    const fakePicker = (e, color, onChange, opts) => { calls.push({ color, opts }); return { close() {} }; };
    const sec = edAxisLabelSection(cfg, () => { changes++; }, t, null, {}, { fontSize: true, openColorPicker: fakePicker });
    sec.querySelector('[data-key="yLabelStyle"]').click();
    assertEqual(calls.length, 1);
    const { opts } = calls[0];
    assertDeepEqual(opts.slider.label, { text: 'labelFontSize', help: 'chart.editor.help.axisTitleFontSize' });
    assertEqual(opts.slider.value, 14, 'falls back to the shared labelSize');
    opts.slider.onInput(20);
    assertEqual(cfg.yLabelSize, 20);
    assertEqual(cfg.xLabelSize, undefined);
    assertEqual(cfg.labelSize, 14);
    assertEqual(changes, 1);
  });

  test('a colour picked in the picker writes the axis colour and tints the swatch', () => {
    const cfg = {};
    let pick;
    const fakePicker = (e, color, onChange) => { pick = onChange; return { close() {} }; };
    const sec = edAxisLabelSection(cfg, () => {}, t, null, {}, { fontSize: true, openColorPicker: fakePicker });
    const sw = sec.querySelector('[data-key="xLabelStyle"]');
    sw.click();
    pick('rgba(0,0,255,1)');
    assertEqual(cfg.xLabelColor, 'rgba(0,0,255,1)');
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'rgba(0,0,255,1)');
  });

  test('"Automatic" in the picker drops the axis colour and size and repaints the swatch', () => {
    const cfg = { xLabelColor: 'rgba(0,0,255,1)', xLabelSize: 20, yLabelSize: 18, labelSize: 13 };
    let changes = 0;
    let opts;
    const fakePicker = (e, color, onChange, o) => { opts = o; return { close() {} }; };
    const sec = edAxisLabelSection(cfg, () => { changes++; }, t, null, {}, { fontSize: true, openColorPicker: fakePicker });
    const sw = sec.querySelector('[data-key="xLabelStyle"]');
    sw.click();
    assertEqual(opts.auto.label, 'autoColor');
    opts.auto.onClick();
    assertEqual('xLabelColor' in cfg, false);
    assertEqual('xLabelSize' in cfg, false);
    assertEqual(cfg.yLabelSize, 18, 'the other axis keeps its size');
    assertEqual(cfg.labelSize, 13, 'the shared size stays');
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'var(--color-text-primary)');
    assertEqual(changes, 1);
  });

  test('the real picker: "Automatic" runs its callback and closes', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    let clicked = 0;
    openColorPicker({ target: btn }, 'rgba(0,0,0,1)', () => {}, {
      auto: { label: 'Automatisch', onClick: () => { clicked++; } },
    });
    const auto = document.querySelector('.dmike-chart-ed-cp-popup [data-cp-auto]');
    assertEqual(auto.textContent, 'Automatisch');
    auto.click();
    assertEqual(clicked, 1);
    assertEqual(document.querySelector('.dmike-chart-ed-cp-popup'), null);
    btn.remove();
  });

  test('the real colour picker shows the extra slider and reports its value', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    let got = null;
    const picker = openColorPicker({ target: btn }, 'rgba(0,0,0,1)', () => {}, {
      slider: { label: 'Größe', value: 12, min: 6, max: 30, onInput: (v) => { got = v; } },
    });
    const row = document.querySelector('.dmike-chart-ed-cp-popup [data-cp-slider]');
    assertTrue(!!row, 'extra slider row');
    assertEqual(row.querySelector('span').textContent, 'Größe');
    const inp = row.querySelector('input[type="range"]');
    assertEqual(inp.value, '12');
    inp.value = '18';
    inp.dispatchEvent(new Event('input'));
    assertEqual(got, 18);
    assertEqual(row.querySelector('.dmike-chart-ed-cp-val').textContent, '18');
    picker.close();
    btn.remove();
    assertEqual(document.querySelector('.dmike-chart-ed-cp-popup'), null);
  });

  test('ChartBase draws each axis title in its own colour and size', () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '400px';
    document.body.appendChild(host);
    class Plain extends ChartBase {
      _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
      _getLegendItems() { return []; }
    }
    const chart = new Plain(host, {
      xLabel: 'XT', yLabel: 'YT', labelSize: 13, xLabelColor: 'rgba(0,128,0,1)', yLabelSize: 21,
    }, { language: 'de' });
    chart.render();
    const text = (s) => [...host.querySelectorAll('svg text')].find(el => el.textContent === s);
    assertEqual(text('XT').getAttribute('font-size'), '13px');
    assertEqual(text('XT').getAttribute('fill'), 'rgba(0,128,0,1)');
    assertEqual(text('YT').getAttribute('font-size'), '21px');
    assertTrue(text('YT').getAttribute('fill') !== 'rgba(0,128,0,1)');
    for (const k of ['xLabelColor', 'yLabelColor', 'xLabelSize', 'yLabelSize']) {
      assertTrue(ChartBase.editorKeys.includes(k), k);
    }
    chart.destroy();
    host.remove();
  });

  test('there is no separate font size section any more', () => {
    assertEqual(chartEditor.edFontSizeSection, undefined);
  });

  test('with fontSize the tick section ends with the tick label style row', () => {
    const cfg = {};
    let changes = 0;
    let opts;
    const fakePicker = (e, color, onChange, o) => { opts = o; return { close() {} }; };
    const sec = edAxisTickSection(cfg, () => { changes++; }, t, null, { fontSize: true, openColorPicker: fakePicker });
    assertEqual(sec.querySelectorAll('.dmike-slider-row').length, 0, 'no section slider');
    const row = sec.lastElementChild;
    assertTrue(row.matches('[data-ed-tick-style]'), row.outerHTML);
    const sw = row.firstElementChild;
    assertTrue(sw.classList.contains('dmike-chart-ed-text-swatch'), sw.className);
    assertEqual(sw.dataset.key, 'tickStyle');
    assertEqual(sw.getAttribute('aria-label'), 'tickStyle');
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'var(--color-text-secondary)');
    assertEqual(row.querySelector('label').textContent, 'tickLabels');
    sw.click();
    assertDeepEqual(opts.slider.label, { text: 'tickFontSize', help: 'chart.editor.help.tickFontSize' });
    assertEqual(opts.slider.value, 11);
    assertEqual(`${opts.slider.min}-${opts.slider.max}`, '6-30');
    opts.slider.onInput(14);
    assertEqual(cfg.tickSize, 14);
    assertEqual(changes, 1);
  });

  test('the tick style picker writes tickColor; "Automatic" drops colour and size', () => {
    const cfg = { tickSize: 15 };
    let opts; let pick;
    const fakePicker = (e, color, onChange, o) => { pick = onChange; opts = o; return { close() {} }; };
    const sec = edAxisTickSection(cfg, () => {}, t, null, { fontSize: true, openColorPicker: fakePicker });
    const sw = sec.querySelector('[data-key="tickStyle"]');
    sw.click();
    pick('rgba(0,0,255,1)');
    assertEqual(cfg.tickColor, 'rgba(0,0,255,1)');
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'rgba(0,0,255,1)');
    opts.auto.onClick();
    assertEqual('tickColor' in cfg, false);
    assertEqual('tickSize' in cfg, false);
    assertEqual(sw.style.getPropertyValue('--text-swatch-color'), 'var(--color-text-secondary)');
  });

  test('ChartBase draws tick labels in tickColor, tick marks keep the axis colour', () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '400px';
    document.body.appendChild(host);
    class Plain extends ChartBase {
      _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
      _getLegendItems() { return []; }
    }
    const chart = new Plain(host, { tickColor: 'rgba(0,128,0,1)', tickSize: 13 }, { language: 'de' });
    chart.render();
    const labels = [...host.querySelectorAll('svg text.tick-label')];
    assertTrue(labels.length > 0, 'tick labels');
    assertTrue(labels.every(el => el.getAttribute('fill') === 'rgba(0,128,0,1)'), 'label colour');
    assertTrue(labels.every(el => el.getAttribute('font-size') === '13px'), 'label size');
    assertTrue(ChartBase.editorKeys.includes('tickColor'), 'tickColor in editorKeys');
    chart.destroy();
    host.remove();
  });

  test('the tick section has one subsection per axis with short labels', () => {
    const sec = edAxisTickSection({}, () => {}, t);
    const subs = [...sec.querySelectorAll('.dmike-chart-ed-subsection')];
    assertDeepEqual(subs.map(s => s.dataset.axis), ['x', 'y']);
    assertDeepEqual(subs.map(s => s.querySelector('.dmike-chart-ed-subsection-title').textContent), ['xAxis', 'yAxis']);
    for (const [s, ax] of [[subs[0], 'X'], [subs[1], 'Y']]) {
      const checks = [...s.querySelectorAll('label.dmike-chart-ed-check')];
      assertDeepEqual(checks.map(l => l.textContent), ['ticks', 'gridLines']);
      assertDeepEqual(checks.map(l => l.querySelector('input').dataset.key), [`show${ax}Ticks`, `show${ax}Grid`]);
      assertDeepEqual(checks.map(l => l.querySelector('input').getAttribute('aria-label')), [`show${ax}Ticks`, `show${ax}Grid`]);
    }
  });

  test('a categorical axis drops its subsection', () => {
    const sec = edAxisTickSection({ categoricalX: true }, () => {}, t);
    assertDeepEqual([...sec.querySelectorAll('.dmike-chart-ed-subsection')].map(s => s.dataset.axis), ['y']);
  });

  test('two categorical axes keep the tick section for the font size alone', () => {
    const cfg = { categoricalX: true, categoricalY: true };
    assertEqual(edAxisTickSection(cfg, () => {}, t), null);
    const sec = edAxisTickSection(cfg, () => {}, t, null, { fontSize: true });
    assertEqual(sec.querySelector('input[type="checkbox"]'), null);
    assertTrue(!!sec.querySelector('[data-key="tickStyle"]'), 'tick style swatch');
  });

  test('the axis format rows sit in the subsection of their axis, without an axis prefix', () => {
    const caps = {
      log: { x: true, y: false }, format: { x: true, y: true },
      hint: { x: { skipped: 0, positive: 3 }, y: null }, tickFormat: { x: false, y: false },
    };
    const sec = edAxisTickSection({}, () => {}, t, null, { format: { caps, onChange: () => {} } });
    const sub = (a) => sec.querySelector(`.dmike-chart-ed-subsection[data-axis="${a}"]`);
    const keys = (a) => [...sub(a).querySelectorAll('[data-axis-format]')].map(el => el.dataset.axisFormat);
    assertDeepEqual(keys('x'), ['xScale', 'xDec', 'xExp']);
    assertDeepEqual(keys('y'), ['yDec', 'yExp']);
    assertTrue(!!sub('x').querySelector('[data-axis-format-hint="x"]'), 'log hint in the x subsection');
    const labels = [...sub('x').querySelectorAll('.dmike-chart-ed-inline-row > label')].map(l => l.textContent);
    assertDeepEqual(labels, ['scaleType', 'decimals', 'exponent']);
  });

  test('ticks/grid and decimals/exponent sit side by side in one row each', () => {
    const caps = { log: { x: false, y: false }, format: { x: true, y: true }, hint: {}, tickFormat: {} };
    const sec = edAxisTickSection({}, () => {}, t, null, { format: { caps, onChange: () => {} } });
    for (const a of ['x', 'y']) {
      const A = a.toUpperCase();
      const pair = (sel) => sec.querySelector(sel).closest('.dmike-chart-ed-pair-row');
      const checks = pair(`input[data-key="show${A}Ticks"]`);
      assertTrue(!!checks, `${a} check pair`);
      assertEqual(checks, pair(`input[data-key="show${A}Grid"]`));
      const nums = pair(`[data-axis-format="${a}Dec"]`);
      assertTrue(!!nums, `${a} number pair`);
      assertEqual(nums, pair(`[data-axis-format="${a}Exp"]`));
      assertTrue(checks !== nums, 'separate rows');
    }
  });

  test('a rule separates the axis subsections from the tick label style', () => {
    const sec = edAxisTickSection({}, () => {}, t, null, { fontSize: true });
    const hr = sec.querySelector(':scope > hr.dmike-chart-ed-divider');
    assertTrue(!!hr, 'divider');
    assertTrue(hr.nextElementSibling.matches('[data-ed-tick-style]'), 'style row after the divider');
    assertTrue(!!hr.previousElementSibling.matches('.dmike-chart-ed-subsection'), 'subsection before');
    const alone = edAxisTickSection({ categoricalX: true, categoricalY: true }, () => {}, t, null, { fontSize: true });
    assertEqual(alone.querySelector('hr'), null);
  });

  test('the axis range sits in the subsection of its axis, min and max side by side', () => {
    let calls = 0;
    const cfg = {};
    const sec = edAxisTickSection(cfg, () => {}, t, null, { range: { axes: { x: true, y: false }, onChange: () => calls++ } });
    const sub = (a) => sec.querySelector(`.dmike-chart-ed-subsection[data-axis="${a}"]`);
    const lo = sub('x').querySelector('input[data-axis-range="xMin"]');
    const hi = sub('x').querySelector('input[data-axis-range="xMax"]');
    assertTrue(!!lo && !!hi, 'x range inputs in the x subsection');
    assertEqual(lo.closest('.dmike-chart-ed-pair-row'), hi.closest('.dmike-chart-ed-pair-row'));
    assertTrue(!!lo.closest('.dmike-chart-ed-pair-row'), 'pair row');
    const labels = [...lo.closest('.dmike-chart-ed-pair-row').querySelectorAll('label')].map(l => l.textContent);
    assertDeepEqual(labels, ['rangeMin', 'rangeMax']);
    assertEqual(lo.getAttribute('aria-label'), 'xMin');
    assertEqual(sub('y').querySelector('[data-axis-range]'), null);
    lo.value = '2';
    lo.dispatchEvent(new Event('change'));
    assertDeepEqual(cfg.axisRange, { xMin: 2 });
    assertEqual(calls, 1);
  });

  test('ChartBase has no separate axis range section', () => {
    class Plain extends ChartBase { _getDataExtent() { return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }; } }
    const host = document.createElement('div');
    host.style.width = '700px'; host.style.height = '400px';
    document.body.appendChild(host);
    const chart = new Plain(host, {}, { language: 'de' });
    chart.render();
    chart._editorOpen = true;
    chart._buildEditor();
    const fields = [...chart._editorInner.querySelectorAll('[data-axis-range]')];
    assertEqual(fields.length, 6); // min, max, step per axis
    assertTrue(fields.every(el => el.closest('[data-ed-section="axisTicks"]')), 'all inside the tick section');
    assertEqual(chartEditor.edAxisRangeSection, undefined);
    chart.destroy(); host.remove();
  });

  test('a format edit calls the format callback', () => {
    const caps = { log: { x: false, y: false }, format: { x: false, y: true }, hint: {}, tickFormat: {} };
    const cfg = {};
    let calls = 0;
    const sec = edAxisTickSection(cfg, () => {}, t, null, { format: { caps, onChange: () => calls++ } });
    const inp = sec.querySelector('[data-axis-format="yExp"]');
    inp.value = '3';
    inp.dispatchEvent(new Event('change'));
    assertDeepEqual(cfg.axisFormat, { yExp: 3 });
    assertEqual(calls, 1);
  });

  test('ChartBase has no separate axis format section', () => {
    class Plain extends ChartBase { _getDataExtent() { return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }; } }
    const host = document.createElement('div');
    host.style.width = '700px'; host.style.height = '400px';
    document.body.appendChild(host);
    const chart = new Plain(host, {}, { language: 'de' });
    chart.render();
    chart._editorOpen = true;
    chart._buildEditor();
    const fields = [...chart._editorInner.querySelectorAll('[data-axis-format]')];
    assertTrue(fields.length > 0, 'format fields present');
    assertTrue(fields.every(el => el.closest('[data-ed-section="axisTicks"]')), 'all inside the tick section');
    assertEqual(chartEditor.edAxisFormatSection, undefined);
    chart.destroy(); host.remove();
  });

  test('ChartBase puts the axis title size into the axis label section', () => {
    class Plain extends ChartBase { _getDataExtent() { return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }; } }
    const host = document.createElement('div');
    host.style.width = '700px'; host.style.height = '400px';
    document.body.appendChild(host);
    const chart = new Plain(host, { xLabel: 'A' }, { language: 'de' });
    chart.render();
    chart._editorOpen = true;
    chart._buildEditor();
    const sec = chart._editorInner.querySelector('[data-ed-section="axisLabels"]');
    assertTrue(!!sec, 'axis label section present');
    assertTrue(!!sec.querySelector('[data-key="xLabelStyle"]'), 'style swatch inside');
    const ticks = chart._editorInner.querySelector('[data-ed-section="axisTicks"]');
    assertTrue(!!ticks?.querySelector('[data-key="tickStyle"]'), 'tick style swatch in the tick section');
    const titles = [...chart._editorInner.querySelectorAll('.dmike-chart-ed-section-title')].map(el => el.textContent);
    assertTrue(!titles.includes('fontSizes'), titles.join(','));
    chart.destroy(); host.remove();
  });
});
