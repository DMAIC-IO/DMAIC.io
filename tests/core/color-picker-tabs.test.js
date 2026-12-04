/**
 * D.Mike — colour picker with tabs and sections (`opts.tabs`): every colour
 * has its own channels, the tabs only switch the visible panel.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import { openColorPicker, toRGBA } from '../../js/core/color-picker.js';

/** Open a picker with the given tabs on a throwaway swatch. */
function open(tabs) {
  const swatch = document.createElement('button');
  document.body.appendChild(swatch);
  const picker = openColorPicker({ target: swatch }, '', () => {}, { tabs });
  return { picker, popup: picker.popup, done: () => { picker.close(); swatch.remove(); } };
}

/** A colour with a getter and a setter that records its calls. */
function colorOf(value) {
  const c = { value, calls: [] };
  return Object.assign(c, {
    get: () => c.value,
    set: (v) => { c.value = v; c.calls.push(v); },
  });
}

const tab = (key, sections) => ({ key, label: key.toUpperCase(), sections });
const section = (popup, key) => popup.querySelector(`[data-cp-section="${key}"]`);
const hexOf = (el) => el.querySelector('.dmike-chart-ed-cp-hex-input');
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

suite('colour picker — tabs and sections', () => {
  test('a tab shows its own panel only', () => {
    const p = open([
      tab('a', [{ key: 'one', color: colorOf('rgba(1,2,3,1)') }]),
      tab('b', [{ key: 'two', color: colorOf('rgba(4,5,6,1)') }]),
    ]);
    const shown = () => [...p.popup.querySelectorAll('[role="tabpanel"]')].filter((el) => !el.hidden).map((el) => el.dataset.cpPanel);
    const selected = () => [...p.popup.querySelectorAll('[role="tab"]')].map((el) => el.getAttribute('aria-selected'));
    assertDeepEqual(shown(), ['a']);
    assertDeepEqual(selected(), ['true', 'false']);
    p.popup.querySelector('[data-cp-tab="b"]').click();
    assertDeepEqual(shown(), ['b']);
    assertDeepEqual(selected(), ['false', 'true']);
    assertEqual(p.picker.activeTab(), 'b');
    p.picker.selectTab('a');
    assertDeepEqual(shown(), ['a']);
    p.done();
  });

  test('the arrow key moves the focus to the next tab', () => {
    const p = open([tab('a', []), tab('b', [])]);
    const first = p.popup.querySelector('[data-cp-tab="a"]');
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assertEqual(document.activeElement.dataset.cpTab, 'b');
    p.done();
  });

  test('a single tab has no tab bar', () => {
    const p = open([tab('a', [{ key: 'one', color: colorOf('rgba(1,2,3,1)') }])]);
    assertEqual(p.popup.querySelector('[role="tablist"]'), null);
    assertTrue(!!section(p.popup, 'one'));
    p.done();
  });

  test('a section writes its own colour only', () => {
    const fill = colorOf('rgba(255,0,0,1)');
    const stroke = colorOf('rgba(0,0,255,1)');
    const p = open([tab('a', [{ key: 'fill', title: 'Fill', color: fill }, { key: 'stroke', title: 'Border', color: stroke }])]);
    assertEqual(hexOf(section(p.popup, 'stroke')).value, '0000ffff');
    type(hexOf(section(p.popup, 'stroke')), '00ff00');
    assertDeepEqual(stroke.calls, ['rgba(0,255,0,1.00)']);
    assertDeepEqual(fill.calls, []);
    p.done();
  });

  test('a colour that follows another one is refreshed after its change', () => {
    const fill = colorOf('rgba(255,0,0,1)');
    const p = open([tab('a', [{ key: 'fill', color: fill }]), tab('b', [{ key: 'line', color: { get: () => fill.value, set: () => {} } }])]);
    type(hexOf(section(p.popup, 'fill')), '00ff00');
    assertEqual(hexOf(section(p.popup, 'line')).value, '00ff00ff');
    p.done();
  });

  test('a dragged channel keeps its value, even when the setter stores nothing', () => {
    const p = open([tab('a', [{ key: 'fill', color: { get: () => 'rgba(10,20,30,1)', set: () => {} } }])]);
    const red = section(p.popup, 'fill').querySelector('.dmike-chart-ed-cp-r');
    type(red, '200');
    assertEqual(red.value, '200');
    assertEqual(hexOf(section(p.popup, 'fill')).value, 'c8141eff');
    p.done();
  });

  test('toRGBA reads hex colours and custom properties', () => {
    const blue = { r: 76, g: 111, b: 165, a: 1 };
    assertDeepEqual(toRGBA('#4c6fa5'), blue);
    document.documentElement.style.setProperty('--cp-test', '#4c6fa5');
    assertDeepEqual(toRGBA('var(--cp-test)'), blue);
    document.documentElement.style.removeProperty('--cp-test');
    assertDeepEqual(toRGBA('rgba(1, 2, 3, 0.5)'), { r: 1, g: 2, b: 3, a: 0.5 });
  });

  test('the plain picker shows a hex colour in its channels', () => {
    const swatch = document.createElement('button');
    document.body.appendChild(swatch);
    const picker = openColorPicker({ target: swatch }, '#4c6fa5', () => {});
    assertEqual(hexOf(picker.popup).value, '4c6fa5ff');
    picker.close();
    swatch.remove();
  });
});
