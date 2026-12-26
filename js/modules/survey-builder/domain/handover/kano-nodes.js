/**
 * D.Mike — Survey builder: which rows of a Kano question are linked to their
 * node of the VoC tree when they are handed over to Kano. Pure.
 *
 * A Kano analysis compares one tree on one level; a feature linked to a node
 * of another level would be reported there as gone from the tree. So the
 * rows of one tree and level are linked, and only in an analysis that is on
 * it or can be put on it without touching features of others. The rest is
 * handed over without a link and counted.
 */

/**
 * @typedef {'need'|'driver'|'req'} Level
 * @typedef {{ instanceId: string, vocs: ReadonlyArray<any> }} Tree `vocs` as the tree gives them to read
 * @typedef {{ questionId: string, rowId: string, instanceId: string, nodeId: string }} NodeMarker
 * @typedef {{ instanceId: string, level: Level }} Source
 * @typedef {{ nodeId: string, path: string, foreignItemId: string|null, ownItemId: string|null }} RowLink
 *   the feature of this node Kano has already: one of others, or one of an earlier hand-over
 * @typedef {{ source: Source|null, setTree: boolean, setLevel: boolean, links: Map<string, RowLink>, unlinked: number }} NodePlan
 *   `source` the tree and level of the links; `links` by row id; `unlinked` rows from the tree without a link
 */

/** Separator of Kano's path; with another one Kano would report every feature as renamed. */
const SEP = ' ▸ ';

/** The level of a new Kano analysis. */
const DEFAULT_LEVEL = 'need';

/** The plan of a question without rows from the tree. @type {Readonly<NodePlan>} */
export const NO_NODES = Object.freeze({ source: null, setTree: false, setLevel: false, links: new Map(), unlinked: 0 });

/**
 * Level and path of every node of a tree.
 * @param {ReadonlyArray<any>} vocs
 * @returns {Map<string, { level: Level, path: string }>}
 */
function nodeIndex(vocs) {
  /** @type {Map<string, { level: Level, path: string }>} */
  const out = new Map();
  for (const voc of vocs) for (const need of voc.needs) {
    out.set(need.id, { level: 'need', path: voc.text });
    for (const driver of need.drivers) {
      out.set(driver.id, { level: 'driver', path: [voc.text, need.text].join(SEP) });
      for (const req of driver.requirements) out.set(req.id, { level: 'req', path: [voc.text, need.text, driver.text].join(SEP) });
    }
  }
  return out;
}

/**
 * The tree and level most rows are on; the first one if several are equal.
 * @param {ReadonlyArray<Source>} found @returns {Source|null}
 */
function mostRows(found) {
  /** @type {Map<string, { source: Source, n: number }>} */
  const groups = new Map();
  for (const { instanceId, level } of found) {
    const key = `${level}:${instanceId}`;
    const group = groups.get(key) ?? { source: { instanceId, level }, n: 0 };
    group.n += 1;
    groups.set(key, group);
  }
  return [...groups.values()].reduce((/** @type {{ source: Source, n: number }|null} */ best, g) => (best && best.n >= g.n ? best : g), null)?.source ?? null;
}

/**
 * The links of a hand-over.
 * @param {{ question: { id: string, rows: ReadonlyArray<{ id: string }> }, markers: ReadonlyArray<NodeMarker>, trees: ReadonlyArray<Tree>,
 *   kanoRead: { source: { instanceId: string|null, level: Level }, items: ReadonlyArray<{ id: string, nodeId?: string|null }> }|null,
 *   ownItemIds: ReadonlyArray<string> }} opts
 *   `trees` all of the project; `kanoRead` null for a new analysis; `ownItemIds` features of an earlier hand-over
 * @returns {NodePlan}
 */
export function planKanoNodes({ question, markers, trees, kanoRead, ownItemIds }) {
  const marked = markers.filter((m) => m.questionId === question.id && question.rows.some((r) => r.id === m.rowId));
  if (marked.length === 0) return NO_NODES;
  const index = new Map(trees.map((t) => [t.instanceId, nodeIndex(t.vocs)]));
  const found = marked.flatMap(({ rowId, instanceId, nodeId }) => {
    const node = index.get(instanceId)?.get(nodeId);
    return node ? [{ rowId, instanceId, nodeId, ...node }] : [];
  });

  const now = kanoRead?.source ?? { instanceId: null, level: DEFAULT_LEVEL };
  const items = kanoRead?.items ?? [];
  const foreign = items.filter((i) => !ownItemIds.includes(i.id));
  const attached = now.instanceId !== null && index.has(now.instanceId);
  const reachable = found.filter((f) => (!attached || f.instanceId === now.instanceId) && (foreign.length === 0 || f.level === now.level));
  // Links of others to a tree that is gone: they would come to stand under this one.
  const source = !attached && foreign.some((i) => i.nodeId) ? null : mostRows(reachable);
  if (source === null) return { ...NO_NODES, unlinked: marked.length };

  const setLevel = source.level !== now.level;
  /** @type {Map<string, RowLink>} */
  const links = new Map(reachable.filter((f) => f.instanceId === source.instanceId && f.level === source.level).map((f) => [f.rowId, {
    nodeId: f.nodeId,
    path: f.path,
    foreignItemId: foreign.find((i) => i.nodeId === f.nodeId)?.id ?? null,
    // A change of level drops all features.
    ownItemId: setLevel ? null : (items.find((i) => i.nodeId === f.nodeId && ownItemIds.includes(i.id))?.id ?? null),
  }]));
  return { source, setTree: source.instanceId !== now.instanceId, setLevel, links, unlinked: marked.length - links.size };
}
