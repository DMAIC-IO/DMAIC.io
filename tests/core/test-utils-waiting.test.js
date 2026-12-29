/**
 * D.Mike — waiting helpers of the test library (test-utils.js): `settle` and
 * `toggled` hold on a machine that draws its frames and reports its events
 * late. The delays are far above the few milliseconds a chain of timers takes.
 */
import { suite, test, assertEqual, assertTrue, assertRejects, settle, toggled } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';

const LATE = 60;

/** Run `fn` while every animation frame arrives LATE ms after it was due. */
async function withLateFrames(fn) {
  const original = window.requestAnimationFrame;
  window.requestAnimationFrame = (cb) => original.call(window, () => setTimeout(() => cb(performance.now()), LATE));
  try { await fn(); } finally { window.requestAnimationFrame = original; }
}

/** Mount `html`, pass its first element on and remove it afterwards. */
async function withElement(html, fn) {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  try { await fn(host.firstElementChild); } finally { Alpine.destroyTree(host); host.remove(); }
}

suite('test-utils — settle', () => {
  test('an x-show element is shown, however late the frame is', async () => {
    if (!Alpine.version) Alpine.start();
    await withElement('<div x-data="{ on: false }"><p x-show="on">text</p></div>', async (root) => {
      Alpine.initTree(root);
      await settle();
      const p = root.querySelector('p');
      assertEqual(p.style.display, 'none');
      await withLateFrames(async () => {
        Alpine.$data(root).on = true;
        await settle();
        assertEqual(p.style.display, '');
      });
    });
  });
});

suite('test-utils — toggled', () => {
  test('waits for the toggle event of a <details>, however late it is', async () => {
    await withElement('<details><summary>head</summary>body</details>', async (details) => {
      let seen = 0;
      let delayed = false;
      const delay = (e) => {
        if (delayed) return;
        delayed = true;
        e.stopImmediatePropagation();
        setTimeout(() => { details.dispatchEvent(new Event('toggle')); }, LATE);
      };
      document.addEventListener('toggle', delay, true);
      try {
        details.addEventListener('toggle', () => { seen++; });
        await toggled(details, () => { details.open = true; });
        assertEqual(seen, 1);
        assertTrue(details.open);
      } finally { document.removeEventListener('toggle', delay, true); }
    });
  });

  test('fails with a message when the element does not toggle, instead of blocking the run', async () => {
    await withElement('<details open><summary>head</summary>body</details>', async (details) => {
      await toggled(details, () => {}); // the event of the initial `open` is still due
      await assertRejects(() => toggled(details, () => {}, 50), /no toggle event/);
    });
  });
});
