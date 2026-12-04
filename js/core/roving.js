/**
 * D.Mike — One tab stop for many controls (`x-roving`).
 *
 * The descendants marked `data-roving-item` share a single tab stop: the one
 * focused last, at first the first one. Arrow keys, Home and End move the
 * focus; up and down follow the position on screen, so tables and wrapped rows
 * work alike. Enter and Space click an item that is no native button — unless
 * the item handled the key itself. Items of a nested `x-roving` belong to it.
 *
 * Radio buttons (`role="radio"`) keep their tab stop at the checked one, and an
 * arrow key chooses the next one, wrapping at the end, as native radios do.
 *
 * `x-roving.menu` is for a menu that opens on demand: its tab stop takes the
 * focus, and what had it before gets it back when the menu closes.
 *
 * Markup built in JavaScript uses `attachRoving` instead of the directive.
 */

const ITEM = '[data-roving-item]';
const NATIVE = 'button, a[href]';
const registered = new WeakSet();
/** @type {Record<string, number>} */
const RADIO_STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** @param {Element} el @returns {boolean} */
const isRadio = (el) => el.getAttribute('role') === 'radio';
/** @param {Element} el @returns {boolean} */
const isChecked = (el) => el.getAttribute('aria-checked') === 'true';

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
 * The radio a key leads to from `current`.
 * @param {HTMLElement[]} items visible items in document order
 * @param {HTMLElement} current @param {string} key `KeyboardEvent.key`
 * @returns {HTMLElement|undefined} undefined for other keys and without another radio
 */
function nextRadio(items, current, key) {
  const step = RADIO_STEP[key];
  if (!step) return undefined;
  const next = items[(items.indexOf(current) + step + items.length) % items.length];
  return next === current ? undefined : next;
}

/**
 * One tab stop for the items of a container.
 * @param {HTMLElement} root
 * @param {{ menu?: boolean, items?: () => HTMLElement[] }} [opts] `menu`: take the focus now and give
 *   it back on detach; `items`: the items in document order (default: the `data-roving-item` ones)
 * @returns {() => void} detach
 */
export function attachRoving(root, { menu = false, items: list = () => itemsOf(root) } = {}) {
  const usable = () => list().filter((item) => !item.matches(':disabled'));
  /** @type {HTMLElement|null} */
  let stop = null;
  const sync = () => {
    const items = usable();
    const kept = stop && items.includes(stop) ? stop : null;
    const checked = kept && !isRadio(kept) ? undefined : items.find(isChecked);
    stop = checked ?? kept ?? items[0] ?? null;
    for (const item of list()) {
      const tab = item === stop ? '0' : '-1';
      if (item.getAttribute('tabindex') !== tab) item.setAttribute('tabindex', tab);
    }
  };
  /** @param {Event} e @returns {HTMLElement|null} the item itself, not a field inside it */
  const itemAt = (e) => list().find((item) => item === e.target) ?? null;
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
    const visible = usable().filter((i) => i.checkVisibility());
    const next = (isRadio(item) ? nextRadio : target)(visible, item, e.key);
    if (!next) return;
    e.preventDefault();
    next.focus();
    if (isRadio(next)) next.click();
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked', 'disabled'] });
  root.addEventListener('focusin', onFocus);
  root.addEventListener('keydown', onKeydown);
  const before = /** @type {HTMLElement|null} */ (document.activeElement);
  if (menu) stop?.focus({ preventScroll: true });
  return () => {
    observer.disconnect();
    root.removeEventListener('focusin', onFocus);
    root.removeEventListener('keydown', onKeydown);
    const now = document.activeElement;
    if (menu && (!now || now === document.body || root.contains(now))) before?.focus({ preventScroll: true });
  };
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
    cleanup(attachRoving(el, { menu: modifiers.includes('menu') }));
  });
}
