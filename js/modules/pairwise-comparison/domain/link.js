/**
 * D.Mike — Pairwise comparison: criteria linked to the VoC→CTx tree. Pure.
 *
 * The only place of this module that knows the read form of the tree
 * (`read({ fields: ['vocs'] })`: `vocs[].needs[].drivers[].requirements[]`,
 * each with `id` and `text`). No DOM, no i18n, inputs are not mutated.
 */

/** @typedef {import('./run.js').Criterion} Criterion */
/** @typedef {{ nodeId: string, text: string, path: string }} TreeNode */
/** @typedef {'need'|'driver'|'req'} Level */

/** The selectable levels in display order. */
export const LEVELS = Object.freeze(/** @type {Level[]} */ (['need', 'driver', 'req']));

/** Separator between the ancestors in a path. */
const SEP = ' › ';

/**
 * The nodes of one level in tree order, each with the texts of its ancestors
 * as path. Nodes without text are left out; outer spaces (imported trees may
 * hold them) are dropped, as `linkCriteria` does, so a linked criterion equals its node.
 * @param {ReadonlyArray<any>} vocs read form of the tree
 * @param {Level} level
 * @returns {TreeNode[]}
 */
export function candidates(vocs, level) {
  /** @type {TreeNode[]} */
  const out = [];
  /** @param {any} node @param {string[]} above */
  const add = (node, above) => {
    const text = node.text.trim();
    if (text !== '') out.push({ nodeId: node.id, text, path: above.map((a) => a.trim()).join(SEP) });
  };
  for (const voc of vocs) {
    for (const need of voc.needs) {
      if (level === 'need') { add(need, [voc.text]); continue; }
      for (const drv of need.drivers) {
        if (level === 'driver') { add(drv, [voc.text, need.text]); continue; }
        for (const req of drv.requirements) add(req, [voc.text, need.text, drv.text]);
      }
    }
  }
  return out;
}

/**
 * What changed in the tree since the criteria were linked. Typed criteria are
 * ignored; a node that lost its text counts as gone.
 * @param {ReadonlyArray<Criterion>} criteria @param {ReadonlyArray<any>} vocs @param {Level} level
 * @returns {{ renamed: TreeNode[], goneIds: string[] }} `renamed` with the current text and path
 */
export function linkStatus(criteria, vocs, level) {
  const byId = new Map(candidates(vocs, level).map((n) => [n.nodeId, n]));
  /** @type {TreeNode[]} */
  const renamed = [];
  /** @type {string[]} */
  const goneIds = [];
  for (const c of criteria) {
    if (c.nodeId === null) continue;
    const node = byId.get(c.nodeId);
    if (!node) goneIds.push(c.nodeId);
    else if (node.text !== c.text || node.path !== c.path) renamed.push(node);
  }
  return { renamed, goneIds };
}

/**
 * What tells criteria of the same name apart: the nearest ancestor that differs
 * within the group, else the whole path; '' for a name used once and for
 * typed criteria.
 * @param {ReadonlyArray<Criterion>} criteria
 * @returns {string[]} one hint per criterion
 */
export function nameHints(criteria) {
  return criteria.map((c) => {
    const group = criteria.filter((o) => o.text === c.text).map((o) => o.path.split(SEP).reverse());
    if (group.length === 1) return '';
    const own = c.path.split(SEP).reverse();
    const at = own.findIndex((_, i) => new Set(group.map((g) => g[i])).size === group.length);
    return at === -1 ? c.path : own[at];
  });
}

/**
 * Whether the selection names exactly the nodes the criteria are linked to,
 * in any order.
 * @param {ReadonlyArray<Criterion>} criteria @param {ReadonlyArray<TreeNode>} nodes
 * @returns {boolean}
 */
export function sameNodes(criteria, nodes) {
  const linked = new Set(criteria.flatMap((c) => (c.nodeId === null ? [] : [c.nodeId])));
  return linked.size === nodes.length && nodes.every((n) => linked.has(n.nodeId));
}
