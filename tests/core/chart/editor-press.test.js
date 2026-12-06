/**
 * D.Mike — chart editor: a press on an editor element ends the input of the
 * field focused before. The field's `change` fires between mousedown and
 * click, so an editor rebuild has to wait until the click has reached the
 * pressed element.
 */
import { suite, test, assertEqual, assertTrue } from '../../test-utils.js';
import ChartBase from '../../../js/core/chart/chart-base.js';

const flush = () => new Promise((r) => setTimeout(r, 0));
const mouse = (el, type, init = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, buttons: 1, ...init }));

class Plain extends ChartBase {
  _getDataExtent() { return { xMin: 0, xMax: 10, yMin: 0, yMax: 10 }; }
}

function mount() {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '400px';
  document.body.appendChild(host);
  const refLines = [{ dir: 'v', value: 1, label: 'L', color: 'red', dash: 'dash' }];
  const chart = new Plain(host, { refLines }, { language: 'de' });
  chart.render();
  chart._editorOpen = true;
  chart._buildEditor();
  const sec = () => chart._editorInner.querySelector('[data-ed-section="refLines"]');
  return {
    chart,
    value: () => sec().querySelector('.dmike-chart-ed-inline-editor input'),
    eye: () => sec().querySelector('[data-key="refVisible"]'),
    select: () => sec().querySelector('select'),
    done: () => { chart.destroy(); host.remove(); },
  };
}

/** Type a new reference line value; the returned function commits it like leaving the field. */
function edit(m, text) {
  m.value().value = text;
  return () => m.value().dispatchEvent(new Event('change', { bubbles: true }));
}

suite('chart editor — press on an editor element', () => {
  test('an edit committed by the press does not replace the pressed element before the click', async () => {
    const m = mount();
    const commit = edit(m, '5');
    const eye = m.eye();
    mouse(eye, 'mousedown');
    commit();
    assertEqual(m.chart.config.refLines[0].value, 5);
    assertTrue(eye.isConnected, 'pressed element still there');
    mouse(eye, 'mouseup');
    eye.click();
    assertEqual(m.chart.config.refLines[0].hidden, true);
    await flush();
    assertTrue(m.eye() !== eye, 'rebuilt after the click');
    assertEqual(m.eye().getAttribute('aria-pressed'), 'false');
    m.done();
  });

  test('without a press the editor is rebuilt at once', () => {
    const m = mount();
    const eye = m.eye();
    // The direction still rebuilds the editor; the value field no longer does
    // (it keeps the editor so Tab can move on, see the next test).
    const sel = m.select();
    sel.value = 'h';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    assertEqual(m.chart.config.refLines[0].dir, 'h');
    assertTrue(!eye.isConnected);
    m.done();
  });

  test('a committed value keeps the editor, so Tab reaches the next control', () => {
    const m = mount();
    const eye = m.eye();
    edit(m, '5')();
    assertEqual(m.chart.config.refLines[0].value, 5);
    assertTrue(eye.isConnected);
    m.done();
  });

  test('holdDuringEditorPress: runs once after the press, false without one', async () => {
    const m = mount();
    let runs = 0;
    const fn = () => { runs++; };
    assertEqual(m.chart.holdDuringEditorPress(fn), false);
    mouse(m.eye(), 'mousedown');
    assertEqual(m.chart.holdDuringEditorPress(fn), true);
    assertEqual(m.chart.holdDuringEditorPress(fn), true);
    mouse(window, 'mouseup');
    assertEqual(runs, 0);
    await flush();
    assertEqual(runs, 1);
    assertEqual(m.chart.holdDuringEditorPress(fn), false);
    m.done();
  });

  test('a press ends without mouseup: drag & drop, or the button released unseen', async () => {
    const m = mount();
    for (const end of [
      () => m.eye().dispatchEvent(new Event('dragend', { bubbles: true })),
      () => mouse(window, 'mousemove', { buttons: 0 }),
    ]) {
      let runs = 0;
      mouse(m.eye(), 'mousedown');
      m.chart.holdDuringEditorPress(() => { runs++; });
      mouse(window, 'mousemove', { buttons: 1 });
      await flush();
      assertEqual(runs, 0);
      end();
      await flush();
      assertEqual(runs, 1);
    }
    m.done();
  });

  test('a pressed select keeps its open list after mouseup until a choice, a key or leaving it', async () => {
    const m = mount();
    for (const end of ['change', 'keydown', 'blur']) {
      let runs = 0;
      const sel = m.select();
      mouse(sel, 'mousedown');
      m.chart.holdDuringEditorPress(() => { runs++; });
      mouse(sel, 'mouseup');
      mouse(window, 'mousemove', { buttons: 0 });
      await flush();
      assertEqual(runs, 0, end);
      sel.dispatchEvent(new Event(end, { bubbles: end !== 'blur' }));
      await flush();
      assertEqual(runs, 1, end);
    }
    m.done();
  });

  test('a right click holds nothing; a destroyed chart runs nothing', async () => {
    const m = mount();
    let runs = 0;
    mouse(m.eye(), 'mousedown', { button: 2, buttons: 2 });
    assertEqual(m.chart.holdDuringEditorPress(() => {}), false);
    mouse(m.eye(), 'mousedown');
    m.chart.holdDuringEditorPress(() => { runs++; });
    m.done();
    mouse(window, 'mouseup');
    await flush();
    assertEqual(runs, 0);
  });
});
