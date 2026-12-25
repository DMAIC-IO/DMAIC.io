/**
 * D.Mike — ChartBase: legend order (config.legendOrder) and its editor section.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

class TwoItems extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
  _getLegendItems() {
    return [{ type: 'rect', color: 'red', label: 'A' }, { type: 'rect', color: 'blue', label: 'B' }];
  }
}

function mount(cfg = {}) {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const chart = new TwoItems(host, {
    refLines: [{ dir: 'h', value: 5, label: 'Limit', color: 'green' }],
    refAreas: [{ dir: 'y', min: 1, max: 2, label: 'Zone', color: 'gray' }],
    ...cfg,
  }, { language: 'de' });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  return { host, chart, inner: chart._editorInner };
}

const legendTexts = (m) => [...m.host.querySelectorAll('[data-legend-item]')].map(el => el.textContent);
const orderSection = (m) => m.inner.querySelector('[data-ed-section="legendOrder"]');
const rows = (m) => [...orderSection(m).querySelectorAll('.dmike-chart-ed-legend-row')];
const done = (m) => { m.chart.destroy(); m.host.remove(); };

suite('ChartBase — legend order', () => {
  test('legendOrder is an editor key (persisted per instance)', () => {
    assertTrue(ChartBase.editorKeys.includes('legendOrder'));
  });

  test('default order: chart items, then reference lines, then areas', () => {
    const m = mount();
    assertDeepEqual(legendTexts(m), ['A', 'B', 'Limit', 'Zone']);
    done(m);
  });

  test('config.legendOrder rearranges the legend across groups', () => {
    const m = mount({ legendOrder: ['a:Zone', 's:B', 'l:Limit', 's:A'] });
    assertDeepEqual(legendTexts(m), ['Zone', 'B', 'Limit', 'A']);
    done(m);
  });

  test('entries missing from legendOrder follow at the end in default order', () => {
    const m = mount({ legendOrder: ['l:Limit', 'gone'] });
    assertDeepEqual(legendTexts(m), ['Limit', 'A', 'B', 'Zone']);
    done(m);
  });

  test('two entries with the same label keep distinct keys', () => {
    const m = mount({ refLines: [{ dir: 'h', value: 1, label: 'L' }, { dir: 'h', value: 2, label: 'L' }], refAreas: [] });
    const keys = m.chart._legendEntries().map(e => e.key);
    assertEqual(new Set(keys).size, keys.length);
    done(m);
  });

  test('the editor lists every legend entry in the current order', () => {
    const m = mount({ legendOrder: ['l:Limit'] });
    assertDeepEqual(rows(m).map(r => r.textContent.trim()), ['Limit', 'A', 'B', 'Zone']);
    done(m);
  });

  test('the move-down button reorders, re-renders and notifies', () => {
    let calls = 0;
    const m = mount({ onEditorChange: () => { calls++; } });
    rows(m)[0].querySelector('[data-move="down"]').click();
    assertDeepEqual(m.chart.config.legendOrder, ['s:B', 's:A', 'l:Limit', 'a:Zone']);
    assertDeepEqual(legendTexts(m), ['B', 'A', 'Limit', 'Zone']);
    assertTrue(calls >= 1, 'onEditorChange ran');
    done(m);
  });

  test('the first row cannot move up, the last cannot move down', () => {
    const m = mount();
    const r = rows(m);
    assertTrue(r[0].querySelector('[data-move="up"]').disabled);
    assertTrue(r[r.length - 1].querySelector('[data-move="down"]').disabled);
    done(m);
  });

  const handles = (m) => rows(m).map((r) => r.querySelector('.dmike-chart-ed-legend-handle'));
  const press = (el, k, over = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...over }));
  const pointer = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
    button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y,
  }));
  const middle = (el) => { const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
  /** The rows need a layout: open the legend section and the panel around it. */
  const show = (m) => {
    m.inner.parentElement.classList.add('dmike-chart-editor--open');
    orderSection(m).closest('.dmike-chart-ed-section').classList.add('open');
  };
  const frames = () => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); });

  test('dragging the handle over another row moves the entry there, written once', () => {
    let calls = 0;
    const m = mount({ onEditorChange: () => { calls++; } });
    show(m);
    const handle = handles(m)[3];
    const [x, y] = middle(handle);
    const top = rows(m)[0].getBoundingClientRect();
    pointer(handle, 'pointerdown', x, y);
    pointer(handle, 'pointermove', x, y - 10);
    pointer(handle, 'pointermove', x, top.top + 1);
    assertTrue(rows(m)[0].classList.contains('is-drop-target'), 'target row marked');
    assertDeepEqual(legendTexts(m), ['A', 'B', 'Limit', 'Zone'], 'nothing written while dragging');
    pointer(handle, 'pointerup', x, top.top + 1);
    assertDeepEqual(legendTexts(m), ['Zone', 'A', 'B', 'Limit']);
    assertEqual(calls, 1);
    done(m);
  });

  test('keyboard: Space picks up, arrows move, Enter drops; the focus follows the entry', async () => {
    let calls = 0;
    const m = mount({ onEditorChange: () => { calls++; } });
    const handle = handles(m)[0];
    handle.focus();
    press(handle, ' ');
    press(handle, 'ArrowDown');
    press(handle, 'ArrowDown');
    assertEqual(calls, 0, 'no write before the drop');
    press(handle, 'Enter');
    assertEqual(calls, 1);
    assertDeepEqual(legendTexts(m), ['B', 'Limit', 'A', 'Zone']);
    await frames();
    assertEqual(document.activeElement, handles(m)[2]);
    done(m);
  });

  test('Alt+arrow moves one place, also twice in a row (the editor is rebuilt between)', async () => {
    const m = mount();
    handles(m)[0].focus();
    press(handles(m)[0], 'ArrowDown', { altKey: true });
    await frames();
    press(document.activeElement, 'ArrowDown', { altKey: true });
    assertDeepEqual(legendTexts(m), ['B', 'Limit', 'A', 'Zone']);
    done(m);
  });

  test('Escape cancels: nothing written, no row marked', () => {
    const m = mount();
    const handle = handles(m)[0];
    handle.focus();
    press(handle, ' ');
    press(handle, 'ArrowDown');
    press(handle, 'Escape');
    assertEqual(m.chart.config.legendOrder, undefined);
    assertEqual(m.inner.querySelector('.is-drop-target'), null);
    done(m);
  });

  test('a rebuild of the editor cancels a running move', () => {
    const m = mount();
    const handle = handles(m)[0];
    handle.focus();
    press(handle, ' ');
    press(handle, 'ArrowDown');
    m.chart.refreshEditor();
    assertEqual(m.chart.config.legendOrder, undefined);
    assertEqual(m.inner.querySelector('.is-drop-target'), null);
    done(m);
  });

  test('the handle is a named button', () => {
    const m = mount();
    const handle = handles(m)[1];
    assertEqual(handle.tagName, 'BUTTON');
    assertEqual(handle.getAttribute('aria-label'), 'legendReorder: B');
    done(m);
  });

  test('an unlabelled area shows the translated default, its key ignores the language', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const i18n = { t: (k) => (k === 'chart.editor.refAreaDefault' ? 'Area' : k) };
    const chart = new TwoItems(host, { refAreas: [{ dir: 'y', min: 1, max: 2, color: 'gray' }] }, { i18n, language: 'en' });
    const area = chart._legendEntries().find(e => e.type === 'rect' && e.key.startsWith('a:'));
    assertEqual(area.label, 'Area');
    assertEqual(area.key, 'a:');
    chart.destroy();
    host.remove();
  });

  test('a "legend" section holds the show-legend checkbox and the order list', () => {
    const m = mount();
    const sec = m.inner.querySelector('[data-ed-section="legend"]');
    assertTrue(!!sec, 'legend section present');
    assertEqual(sec.querySelector('.dmike-chart-ed-section-title').textContent, 'legend');
    assertTrue(!!sec.querySelector('input[data-key="showLegend"]'), 'checkbox inside the section');
    assertTrue(!!sec.querySelector('[data-ed-section="legendOrder"]'), 'order list inside the section');
    assertEqual(m.inner.querySelector(':scope > .dmike-chart-ed-check input[data-key="showLegend"]'), null);
    done(m);
  });

  test('the legend font size slider sits in the legend section and keeps the editor DOM', () => {
    const m = mount();
    const sec = m.inner.querySelector('[data-ed-section="legend"]');
    const inp = sec.querySelector('input[type="range"]');
    assertTrue(!!inp, 'slider in the legend section');
    inp.value = '16';
    inp.dispatchEvent(new Event('input'));
    assertEqual(m.chart.config.legendSize, 16);
    assertEqual(m.inner.querySelector('[data-ed-section="legend"]'), sec, 'no rebuild while dragging');
    done(m);
  });

  test('hiding the legend keeps the section but drops the order list', () => {
    const m = mount();
    const cb = m.inner.querySelector('input[data-key="showLegend"]');
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    const sec = m.inner.querySelector('[data-ed-section="legend"]');
    assertTrue(!!sec.querySelector('input[data-key="showLegend"]'));
    assertEqual(sec.querySelector('[data-ed-section="legendOrder"]'), null);
    done(m);
  });

  test('the order list has no caption, only the entry rows', () => {
    const m = mount();
    assertEqual(orderSection(m).querySelector('.dmike-chart-ed-subsection-title'), null);
    done(m);
  });

  test('a legend with a single entry still gets the order list', () => {
    class One extends TwoItems { _getLegendItems() { return [{ type: 'rect', color: 'red', label: 'A' }]; } }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const chart = new One(host, {}, { language: 'de' });
    chart.render();
    chart._editorOpen = true;
    chart._buildEditor();
    const sec = chart._editorInner.querySelector('[data-ed-section="legendOrder"]');
    assertTrue(!!sec, 'order list present');
    assertEqual(sec.querySelectorAll('.dmike-chart-ed-legend-row').length, 1);
    chart.destroy(); host.remove();
  });
});

suite('ChartBase — hide legend entries', () => {
  const eye = (row) => row.querySelector('[data-key="legendVisible"]');

  test('legendHidden is an editor key (persisted per instance)', () => {
    assertTrue(ChartBase.editorKeys.includes('legendHidden'));
  });

  test('every order row ends with an eye, pressed while the entry is shown', () => {
    const m = mount({ legendHidden: ['l:Limit'] });
    const r = rows(m);
    r.forEach(row => assertEqual(row.lastElementChild, eye(row)));
    assertDeepEqual(r.map(row => eye(row).getAttribute('aria-pressed')), ['true', 'true', 'false', 'true']);
    assertEqual(eye(r[0]).getAttribute('aria-label'), 'legendEntryVisible');
    done(m);
  });

  test('config.legendHidden drops the entry from the drawn legend only', () => {
    const m = mount({ legendHidden: ['s:B', 'a:Zone'] });
    assertDeepEqual(legendTexts(m), ['A', 'Limit']);
    assertEqual(m.chart._legendEntries().length, 4, 'editor still lists all entries');
    done(m);
  });

  test('clicking the eye hides the entry, clicking again shows it; edits are reported', () => {
    const edits = [];
    const m = mount();
    m.chart._onLabelEdit = (k, v) => edits.push([k, v]);
    eye(rows(m)[1]).click();
    assertDeepEqual(m.chart.config.legendHidden, ['s:B']);
    assertDeepEqual(legendTexts(m), ['A', 'Limit', 'Zone']);
    assertEqual(eye(rows(m)[1]).getAttribute('aria-pressed'), 'false');
    eye(rows(m)[1]).click();
    assertDeepEqual(m.chart.config.legendHidden, []);
    assertDeepEqual(legendTexts(m), ['A', 'B', 'Limit', 'Zone']);
    assertDeepEqual(edits, [['legendHidden', ['s:B']], ['legendHidden', []]]);
    done(m);
  });
});

suite('ChartBase — legend settings follow an edited entry', () => {
  class Named extends TwoItems {
    _getLegendItems() { return this.config.series.map((s) => ({ type: 'rect', color: s.color, label: s.name })); }
    _getSeriesDescriptors() {
      return this.config.series.map((s, index) => ({
        index, getName: () => s.name, setName: (v) => { s.name = v; }, getColor: () => s.color, setColor() {},
        isVisible: () => true, setVisible() {},
      }));
    }
  }
  function open(cfg) {
    const host = document.createElement('div');
    host.style.cssText = 'width:700px;height:400px';
    document.body.appendChild(host);
    const chart = new Named(host, { series: [{ name: 'A', color: 'red' }, { name: 'B', color: 'blue' }], ...cfg }, { language: 'en' });
    const edits = [];
    chart._onLabelEdit = (k, v) => edits.push([k, v]);
    chart.render();
    chart._editorOpen = true;
    chart._buildEditor();
    return { host, chart, inner: chart._editorInner, edits };
  }
  const change = (input, value) => { input.value = value; input.dispatchEvent(new Event('change')); };
  const names = (m) => m.inner.querySelectorAll('.dmike-chart-ed-series-header input');
  // The editor changes its reference lines in place; the next edit event follows.
  const edit = (m) => change(names(m)[0], 'A');

  test('renaming a series keeps its place and its hidden state', () => {
    const m = open({ refLines: [], legendOrder: ['s:B', 's:A'], legendHidden: ['s:A'] });
    change(names(m)[1], 'New');
    assertDeepEqual(m.chart.config.legendOrder, ['s:New', 's:A']);
    assertDeepEqual(legendTexts(m), ['New']);
    change(names(m)[0], 'Old');
    assertDeepEqual(m.chart.config.legendHidden, ['s:Old']);
    assertDeepEqual(m.edits, [['legendOrder', ['s:New', 's:A']], ['legendOrder', ['s:New', 's:Old']], ['legendHidden', ['s:Old']]]);
    done(m);
  });

  test('a new value of an unlabelled reference line keeps its place', () => {
    const m = open({ refLines: [{ dir: 'h', value: 5, label: '', color: 'green' }], legendOrder: ['l:Y=5', 's:B', 's:A'] });
    m.chart.config.refLines[0].value = 7;
    edit(m);
    assertDeepEqual(legendTexts(m), ['Y=7', 'B', 'A']);
    done(m);
  });

  test('deleting the first of two equal labels leaves the second in its place', () => {
    const line = (value) => ({ dir: 'h', value, label: 'L', color: 'green' });
    const m = open({ refLines: [line(1), line(2)], legendOrder: ['l:L#2', 's:A', 'l:L', 's:B'] });
    m.chart.config.refLines.splice(0, 1);
    edit(m);
    assertDeepEqual(m.chart.config.legendOrder, ['l:L', 's:A', 's:B']);
    done(m);
  });

  test('hiding a reference line keeps its place for later', () => {
    const m = open({ refLines: [{ dir: 'h', value: 5, label: 'L', color: 'green' }], legendOrder: ['l:L', 's:B', 's:A'] });
    m.chart.config.refLines[0].hidden = true;
    edit(m);
    assertDeepEqual(m.chart.config.legendOrder, ['l:L', 's:B', 's:A']);
    done(m);
  });

  test('without legend settings nothing is written', () => {
    const m = open({ refLines: [] });
    change(names(m)[0], 'New');
    assertDeepEqual(m.edits, []);
    done(m);
  });
});

suite('ChartBase — legend settings follow a change outside the editor', () => {
  class Series extends TwoItems {
    _getLegendItems() { return this.config.series.map((s) => ({ type: 'rect', color: 'red', label: s })); }
  }
  function show(cfg) {
    const host = document.createElement('div');
    host.style.cssText = 'width:700px;height:400px';
    document.body.appendChild(host);
    const chart = new Series(host, { series: ['A', 'B'], refLines: [{ dir: 'h', value: 5, label: 'Limit' }], refAreas: [], ...cfg }, { language: 'en' });
    const edits = [];
    chart._onLabelEdit = (k, v) => edits.push([k, v]);
    chart.render();
    return { host, chart, edits };
  }

  test('a series renamed by the module keeps its place', () => {
    const m = show({ legendOrder: ['s:A', 'l:Limit', 's:B'] });
    m.chart.update({ series: ['X', 'B'] });
    assertDeepEqual(legendTexts(m), ['X', 'Limit', 'B']);
    assertDeepEqual(m.edits, [], 'nothing is written');
    done(m);
  });

  test('a stored order from before the rename applies to a fresh chart', () => {
    const m = show({ series: ['X', 'B'], legendOrder: ['s:A', 'l:Limit', 's:B'] });
    assertDeepEqual(legendTexts(m), ['X', 'Limit', 'B']);
    done(m);
  });

  test('a hidden series stays hidden after the rename', () => {
    const m = show({ legendOrder: ['s:A', 's:B', 'l:Limit'], legendHidden: ['s:A'] });
    m.chart.update({ series: ['X', 'B'] });
    assertDeepEqual(legendTexts(m), ['B', 'Limit']);
    done(m);
  });

  test('two series renamed at once fall back to the end', () => {
    const m = show({ legendOrder: ['l:Limit', 's:A', 's:B'] });
    m.chart.update({ series: ['X', 'Y'] });
    assertDeepEqual(legendTexts(m), ['Limit', 'X', 'Y']);
    done(m);
  });

  test('a recalculated unlabelled module line keeps its place (stored in the old form)', () => {
    const m = show({ refLines: [], moduleRefLines: [{ dir: 'h', value: 5 }], legendOrder: ['l:Y=5', 's:B', 's:A'] });
    assertDeepEqual(legendTexts(m), ['Y=5', 'B', 'A']);
    m.chart.update({ moduleRefLines: [{ dir: 'h', value: 7 }] });
    assertDeepEqual(legendTexts(m), ['Y=7', 'B', 'A']);
    done(m);
  });

  test('two recalculated unlabelled lines keep their places', () => {
    const lines = (a, b) => [{ dir: 'h', value: a }, { dir: 'v', value: b }];
    const m = show({ refLines: [], moduleRefLines: lines(1, 2) });
    const keys = m.chart._legendEntries().map((e) => e.key);
    m.chart.update({ legendOrder: [keys[3], keys[0], keys[2], keys[1]] });
    assertDeepEqual(legendTexts(m), ['X=2', 'A', 'Y=1', 'B']);
    m.chart.update({ moduleRefLines: lines(3, 4) });
    assertDeepEqual(legendTexts(m), ['X=4', 'A', 'Y=3', 'B']);
    done(m);
  });

  test('the key of an unlabelled line does not hold its value', () => {
    const m = show({ refLines: [], moduleRefLines: [{ dir: 'h', value: 5 }] });
    assertEqual(m.chart._legendEntries()[2].key, 'l:Y=');
    done(m);
  });

  test('the eye of a renamed hidden series shows it again and drops the old key', () => {
    const m = show({ legendOrder: ['s:A', 's:B', 'l:Limit'], legendHidden: ['s:A'] });
    m.chart.update({ series: ['X', 'B'] });
    m.chart._editorOpen = true;
    m.chart._buildEditor();
    const r = [...m.chart._editorInner.querySelectorAll('[data-ed-section="legendOrder"] .dmike-chart-ed-legend-row')];
    const eye = r[0].querySelector('[data-key="legendVisible"]');
    assertEqual(eye.getAttribute('aria-pressed'), 'false');
    eye.click();
    assertDeepEqual(m.chart.config.legendHidden, []);
    assertDeepEqual(legendTexts(m), ['X', 'B', 'Limit']);
    done(m);
  });

  test('reordering in the editor stores the current keys', () => {
    const m = show({ legendOrder: ['s:A', 'l:Limit', 's:B'] });
    m.chart.update({ series: ['X', 'B'] });
    m.chart._editorOpen = true;
    m.chart._buildEditor();
    const r = [...m.chart._editorInner.querySelectorAll('[data-ed-section="legendOrder"] .dmike-chart-ed-legend-row')];
    r[2].querySelector('[data-move="up"]').click();
    assertDeepEqual(m.chart.config.legendOrder, ['s:X', 's:B', 'l:Limit']);
    done(m);
  });
});

suite('ChartBase — legend entries with a module-given key', () => {
  class Keyed extends TwoItems {
    _getLegendItems() { return this.config.series.map(([key, label]) => ({ type: 'rect', color: 'red', label, key })); }
  }
  function show(cfg) {
    const host = document.createElement('div');
    host.style.cssText = 'width:700px;height:400px';
    document.body.appendChild(host);
    const chart = new Keyed(host, { series: [['s:r1', 'A'], ['s:r2', 'B']], refLines: [], refAreas: [], ...cfg }, { language: 'en' });
    const edits = [];
    chart._onLabelEdit = (k, v) => edits.push([k, v]);
    chart.render();
    return { host, chart, edits };
  }
  const cooks = (label) => ({ dir: 'h', value: 0.1, label, key: 'l:cooks' });

  test('keyed entries are marked and list their label keys as legacy keys', () => {
    const m = show({ moduleRefLines: [cooks('4/n = 0.1'), { dir: 'h', value: 3, key: 'l:ucl' }], moduleRefAreas: [{ dir: 'y', min: 1, max: 2, label: 'Zone', key: 'a:zone' }] });
    const got = m.chart._legendEntries().map((e) => [e.key, e.keyed, e.legacyKeys]);
    assertDeepEqual(got, [
      ['s:r1', true, ['s:A']], ['s:r2', true, ['s:B']],
      ['l:cooks', true, ['l:4/n = 0.1']], ['l:ucl', true, ['l:Y=', 'l:Y=3']], ['a:zone', true, ['a:Zone']],
    ]);
    done(m);
  });

  test('a keyed series matches the label key an old project stored', () => {
    const m = show({ legendOrder: ['s:B', 's:A'], legendHidden: ['s:B'] });
    assertDeepEqual(legendTexts(m), ['A']);
    assertDeepEqual(m.chart._legendEntries().map((e) => e.storedKey), ['s:B', 's:A']);
    done(m);
  });

  test('a keyed series renamed by the module keeps its place by its key', () => {
    const m = show({ legendOrder: ['s:r2', 's:r1'] });
    m.chart.update({ series: [['s:r1', 'X'], ['s:r2', 'Y']] });
    assertDeepEqual(legendTexts(m), ['Y', 'X']);
    done(m);
  });

  test('a new keyed series does not inherit a stale stored key', () => {
    const m = show({ series: [['s:r1', 'A'], ['s:r3', 'C']], legendOrder: ['s:r2', 's:r1'], legendHidden: ['s:r2'] });
    assertDeepEqual(legendTexts(m), ['A', 'C']);
    done(m);
  });

  test('a keyed line keeps place and eye after its label changes', () => {
    const m = show({ moduleRefLines: [cooks('4/n = 0.1')], legendOrder: ['l:cooks', 's:r2', 's:r1'], legendHidden: ['l:cooks'] });
    assertDeepEqual(legendTexts(m), ['B', 'A']);
    m.chart.update({ moduleRefLines: [cooks('4/n = 0.2')], legendHidden: [] });
    assertDeepEqual(legendTexts(m), ['4/n = 0.2', 'B', 'A']);
    m.chart.update({ legendHidden: ['l:cooks'] });
    m.chart.update({ moduleRefLines: [cooks('4/n = 0.3')] });
    assertDeepEqual(legendTexts(m), ['B', 'A']);
    assertDeepEqual(m.edits, [], 'nothing is written');
    done(m);
  });

  test('an unlabelled keyed line still matches the old value key', () => {
    const m = show({ moduleRefLines: [{ dir: 'h', value: 3, key: 'l:ucl' }], legendOrder: ['l:Y=3', 's:r2', 's:r1'] });
    assertDeepEqual(legendTexts(m), ['Y=3', 'B', 'A']);
    done(m);
  });

  test('an unlabelled line without a key still matches the old value key', () => {
    const m = show({ moduleRefLines: [{ dir: 'h', value: 3 }], legendOrder: ['l:Y=3', 's:r2', 's:r1'] });
    assertDeepEqual(legendTexts(m), ['Y=3', 'B', 'A']);
    done(m);
  });

  test('the next editor edit replaces the old label key by the module key', () => {
    const m = show({ legendOrder: ['s:B', 's:A'], legendHidden: ['s:B'] });
    m.chart._followLegendKeys();
    assertDeepEqual(m.chart.config.legendOrder, ['s:r2', 's:r1']);
    assertDeepEqual(m.chart.config.legendHidden, ['s:r2']);
    done(m);
  });

  test('module data reordered with the same count does not swap stored keys', () => {
    const m = show({ legendOrder: ['s:r2', 's:r1'] });
    m.chart.update({ series: [['s:r2', 'B'], ['s:r1', 'A']] });
    m.chart._followLegendKeys();
    assertDeepEqual(m.chart.config.legendOrder, ['s:r2', 's:r1']);
    assertDeepEqual(legendTexts(m), ['B', 'A']);
    done(m);
  });

  test('a keyed area matches the label key an old project stored', () => {
    const m = show({ moduleRefAreas: [{ dir: 'y', min: 1, max: 2, label: 'Zone', key: 'a:zone' }], legendOrder: ['a:Zone', 's:r2', 's:r1'] });
    assertDeepEqual(legendTexts(m), ['Zone', 'B', 'A']);
    done(m);
  });

  test('an item may state its kind without a key: unkeyed, label key of that kind', () => {
    const m = show({ series: [['s:r1', 'A']] });
    m.chart._getLegendItems = () => [{ type: 'rect', color: 'red', label: 'Profit', kind: 'f' }];
    const [entry] = m.chart._legendEntries();
    assertDeepEqual([entry.key, entry.keyed, entry.legacyKeys, entry.source], ['f:Profit', undefined, undefined, '0/1']);
    done(m);
  });
});
