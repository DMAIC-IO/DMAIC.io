/**
 * D.Mike — Survey builder: comparison for a hand-over that can be repeated. Pure.
 *
 * Used in both directions between questionnaire and VoC tree. A target belongs
 * to a source by the marker the survey keeps, else by the same text; every
 * target belongs to one source only. So a repeated hand-over adds no
 * duplicate, not even after undo in the survey took the markers back.
 *
 * | Target                  | Source since then | Outcome     |
 * |-------------------------|-------------------|-------------|
 * | none, or deleted there  | any               | `added`     |
 * | exists                  | same text         | `unchanged` |
 * | text as handed over     | renamed           | `updated`   |
 * | edited there, or frozen | renamed           | `kept`      |
 */

/**
 * @typedef {{ key: string, text: string }} LinkSource `text` not empty, without outer spaces
 * @typedef {{ id: string, text: string }} LinkTarget
 * @typedef {{ key: string, id: string, text: string }} LinkMarker source, target and the text handed over
 * @typedef {'added'|'updated'|'unchanged'|'kept'} Outcome
 * @typedef {{ key: string, text: string, outcome: Outcome, id: string|null, mark: boolean }} Link
 *   `mark`: the marker is missing or outdated and has to be written
 */

/**
 * What a hand-over does for every source.
 * @param {{ sources: ReadonlyArray<LinkSource>, targets: ReadonlyArray<LinkTarget>, markers: ReadonlyArray<LinkMarker>, frozen?: boolean }} opts
 *   `markers` also of sources not handed over this time: they claim their target;
 *   `frozen`: existing targets keep their text
 * @returns {Link[]}
 */
export function planLinks({ sources, targets, markers, frozen = false }) {
  const claimed = new Set(markers.map((m) => m.id));
  return sources.map(({ key, text }) => {
    const marker = markers.find((m) => m.key === key);
    const target = targets.find((t) => t.id === marker?.id)
      ?? targets.find((t) => !claimed.has(t.id) && t.text.trim() === text);
    /** @param {Outcome} outcome @param {boolean} mark @returns {Link} */
    const link = (outcome, mark) => ({ key, text, outcome, id: target?.id ?? null, mark });
    if (!target) return link('added', true);
    claimed.add(target.id);
    const handedOver = target.id === marker?.id ? marker.text : null;
    if (handedOver === text) return link('unchanged', false);
    if (target.text.trim() === text) return link('unchanged', true);
    return target.text === handedOver && !frozen ? link('updated', true) : link('kept', false);
  });
}

/**
 * The number of sources per outcome.
 * @param {ReadonlyArray<Link>} links
 * @returns {{ added: number, updated: number, unchanged: number, kept: number }}
 */
export function countOutcomes(links) {
  const out = { added: 0, updated: 0, unchanged: 0, kept: 0 };
  for (const l of links) out[l.outcome] += 1;
  return out;
}
