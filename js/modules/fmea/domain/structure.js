/**
 * D.Mike — FMEA: the structure tree with its functions.
 *
 * The elements are a flat list; `parentId` names the element above, `''` is
 * the top level, and siblings keep the order of the list. Pure helpers, no
 * DOM, no i18n. Every walk ends also on a damaged tree (unknown parents,
 * loops): the invariants use them before a stored state is repaired.
 */

/**
 * A function of an element with its requirements.
 * @typedef {{ id: string, text: string, requirement: string }} ElementFunction
 */
/**
 * An element of the examined system or process.
 * @typedef {{ id: string, name: string, parentId: string, functions: ElementFunction[] }} StructureElement
 */
/**
 * An element in display order.
 * @typedef {object} StructureRow
 * @property {StructureElement} element
 * @property {number} level  0 for the top level
 * @property {string[]} path  names from the top level down to the element itself
 * @property {boolean} isFirst  first among its siblings
 * @property {boolean} isLast  last among its siblings
 */

/**
 * The elements depth first, siblings in list order.
 * @param {ReadonlyArray<any>} elements
 * @returns {StructureRow[]}
 */
export function structureRows(elements) {
  /** @type {Map<string, any[]>} */
  const children = new Map();
  for (const e of elements) {
    const list = children.get(e.parentId);
    if (list) list.push(e);
    else children.set(e.parentId, [e]);
  }
  /** @type {StructureRow[]} */
  const rows = [];
  /** @param {string} parentId @param {number} level @param {string[]} above */
  const visit = (parentId, level, above) => {
    const list = children.get(parentId) ?? [];
    children.delete(parentId);
    list.forEach((element, i) => {
      const path = [...above, element.name];
      rows.push({ element, level, path, isFirst: i === 0, isLast: i === list.length - 1 });
      visit(element.id, level + 1, path);
    });
  };
  visit('', 0, []);
  return rows;
}

/**
 * All functions with their element, in display order.
 * @param {ReadonlyArray<any>} elements
 * @returns {Array<{ element: StructureElement, fn: ElementFunction }>}
 */
export function functionList(elements) {
  return structureRows(elements).flatMap(({ element }) => element.functions.map((fn) => ({ element, fn })));
}

/**
 * The function with this id and its element, in list order (independent of the tree).
 * @param {ReadonlyArray<any>} elements @param {string|undefined} functionId
 * @returns {{ element: StructureElement, fn: ElementFunction }|null}
 */
export function findFunction(elements, functionId) {
  if (!functionId) return null;
  for (const element of elements) {
    const fn = element.functions.find((/** @type {ElementFunction} */ f) => f.id === functionId);
    if (fn) return { element, fn };
  }
  return null;
}

/**
 * The functions one level above and one level below a function: those of the
 * parent of its element and those of the direct children, in list order. Both
 * are empty without a function.
 * @param {ReadonlyArray<any>} elements @param {string|undefined} functionId
 * @returns {{ above: Array<{ element: StructureElement, fn: ElementFunction }>, below: Array<{ element: StructureElement, fn: ElementFunction }> }}
 */
export function neighbourFunctions(elements, functionId) {
  const own = findFunction(elements, functionId)?.element;
  const functionsOf = (/** @type {(e: any) => boolean} */ wanted) => (own
    ? elements.filter(wanted).flatMap((element) => element.functions.map((/** @type {ElementFunction} */ fn) => ({ element, fn }))) : []);
  return { above: functionsOf((e) => e.id === own?.parentId), below: functionsOf((e) => e.parentId === own?.id) };
}

/**
 * The ids of all functions, in list order.
 * @param {ReadonlyArray<any>} elements @returns {string[]}
 */
export function functionIds(elements) {
  return elements.flatMap((e) => e.functions.map((/** @type {ElementFunction} */ f) => f.id));
}

/**
 * The ids of an element and of everything below it.
 * @param {ReadonlyArray<any>} elements @param {string} elementId
 * @returns {Set<string>}
 */
export function subtreeIds(elements, elementId) {
  const ids = new Set([elementId]);
  for (let size = 0; size !== ids.size;) {
    size = ids.size;
    for (const e of elements) if (ids.has(e.parentId)) ids.add(e.id);
  }
  return ids;
}

/**
 * True if walking up from the element reaches the top level.
 * @param {ReadonlyArray<any>} elements @param {any} element
 * @returns {boolean}
 */
export function reachesTop(elements, element) {
  const seen = new Set();
  let current = element;
  while (current && current.parentId !== '') {
    if (seen.has(current)) return false;
    seen.add(current);
    const { parentId } = current;
    current = elements.find((e) => e.id === parentId);
  }
  return Boolean(current);
}

/**
 * The elements with one of them moved below `parentId`, in front of `beforeId`
 * or as the last child. What lies below the element moves along, since it
 * refers to it. The same list comes back if the element is there already.
 * @param {ReadonlyArray<any>} elements @param {string} elementId
 * @param {string} parentId `''` for the top level
 * @param {string} beforeId a child of `parentId`, `''` for the end
 * @returns {ReadonlyArray<any>}
 */
export function withElementAt(elements, elementId, parentId, beforeId) {
  const element = elements.find((e) => e.id === elementId);
  const siblings = elements.filter((e) => e.parentId === element.parentId);
  const next = siblings[siblings.indexOf(element) + 1]?.id ?? '';
  if (element.parentId === parentId && next === beforeId) return elements;
  const rest = elements.filter((e) => e !== element);
  const at = beforeId === '' ? rest.length : rest.findIndex((e) => e.id === beforeId);
  return [...rest.slice(0, at), { ...element, parentId }, ...rest.slice(at)];
}

/**
 * The levels an element can have in the gap before row `gap`: at most one
 * below the row above, at least that of the row below.
 * @param {ReadonlyArray<{ level: number }>} rows rows without the moved ones
 * @param {number} gap 0 … rows.length
 * @returns {{ min: number, max: number }}
 */
export function levelsAt(rows, gap) {
  return { min: rows[gap]?.level ?? 0, max: gap > 0 ? rows[gap - 1].level + 1 : 0 };
}

/**
 * The place that a gap and a level stand for.
 * @param {ReadonlyArray<StructureRow>} rows rows without the moved ones
 * @param {number} gap @param {number} level within `levelsAt`
 * @returns {{ parentId: string, beforeId: string }}
 */
export function placeAt(rows, gap, level) {
  const parent = rows.slice(0, gap).reverse().find((r) => r.level < level);
  const next = rows[gap];
  return { parentId: parent?.element.id ?? '', beforeId: next?.level === level ? next.element.id : '' };
}
