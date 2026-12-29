/**
 * D.Mike — Solution selection: names for display.
 */

/**
 * The name of an entry, or a numbered placeholder when it has none.
 * @param {ReadonlyArray<{ id: string, name: string }>} items
 * @param {string} id
 * @param {(n: number) => string} placeholder gets the position from 1
 * @returns {string}
 */
export function displayName(items, id, placeholder) {
  const i = items.findIndex((x) => x.id === id);
  return items[i]?.name.trim() || placeholder(i + 1);
}

/**
 * The names of solutions and criteria by id.
 * @param {import('./model.types.js').StateModel} m
 * @param {(key: string, params?: Record<string, any>) => string} t
 * @returns {{ alternative: (id: string) => string, criterion: (id: string) => string }}
 */
export function namesOf(m, t) {
  return {
    alternative: (id) => displayName(m.alternatives, id, (n) => t('unnamedAlternative', { n })),
    criterion: (id) => displayName(m.criteria, id, (n) => t('unnamedCriterion', { n })),
  };
}
