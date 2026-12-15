/**
 * Tests for the `move` gesture attached directly (no createModule) to a plain
 * container with a plain host object and a plain env: the setup the plot-fill
 * gradient editor uses to drag stop markers along a horizontal bar.
 */
import { suite, test, assertEqual, assertTrue, afterEach } from '../../test-utils.js';
import { defineGesture } from '../../../js/core/interaction/define.js';
import { attachGesture } from '../../../js/core/interaction/attach.js';

const cleanup = [];
const BAR_LEFT = 20;
const BAR_WIDTH = 200;
const START = { a: 0.5, b: 0.9 };

function pointer(el, type, x, y) {
  el.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse',
    button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y,
  }));
}
function key(el, k) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

function setup({ execute } = {}) {
  const root = document.createElement('div');
  root.style.cssText = `position:fixed;left:${BAR_LEFT}px;top:0;width:${BAR_WIDTH}px;height:20px;`;
  for (const [id, pos] of Object.entries(START)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'stop';
    b.dataset.id = id;
    b.style.cssText = `position:absolute;left:${pos * BAR_WIDTH - 5}px;top:0;width:10px;height:20px;padding:0;`;
    root.append(b);
  }
  document.body.append(root);
  const host = { step: 0.01, previews: [] };
  const calls = [];
  const notes = [];
  const env = {
    execute: execute ?? ((name, args) => { calls.push([name, args]); }),
    notify: (message, type) => notes.push([message, type]),
    errorText: (err) => `E:${err.message}`,
  };
  const def = defineGesture({
    kind: 'move',
    handle: '.stop',
    axis: 'x',
    start(el) { return { index: Number(el.dataset.id === 'a' ? 0 : 1), pos: START[el.dataset.id] }; },
    locate(point) { return { index: this.index ?? 0, pos: (point.x - BAR_LEFT) / BAR_WIDTH }; },
    step(pos, dir) { return { ...pos, pos: pos.pos + dir.x * this.step }; },
    preview(pos) { this.previews.push(pos); },
    toCommand(from, to) { return ['plotFill.moveStop', { index: from.index, pos: to.pos }]; },
  });
  const detach = attachGesture(root, def, host, env);
  cleanup.push(() => { detach(); root.remove(); });
  const btn = (id) => root.querySelector(`[data-id="${id}"]`);
  return { root, host, calls, notes, btn, detach };
}

suite('interaction/move — plain host and env (axis x)', () => {
  afterEach(() => { while (cleanup.length) cleanup.pop()(); });

  test('pointer drag of 50 px executes once with the new position', () => {
    const { calls, btn } = setup();
    const el = btn('a');
    const x0 = BAR_LEFT;
    pointer(el, 'pointerdown', x0, 10);
    for (let i = 1; i <= 5; i++) pointer(el, 'pointermove', x0 + 10 * i, 10);
    pointer(el, 'pointerup', x0 + 50, 10);
    assertEqual(calls.length, 1);
    assertEqual(calls[0][0], 'plotFill.moveStop');
    assertEqual(calls[0][1].index, 0);
    assertTrue(Math.abs(calls[0][1].pos - 0.25) < 1e-9);
  });

  test('keyboard: Space, 3x ArrowRight, Space executes once with pos + 0.03', () => {
    const { calls, btn } = setup();
    const el = btn('a');
    el.focus();
    key(el, ' ');
    for (let i = 0; i < 3; i++) key(el, 'ArrowRight');
    key(el, ' ');
    assertEqual(calls.length, 1);
    assertTrue(Math.abs(calls[0][1].pos - 0.53) < 1e-9);
  });

  test('keyboard: Enter also drops', () => {
    const { calls, btn } = setup();
    const el = btn('a');
    el.focus();
    key(el, 'Enter');
    for (let i = 0; i < 3; i++) key(el, 'ArrowRight');
    key(el, 'Enter');
    assertEqual(calls.length, 1);
    assertTrue(Math.abs(calls[0][1].pos - 0.53) < 1e-9);
  });

  test('Escape during a move: no command, preview cleared', () => {
    const { calls, host, btn } = setup();
    const el = btn('a');
    el.focus();
    key(el, ' ');
    key(el, 'ArrowRight');
    key(el, 'Escape');
    assertEqual(calls.length, 0);
    assertEqual(host.previews[host.previews.length - 1], null);
  });

  test('detach.cancel() during a move: no command', () => {
    const { calls, host, btn, detach } = setup();
    const el = btn('a');
    el.focus();
    key(el, ' ');
    key(el, 'ArrowRight');
    detach.cancel();
    assertEqual(calls.length, 0);
    assertEqual(host.previews[host.previews.length - 1], null);
  });

  test('a rejected command reports env.errorText(err) through env.notify', () => {
    const { notes, btn } = setup({ execute() { throw new Error('nope'); } });
    const el = btn('a');
    el.focus();
    key(el, ' ');
    key(el, 'ArrowRight');
    key(el, ' ');
    assertEqual(notes.length, 1);
    assertEqual(notes[0][0], 'E:nope');
    assertEqual(notes[0][1], 'error');
  });
});
