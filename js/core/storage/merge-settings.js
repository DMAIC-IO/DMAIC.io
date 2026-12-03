/**
 * D.Mike — Settings shared by several tabs (merge-settings.js)
 *
 * Settings are one storage key for all tabs. Each tab writes only what it
 * changed itself; everything else keeps the stored value, so an idle tab does
 * not undo a setting made in another one.
 */

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {object|undefined} base what this tab loaded or wrote last
 * @param {object} mine this tab's settings
 * @param {object|null} stored what the storage holds now
 * @returns {object} the settings to store
 */
export function mergeSettings(base, mine, stored) {
  if (!isPlain(stored)) return mine;
  const from = isPlain(base) ? base : {};
  const out = { ...stored };
  for (const key of new Set([...Object.keys(from), ...Object.keys(mine)])) {
    if (same(from[key], mine[key])) continue;
    if (mine[key] === undefined) delete out[key];
    else if (isPlain(mine[key]) && isPlain(stored[key])) out[key] = mergeSettings(from[key], mine[key], stored[key]);
    else out[key] = mine[key];
  }
  return out;
}
