/**
 * D.Mike — Morphologischer Kasten: Konzepte für die Lösungsauswahl.
 *
 * Die Übergabe an die Lösungsauswahl: listet alle Konzepte aller
 * morphologischen Kästen des Projekts auf, damit ein Auswahlmodul sie als
 * Alternativen holen kann (dasselbe Holmuster wie der SIPOC-Import der
 * Prozesslandkarte). Gelesen wird über den Instanzendienst.
 */
const MODULE_ID = 'morphological-box';

/**
 * @typedef {object} MorphologicalConcept
 * @property {string} instanceId der Kasten, in dem das Konzept steht
 * @property {string} conceptId
 * @property {string} name
 * @property {Array<{ parameter: string, option: string }>} picks die gewählte
 *   Option je Parameter, in Kastenreihenfolge, als Anzeigetext
 * @property {boolean} complete jeder Parameter mit Optionen hat eine Wahl
 * @property {number} conflictCount unverträgliche Paare innerhalb des Konzepts
 */

/**
 * Die Konzepte aller morphologischen Kästen auflisten, in Phasen- und Instanzreihenfolge.
 * @param {{ list: (opts: { modules: string[] }) => Array<{ instanceId: string }>, read: (id: string) => Promise<any> }} instances
 *   der Instanzendienst (`ctx.instances`)
 * @returns {Promise<MorphologicalConcept[]>}
 */
export async function listMorphologicalConcepts(instances) {
  const boxes = await Promise.all(instances.list({ modules: [MODULE_ID] })
    .map(async ({ instanceId }) => conceptsFromRead(instanceId, await instances.read(instanceId))));
  return boxes.flat();
}

/**
 * Die Konzepte eines Kastens aus seiner `read()`-Form.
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
