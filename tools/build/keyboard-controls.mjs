/**
 * Keyboard gate: what reacts to a click can be operated by keyboard.
 *
 * Scans the HTML templates under `js/`. An element with a click handler
 * (`@click`, `@dblclick`, `x-command`, `x-dialog`) is fine when it
 *   1. is a native control (`<button>`, `<a href>`, form fields, `<summary>`, `<label>`),
 *   2. carries `tabindex` and a `@keydown`/`@keyup` handler,
 *   3. is a `data-roving-item` inside an `x-roving` container, or
 *   4. is a click surface: an element as in 2 or 3 inside it, without a click
 *      handler of its own, passes its click on (a table row with the control in
 *      its first cell).
 * Everything else needs an entry with a reason in keyboard-exemptions.mjs.
 * Every `<button>`, `role="button"` and roving item also needs a name: text,
 * `x-text`, `aria-label` or `title`.
 *
 * Limit: markup built in JavaScript is not scanned.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

const TAG = /<(\/?)([a-zA-Z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
const NATIVE = new Set(['button', 'input', 'select', 'textarea', 'summary', 'option', 'label']);
const CLICK = /(?:^|\s)(?:(?:@|x-on:)(?:dbl)?click((?:\.[\w-]+)*)|x-command|x-dialog(?:\.[\w-]+)*)\s*=/g;
/** Listeners elsewhere than on the element: closing a menu by a click beside it. */
const ELSEWHERE = /\.(?:outside|away|window|document)\b/;

/** @typedef {{ tag: string, attrs: string, line: number, text: string, parent: Node|null, children: Node[] }} Node */

/** @param {Node} n @param {string} name @returns {boolean} the attribute exists, plain or bound */
const has = (n, name) => new RegExp(`(?:^|\\s)(?::|x-bind:)?${name}(?=[\\s=]|$)`).test(n.attrs);

/** @param {string} html @returns {Node} root of the element tree */
function parse(html) {
  const src = html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  /** @type {Node} */
  const root = { tag: '', attrs: '', line: 0, text: '', parent: null, children: [] };
  let at = root;
  let end = 0;
  for (const m of src.matchAll(TAG)) {
    at.text += src.slice(end, m.index);
    const tag = m[2].toLowerCase();
    if (m[1]) {
      let open = at;
      while (open.parent && open.tag !== tag) open = open.parent;
      if (open.parent) at = open.parent;
    } else {
      const line = src.slice(0, m.index).split('\n').length;
      /** @type {Node} */
      const node = { tag, attrs: m[3], line, text: '', parent: at, children: [] };
      at.children.push(node);
      if (!VOID.has(tag) && !m[3].endsWith('/')) at = node;
    }
    end = m.index + m[0].length;
  }
  return root;
}

/** @param {Node} n @returns {Node[]} all descendants in document order */
const below = (n) => n.children.flatMap((c) => [c, ...below(c)]);

/** @param {Node} n @param {(a: Node) => boolean} test @returns {Node|null} nearest ancestor that passes */
function above(n, test) {
  let a = n.parent;
  while (a && !test(a)) a = a.parent;
  return a;
}

/** @param {Node} n @returns {boolean} */
const clicks = (n) => [...n.attrs.matchAll(CLICK)].some((m) => !ELSEWHERE.test(m[1] ?? ''));

/** @param {Node} n @returns {boolean} */
const isNative = (n) => NATIVE.has(n.tag) || (n.tag === 'a' && has(n, 'href'));

/** @param {Node} n @returns {boolean} */
const isRovingItem = (n) => has(n, 'data-roving-item') && above(n, (a) => has(a, 'x-roving(?:\\.menu)?')) !== null;

/** @param {Node} n @returns {boolean} */
const hasOwnKeys = (n) => has(n, 'tabindex') && !/(?:^|\s)tabindex="-1"/.test(n.attrs)
  && /(?:^|\s)(?:@|x-on:)key(?:down|up)/.test(n.attrs);

/** @param {Node} n @returns {boolean} a focusable element without a click handler of its own passes its click on to `n` */
const isSurface = (n) => below(n).some((d) => (isRovingItem(d) || hasOwnKeys(d)) && !clicks(d) && above(d, clicks) === n);

/** Attributes that give an element text: bound, rendered into it, or the text of an image. */
const TEXT_ATTRS = ['x-text', 'x-effect', 'alt', 'data-table-export-label'];

/** @param {Node} n @returns {boolean} text a screen reader reads, at build time or bound */
const hasText = (n) => !/(?:^|\s)aria-hidden="true"/.test(n.attrs)
  && (n.text.trim() !== '' || TEXT_ATTRS.some((a) => has(n, a)) || n.children.some(hasText));

/** @param {Node} n @returns {boolean} */
const isNamed = (n) => ['aria-label', 'aria-labelledby', 'title'].some((a) => has(n, a)) || hasText(n);

/**
 * @param {string} html
 * @returns {Array<{ line: number, kind: 'keyboard'|'name', element: string }>}
 *   `element` is the tag with its first class (or the bound one), e.g. `div.af__step`
 */
export function scanTemplate(html) {
  const hits = [];
  for (const n of below(parse(html))) {
    const cls = /(?:^|\s)class="([^"\s]+)/.exec(n.attrs) ?? /(?:^|\s):class="([^"]+)"/.exec(n.attrs);
    const element = n.tag + (cls ? `.${cls[1]}` : '');
    if (clicks(n) && !isNative(n) && !isRovingItem(n) && !hasOwnKeys(n) && !isSurface(n)) {
      hits.push({ line: n.line, kind: /** @type {const} */ ('keyboard'), element });
    }
    if ((n.tag === 'button' || isRovingItem(n) || /(?:^|\s)role="button"/.test(n.attrs)) && !isNamed(n)) {
      hits.push({ line: n.line, kind: /** @type {const} */ ('name'), element });
    }
  }
  return hits;
}

/**
 * @param {string} jsDir `js/` of the app, generated chunks skipped
 * @returns {Array<ReturnType<typeof scanTemplate>[number] & { file: string }>}
 */
export function scanTemplates(jsDir) {
  return readdirSync(jsDir, { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(sep).join('/'))
    .filter((f) => f.endsWith('.html') && !f.startsWith('chunks/'))
    .sort()
    .flatMap((file) => scanTemplate(readFileSync(join(jsDir, file), 'utf8')).map((h) => ({ file, ...h })));
}
