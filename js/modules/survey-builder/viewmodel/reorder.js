/**
 * D.Mike — Survey builder: view part "reorder" (viewmodel/reorder.js)
 *
 * The line at the target while a section, question, option or row is moved
 * (interaction/reorder.js writes `state.drag`): above the element behind the
 * target or below the last one, none at the old place.
 */

/** @typedef {{ id: string }} Entry */

/** @type {import('./state.types.js').SurveyBuilderViewFn} */
export const reorderView = () => ({
  /**
   * @param {'section'|'question'|'item'} kind @param {string} group key of the list
   * @param {ReadonlyArray<Entry>} list @param {Entry} entry
   * @returns {Record<string, boolean>}
   */
  dropClass(kind, group, list, entry) {
    const drag = this.state.drag;
    const here = drag !== null && drag.kind === kind && drag.group === group
      && list.findIndex((x) => x.id === drag.id) !== drag.index;
    const rest = here ? list.filter((x) => x.id !== drag.id) : [];
    return {
      'survey-builder__drop-before': here && rest[drag.index]?.id === entry.id,
      'survey-builder__drop-after': here && drag.index === rest.length && rest.at(-1)?.id === entry.id,
    };
  },

  /** An empty section as the target. @param {{ id: string, questions: ReadonlyArray<Entry> }} sec @returns {Record<string, boolean>} */
  emptyDropClass(sec) {
    const drag = this.state.drag;
    return { 'survey-builder__questions--drop': drag?.kind === 'question' && drag.group === sec.id && sec.questions.length === 0 };
  },

  /** @param {{ id: string, options?: Entry[], rows?: Entry[] }} q @param {Entry} item @returns {Record<string, boolean>} */
  itemClass(q, item) { return this.dropClass('item', q.id, q.options ?? q.rows ?? [], item); },
});
