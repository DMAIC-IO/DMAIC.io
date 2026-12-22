/**
 * D.Mike — VoC → CTx tree: priorities per node. Pure, except for the reader.
 *
 * Rank and Kano category stay with their owners; the tree reads them live and
 * stores nothing. Only the tree does so in a derived value: a derived of the
 * pairwise comparison or Kano that reads the tree would loop with this one.
 */

/** @typedef {import('../../../core/source-reader.js').Source} Source */

/**
 * The rank of a node in one completed pairwise comparison.
 * @typedef {object} NodeRank
 * @property {string} instanceId  the comparison
 * @property {number} rank  the rank, shared by equal scores
 * @property {number} of  number of criteria compared
 */

/**
 * The category of a node in one Kano analysis.
 * @typedef {object} NodeKano
 * @property {string} instanceId  the analysis
 * @property {'M'|'O'|'A'|'I'|'R'|'Q'} category  most frequent category
 * @property {boolean} tie  another category is as frequent
 */

/**
 * What the project says about the importance of a node.
 * @typedef {object} NodePriority
 * @property {string} nodeId  the need, driver or requirement
 * @property {NodeRank[]} ranks  one per comparison, in project order
 * @property {NodeKano[]} kano  one per Kano analysis, in project order
 */

/**
 * The ids of all needs, drivers and requirements in tree order.
 * @param {ReadonlyArray<any>} vocs @returns {string[]}
 */
const nodeIds = (vocs) => vocs.flatMap((v) => v.needs.flatMap((/** @type {any} */ n) => [
  n.id, ...n.drivers.flatMap((/** @type {any} */ d) => [d.id, ...d.requirements.map((/** @type {any} */ r) => r.id)]),
]));

/**
 * Rank and Kano category of the tree's nodes from all instances linked to a
 * tree of the project. Nodes without either are left out.
 * @param {ReadonlyArray<any>} vocs @param {Source} src
 * @returns {{ priorities: NodePriority[], unread: string[] }} `unread`: instances whose module is not loaded yet
 */
export function collectPriorities(vocs, src) {
  /** @type {Map<string, NodePriority>} */
  const byNode = new Map(nodeIds(vocs).map((nodeId) => [nodeId, { nodeId, ranks: [], kano: [] }]));
  const trees = new Set(src.list({ modules: ['voc-ctx-tree'] }).map((i) => i.instanceId));
  /** @type {string[]} */
  const unread = [];
  /**
   * @param {string} moduleId @param {string[]} fields
   * @param {(instanceId: string, read: any) => void} take called for each linked instance
   */
  const each = (moduleId, fields, take) => {
    for (const { instanceId } of src.list({ modules: [moduleId] })) {
      /** @type {any} */
      let read;
      try {
        read = src.read(instanceId, { fields });
      } catch (err) {
        if (/** @type {any} */ (err)?.code === 'not_loaded') unread.push(instanceId);
        continue;
      }
      if (trees.has(read.source.instanceId)) take(instanceId, read);
    }
  };
  each('pairwise-comparison', ['source', 'result'], (instanceId, { result }) => {
    for (const { nodeId, rank } of result?.ranking ?? []) {
      if (rank !== null) byNode.get(nodeId)?.ranks.push({ instanceId, rank, of: result.ranking.length });
    }
  });
  each('kano', ['source', 'items', 'evaluation'], (instanceId, { items, evaluation }) => {
    const nodeOf = new Map(items.map((/** @type {any} */ i) => [i.id, i.nodeId]));
    for (const { itemId, category, tie } of evaluation.rows) {
      if (category !== null) byNode.get(nodeOf.get(itemId))?.kano.push({ instanceId, category, tie });
    }
  });
  return { priorities: [...byNode.values()].filter((p) => p.ranks.length > 0 || p.kano.length > 0), unread };
}
