/**
 * D.Mike — One tab stop for many controls (`x-roving`).
 *
 * The descendants marked `data-roving-item` share a single tab stop: the one
 * focused last, at first the first one. Arrow keys, Home and End move the
 * focus; up and down follow the position on screen, so tables and wrapped rows
 * work alike. Enter and Space click an item that is no native button — unless
 * the item handled the key itself. Items of a nested `x-roving` belong to it.
 *
 * `x-roving.menu` is for a menu that opens on demand: the first item takes the
 * focus, and what had it before gets it back when the menu closes.
 */

const ITEM = '[data-roving-item]';
const NATIVE = 'button, a[href]';
const registered = new WeakSet();

/** @param {HTMLElement} el @param {HTMLElement} root @returns {boolean} */
const belongsTo = (el, root) => el.parentElement?.closest('[x-roving], [x-roving\\.menu]') === root;

/** @param {HTMLElement} root @returns {HTMLElement[]} */
const itemsOf = (root) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(ITEM)]).filter((el) => belongsTo(el, root));

/** @param {HTMLElement} el @returns {{ x: number, y: number }} centre on screen */
function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/**
 * The item a key leads to from `current`.
 * @param {HTMLElement[]} items visible items in document order
 * @param {HTMLElement} current @param {string} key `KeyboardEvent.key`
 * @returns {HTMLElement|undefined} undefined at the edge and for other keys
 */
function target(items, current, key) {
  const i = items.indexOf(current);
  if (key === 'Home') return items[0];
  if (key === 'End') return items[items.length - 1];
  if (key === 'ArrowRight') return items[i + 1];
  if (key === 'ArrowLeft') return items[i - 1];
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return undefined;
  const from = centre(current);
  const sign = key === 'ArrowDown' ? 1 : -1;
  // Half a height: items of one row may differ by a few pixels.
  const row = current.getBoundingClientRect().height / 2;
  return items
    .map((el) => ({ el, at: centre(el) }))
    .map(({ el, at }) => ({ el, dy: sign * (at.y - from.y), dx: Math.abs(at.x - from.x) }))
    .filter(({ dy }) => dy > row)
    .sort((a, b) => (Math.abs(a.dy - b.dy) > row ? a.dy - b.dy : a.dx - b.dx))[0]?.el;
}

/**
 * Register the `x-roving` directive. Call BEFORE Alpine.start().
 * Idempotent per Alpine instance.
 * @param {object} Alpine - the csp.js default export
 */
export function registerRovingDirective(Alpine) {
  if (registered.has(Alpine)) return;
  registered.add(Alpine);
  Alpine.directive('roving', (el, { modifiers }, { cleanup }) => {
    /** @type {HTMLElement|null} */
    let stop = null;
    const sync = () => {
      const items = itemsOf(el);
      if (!stop || !items.includes(stop)) stop = items[0] ?? null;
      for (const item of items) {
        const tab = item === stop ? '0' : '-1';
        if (item.getAttribute('tabindex') !== tab) item.setAttribute('tabindex', tab);
      }
    };
    /** @param {Event} e @returns {HTMLElement|null} the item itself, not a field inside it */
    const itemAt = (e) => (e.target instanceof HTMLElement && e.target.matches(ITEM) && belongsTo(e.target, el) ? e.target : null);
    const onFocus = (/** @type {Event} */ e) => {
      const item = itemAt(e);
      if (!item) return;
      stop = item;
      sync();
    };
    const onKeydown = (/** @type {KeyboardEvent} */ e) => {
      const item = itemAt(e);
      if (!item || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        if (item.matches(NATIVE)) return;
        e.preventDefault();
        item.click();
        return;
      }
      const next = target(itemsOf(el).filter((i) => i.checkVisibility()), item, e.key);
      if (!next) return;
      e.preventDefault();
      next.focus();
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(el, { childList: true, subtree: true });
    el.addEventListener('focusin', onFocus);
    el.addEventListener('keydown', onKeydown);
    cleanup(() => {
      observer.disconnect();
      el.removeEventListener('focusin', onFocus);
      el.removeEventListener('keydown', onKeydown);
    });

    if (!modifiers.includes('menu')) return;
    const before = /** @type {HTMLElement|null} */ (document.activeElement);
    stop?.focus({ preventScroll: true });
    cleanup(() => {
      const now = document.activeElement;
      if (!now || now === document.body || el.contains(now)) before?.focus({ preventScroll: true });
    });
  });
}
