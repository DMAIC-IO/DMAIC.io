/**
 * Tests for core/interaction — dragging a list item to the edge of a scrolling
 * container scrolls it and measures the target position anew.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, afterEach } from '../../test-utils.js';
import { defineGesture } from '../../../js/core/interaction/define.js';
import { attachGesture } from '../../../js/core/interaction/attach.js';

const cleanup = [];
const N = 12;

/** Twelve items of 50 px in a row or column, 200 px of it visible. */
function setup({ axis = 'x', kind = 'reorder' } = {}) {
  const root = document.createElement('div');
  root.style.cssText = `position:fixed;left:100px;top:100px;width:${axis === 'x' ? 200 : 60}px;height:${axis === 'x' ? 60 : 200}px;overflow:auto;`;
  const list = document.createElement('div');
  list.dataset.reorderGroup = 'a';
  list.style.cssText = `display:flex;flex-direction:${axis === 'x' ? 'row' : 'column'};width:max-content;`;
  for (let i = 0; i < N; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'h';
    b.dataset.reorderIndex = String(i);
    b.dataset.id = `i${i}`;
    b.style.cssText = 'flex:none;width:50px;height:50px;padding:0;border:0;';
    list.append(b);
  }
  root.append(list);
  document.body.append(root);
  const calls = [];
  const host = { execute: (_name, args) => { calls.push(args); } };
  const own = kind === 'reorder' ? {} : { start: () => ({ x: 0 }), locate: (p) => ({ x: p.x }), step: () => null };
  const detach = attachGesture(root, defineGesture({
    kind, axis, handle: '.h', preview() {}, toCommand: (from, to) => ['moveItem', { from, to }], ...own,
  }), host);
  cleanup.push(() => { detach(); root.remove(); });
  const btn = (i) => root.querySelector(`[data-id="i${i}"]`);
  return { root, calls, btn };
}
function pointer(el, type, x, y) {
  el.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
    button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y,
  }));
}
const frame = () => new Promise((r) => { requestAnimationFrame(() => r()); });
const frames = async (n) => { for (let i = 0; i < n; i++) await frame(); };
/** Wait until `cond` holds. The list scrolls once per frame, so the limit counts frames, not time. */
async function until(cond) {
  for (let i = 0; i < 120 && !cond(); i++) await frame();
  assertTrue(cond(), String(cond));
}

suite('interaction — scrolling while dragging', () => {
  afterEach(() => { while (cleanup.length) cleanup.pop()(); });

  for (const axis of ['x', 'y']) {
    test(`${axis}: a pointer held at the edge reaches the last item`, async () => {
      const { root, calls, btn } = setup({ axis });
      const at = (v) => (axis === 'x' ? [v, 125] : [125, v]);
      pointer(btn(0), 'pointerdown', ...at(125));
      pointer(btn(0), 'pointermove', ...at(295));
      await until(() => (axis === 'x' ? root.scrollLeft : root.scrollTop) >= N * 50 - 200);
      pointer(btn(0), 'pointerup', ...at(295));
      assertDeepEqual(calls.map((c) => c.to), [{ group: 'a', index: N - 1 }]);
    });
  }

  test('back to the start', async () => {
    const { root, calls, btn } = setup();
    root.scrollLeft = 400;
    pointer(btn(11), 'pointerdown', 275, 125);
    pointer(btn(11), 'pointermove', 105, 125);
    await until(() => root.scrollLeft === 0);
    pointer(btn(11), 'pointerup', 105, 125);
    assertDeepEqual(calls[0].to, { group: 'a', index: 0 });
  });

  test('no scrolling against the drag direction, in the middle or after the end', async () => {
    const { root, btn } = setup();
    root.scrollLeft = 100;
    pointer(btn(2), 'pointerdown', 110, 125);
    pointer(btn(2), 'pointermove', 118, 125);
    await frames(3);
    assertEqual(root.scrollLeft, 100, 'starts in the left edge zone, moves right');
    pointer(btn(2), 'pointermove', 200, 125);
    await frames(3);
    assertEqual(root.scrollLeft, 100, 'middle');
    pointer(btn(2), 'pointermove', 295, 125);
    await until(() => root.scrollLeft > 100);
    pointer(btn(2), 'pointercancel', 295, 125);
    const stopped = root.scrollLeft;
    await frames(3);
    assertEqual(root.scrollLeft, stopped, 'cancelled');
  });

  test('other kinds measure from the press point and do not scroll', async () => {
    const { root, btn } = setup({ kind: 'move' });
    pointer(btn(0), 'pointerdown', 125, 125);
    pointer(btn(0), 'pointermove', 295, 125);
    await frames(3);
    assertEqual(root.scrollLeft, 0);
    pointer(btn(0), 'pointercancel', 295, 125);
  });
});
