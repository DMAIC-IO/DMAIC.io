/**
 * D.Mike — Legend keys: which stored key in `legendOrder`/`legendHidden`
 * stands for which current legend entry. Pure, no DOM.
 *
 * An entry with a module-given key (`keyed`, a stable series key) keeps its
 * key across renames. An entry without one has a key built from its label, so
 * a series renamed outside the chart editor (a renamed column) carries a key
 * nothing is stored under. Read-time rule: an entry matches its own key, else
 * the first of its `legacyKeys` (the forms older versions wrote) that is
 * stored and is neither another entry's own key nor already claimed. Then,
 * per kind (the key's prefix up to the first ':'), when exactly one key of
 * `legendOrder` matches no entry and exactly one entry without a module key
 * matched no stored key, that entry takes the stored key over. Keyed entries
 * never take a key over. Anything else is ambiguous and stays as it is. A key
 * stored only in `legendHidden` is no evidence: it may as well belong to a
 * deleted entry. Nothing is written; the next legend edit in the editor
 * stores current keys.
 */

/** Prefix of a level key; no role name starts with it. */
const LEVEL = 'level:';

/**
 * Series key of a level drawn as its own series (an operator, an appraiser):
 * `level:<value>`. Namespaces: a role key is a bare role name chosen by the
 * code (`ucl`, `part-mean`, `histogram`, `normal`, `density`, with `#n` on
 * repeats) and never starts with `level:`; a level value comes from the data
 * and may be anything, so it always carries the prefix. A level named like a
 * role (`part-mean`) thus keeps a key of its own. Legend keys add the kind in
 * front (`s:level:A`).
 * @param {string} value - the level value from the data (not its display label)
 * @returns {string}
 */
export function levelKey(value) {
  return `${LEVEL}${value}`;
}

/**
 * Kind of a key: its prefix up to and including the first ':' (`s:`, `l:`,
 * `a:`, `f:`), or the whole key when it has none (such a key is never
 * taken over: no other key shares its kind).
 * @param {string} key
 * @returns {string}
 */
export function kindOf(key) {
  const i = key.indexOf(':');
  return i >= 0 ? key.slice(0, i + 1) : key;
}

/**
 * The stored key each legend entry stands for, in entry order.
 * @param {Array<{key: string, keyed?: boolean, legacyKeys?: string[]}>} entries -
 *   current legend entries; `keyed` marks a module-given key (no takeover)
 * @param {string[]} order - `config.legendOrder`
 * @param {string[]} hidden - `config.legendHidden`
 * @returns {string[]} per entry the key to look up in `order`/`hidden`
 *   (its own key when nothing is stored for it)
 */
export function matchStoredKeys(entries, order, hidden) {
  const stored = new Set([...order, ...hidden]);
  // `own`: every entry's own key, even unstored, so no entry takes another's key
  // as legacy. `claimed`: stored keys already in use, so two entries never share one.
  const own = new Set(entries.map((e) => e.key));
  const claimed = new Set(entries.map((e) => e.key).filter((k) => stored.has(k)));
  /** @type {(string|null)[]} */
  const out = entries.map((e) => {
    if (stored.has(e.key)) return e.key;
    const legacy = (e.legacyKeys || []).find((k) => stored.has(k) && !own.has(k) && !claimed.has(k));
    if (legacy === undefined) return null;
    claimed.add(legacy);
    return legacy;
  });
  /** @type {Map<string, {stale: Set<string>, open: number[]}>} */
  const kinds = new Map();
  const kind = (k) => {
    if (!kinds.has(k)) kinds.set(k, { stale: new Set(), open: [] });
    return /** @type {{stale: Set<string>, open: number[]}} */ (kinds.get(k));
  };
  order.forEach((k) => { if (!claimed.has(k)) kind(kindOf(k)).stale.add(k); });
  out.forEach((k, i) => { if (k === null && !entries[i].keyed) kind(kindOf(entries[i].key)).open.push(i); });
  for (const { stale, open } of kinds.values()) {
    if (stale.size === 1 && open.length === 1) out[open[0]] = [...stale][0];
  }
  return out.map((k, i) => k ?? entries[i].key);
}
