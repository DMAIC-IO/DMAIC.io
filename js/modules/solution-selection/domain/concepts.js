/**
 * D.Mike — Solution selection: concepts of the morphological box.
 *
 * Lists the concepts of all morphological boxes of the project, so they can be
 * taken over as solutions. Reads through the instance service only.
 */
const MODULE_ID = 'morphological-box';

/**
 * @typedef {object} MorphologicalConcept
 * @property {string} instanceId the box that holds the concept
 * @property {string} conceptId
 * @property {string} name
 * @property {Array<{ parameter: string, option: string }>} picks the picked
 *   option per parameter, in box order, as shown texts
 * @property {boolean} complete every parameter with options has a pick
 * @property {number} conflictCount incompatible pairs inside the concept
 */

/**
 * List the concepts of all morphological boxes, in phase and instance order.
 * @param {{ list: (opts: { modules: string[] }) => Array<{ instanceId: string }>, read: (id: string) => Promise<any> }} instances
 *   the instance service (`ctx.instances`)
 * @returns {Promise<MorphologicalConcept[]>}
 */
export async function listMorphologicalConcepts(instances) {
  const boxes = await Promise.all(instances.list({ modules: [MODULE_ID] })
    .map(async ({ instanceId }) => conceptsFromRead(instanceId, await instances.read(instanceId))));
  return boxes.flat();
}

/**
 * The concepts of one box from its `read()` form.
 * @param {string} instanceId @param {any} box
 * @returns {MorphologicalConcept[]}
 */
function conceptsFromRead(instanceId, box) {
  const labels = new Map(box.parameters.flatMap((p) => p.options.map((o) => [o.id, o.label])));
  return box.concepts.map((c) => {
    const check = box.conceptChecks.find((x) => x.id === c.id);
    return {
      instanceId,
      conceptId: c.id,
      name: c.name,
      picks: box.parameters
        .filter((p) => c.picks[p.id])
        .map((p) => ({ parameter: p.name, option: labels.get(c.picks[p.id]) })),
      complete: check.complete,
      conflictCount: check.conflicts.length,
    };
  });
}

/**
 * The picks of a concept as one line, e.g. "Drive: motor; Material: steel".
 * Unnamed options are left out, unnamed parameters only lose their label.
 * @param {ReadonlyArray<{ parameter: string, option: string }>} picks @returns {string}
 */
export function conceptNote(picks) {
  return picks
    .filter((p) => p.option)
    .map((p) => (p.parameter ? `${p.parameter}: ${p.option}` : p.option))
    .join('; ');
}
