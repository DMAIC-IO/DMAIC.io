/**
 * D.Mike — Link metadata (table-link/link-meta.js)
 *
 * A link lives only in the metadata of its worksheet columns: `managedRef`
 * says what feeds the column, `reason` in which state the link is. The lock
 * message shows `managedBy`, so that is the title of the source.
 */

const PREFIX = 'table-link:';
const REASONS = { ok: 'linked-table', missing: 'linked-table-missing', loop: 'linked-table-loop' };

/**
 * @typedef {{ id: string, source: string, table: string, params: object, lang: string, totals?: number[] }} LinkRef
 *   `id` groups the columns of one link, `source` is the instance id, `totals`: the total rows of
 *   the table; missing in a link made before they were marked (`learnTotals`)
 * @typedef {'ok'|'missing'|'loop'} LinkState
 * @typedef {{ lock: 'hard', reason: string, managedBy: string, managedRef: string }} LinkMeta
 */

/**
 * @param {LinkRef} ref
 * @param {string} columnKey
 * @param {string} sourceTitle
 * @param {LinkState} state
 * @returns {LinkMeta}
 */
export function linkMeta({ id, source, table, params, lang, totals }, columnKey, sourceTitle, state) {
  return {
    lock: 'hard',
    reason: REASONS[state],
    managedBy: sourceTitle,
    managedRef: PREFIX + JSON.stringify({ id, source, table, params, lang, ...(totals ? { totals } : {}), key: columnKey }),
  };
}

/**
 * The metadata of a column without its link; other columns keep theirs.
 * @param {{ meta?: any }} column
 * @returns {object|null}
 */
export function metaWithoutLink(column) {
  if (!readLink(column)) return column.meta ?? null;
  const { categoricalCoding } = column.meta;
  return categoricalCoding ? { categoricalCoding } : null;
}

/**
 * The link a column belongs to.
 * @param {{ meta?: any }} column
 * @returns {{ ref: LinkRef, key: string, state: LinkState }|null}
 */
export function readLink(column) {
  const text = column?.meta?.managedRef;
  if (typeof text !== 'string' || !text.startsWith(PREFIX)) return null;
  let data;
  try { data = JSON.parse(text.slice(PREFIX.length)); } catch { return null; }
  if (![data?.id, data?.source, data?.table, data?.lang, data?.key].every((v) => typeof v === 'string')) return null;
  const { key, totals, ...ref } = data;
  const known = Array.isArray(totals) && totals.every((i) => Number.isInteger(i) && i >= 0);
  const state = /** @type {LinkState[]} */ (Object.keys(REASONS)).find((s) => REASONS[s] === column.meta.reason) ?? 'ok';
  return { ref: { ...ref, params: ref.params ?? {}, ...(known ? { totals } : {}) }, key, state };
}

/**
 * Total rows of links whose metadata do not name them, by link id. They are
 * learned from the source while the app runs, so opening an older project
 * stores nothing.
 * @type {Map<string, number[]>}
 */
const learned = new Map();

/**
 * @param {string} linkId
 * @param {number[]} totals
 * @returns {boolean} whether that is news
 */
export function learnTotals(linkId, totals) {
  if (String(learned.get(linkId) ?? []) === String(totals)) return false;
  learned.set(linkId, totals);
  return true;
}

/** Another project: its links are learned anew. */
export function forgetTotals() { learned.clear(); }

/**
 * The link with its total rows, if they are known.
 * @param {LinkRef} ref
 * @returns {LinkRef}
 */
export function withKnownTotals(ref) {
  const totals = ref.totals ?? learned.get(ref.id);
  return totals ? { ...ref, totals } : ref;
}

/**
 * The rows of a linked column that hold totals of its table.
 * @param {{ meta?: any }|null} column
 * @returns {number[]} empty for any other column
 */
export function linkTotals(column) {
  const link = column && readLink(column);
  return (link && withKnownTotals(link.ref).totals) ?? [];
}
