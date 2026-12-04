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
 * @typedef {{ id: string, source: string, table: string, params: object, lang: string }} LinkRef
 *   `id` groups the columns of one link, `source` is the instance id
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
export function linkMeta({ id, source, table, params, lang }, columnKey, sourceTitle, state) {
  return {
    lock: 'hard',
    reason: REASONS[state],
    managedBy: sourceTitle,
    managedRef: PREFIX + JSON.stringify({ id, source, table, params, lang, key: columnKey }),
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
  const { key, ...ref } = data;
  const state = /** @type {LinkState[]} */ (Object.keys(REASONS)).find((s) => REASONS[s] === column.meta.reason) ?? 'ok';
  return { ref: { ...ref, params: ref.params ?? {} }, key, state };
}
