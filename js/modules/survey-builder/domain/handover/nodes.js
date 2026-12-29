/**
 * D.Mike — Survey builder: nodes of the VoC tree as rows of a Kano question. Pure.
 *
 * Which nodes are on offer, under which path, and which are ticked at first.
 * The comparison with the rows is in links.js, run by the command
 * `takeTreeNodes`. No DOM, no i18n.
 */

/**
 * @typedef {'need'|'driver'|'req'} Level
 * @typedef {{ instanceId: string, label: string, vocs: ReadonlyArray<any> }} TreeSource `vocs` as the tree gives them to read
 * @typedef {{ key: string, instanceId: string, nodeId: string, text: string, path: string }} TreeNode
 */

/** The selectable levels in display order. */
export const LEVELS = Object.freeze(/** @type {Level[]} */ (['need', 'driver', 'req']));

/** Every row costs the respondent two or three answers; above this nothing is ticked at first. */
const PRESELECT_MAX = 20;

/** Key of a node: ids are only unique within their tree. @param {{ instanceId: string, nodeId: string }} n @returns {string} */
export const nodeKey = ({ instanceId, nodeId }) => `${instanceId}:${nodeId}`;

/**
 * The nodes of one level in tree order, with the texts above them as path;
 * with several trees the path starts with the tree. Nodes without a text are left out.
 * @param {ReadonlyArray<TreeSource>} trees @param {Level} level
 * @returns {TreeNode[]}
 */
export function treeNodes(trees, level) {
  /** @type {TreeNode[]} */
  const out = [];
  for (const { instanceId, label, vocs } of trees) {
    /** @param {any} node @param {any[]} above */
    const add = (node, above) => {
      const text = node.text.trim();
      if (text === '') return;
      const path = [trees.length > 1 ? label : '', ...above.map((a) => a.text.trim())].filter(Boolean).join(' › ');
      out.push({ key: nodeKey({ instanceId, nodeId: node.id }), instanceId, nodeId: node.id, text, path });
    };
    for (const voc of vocs) for (const need of voc.needs) {
      if (level === 'need') add(need, [voc]);
      else for (const driver of need.drivers) {
        if (level === 'driver') add(driver, [voc, need]);
        else for (const req of driver.requirements) add(req, [voc, need, driver]);
      }
    }
  }
  return out;
}

/**
 * The keys ticked at first: all nodes of a level, unless some were taken over
 * before (then the rest was left out on purpose) or there are too many.
 * @param {ReadonlyArray<{ key: string }>} nodes @param {ReadonlyArray<string>} known keys taken over before
 * @returns {string[]}
 */
export function preselectedNodes(nodes, known) {
  return known.length > 0 || nodes.length > PRESELECT_MAX ? [] : nodes.map((n) => n.key);
}
