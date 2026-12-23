/**
 * D.Mike — Project charter: view part "table exports" (viewmodel/table-exports.js)
 *
 * The TableDescriptor of the goals table for the core table export
 * (`x-table-export`): one row per goal with the raw
 * field values — the target date as stored (ISO string), the achievement
 * level as a number. Grip, number and delete columns are left out.
 */

/** @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor */

/** @param {unknown} v @returns {number|null} finite number or null */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @type {import('./state.types.js').ProjectCharterViewFn} */
export const tableExportsView = () => ({
  /** @returns {TableDescriptor|null} the goals in list order; `null` without goals */
  goalsTableExport() {
    const goals = this.model.goals;
    if (!goals.length) return null;
    return {
      title: this.t('goals'),
      columns: [
        { label: this.t('goalDescription'), type: 'text' },
        { label: this.t('goalTargetDate'), type: 'text' },
        { label: this.t('goalMetric'), type: 'text' },
        { label: this.t('goalBaseline'), type: 'text' },
        { label: this.t('goalCurrentValue'), type: 'text' },
        { label: this.t('goalConfidenceInterval'), type: 'text' },
        { label: this.t('goalTargetValue'), type: 'text' },
        { label: this.t('goalAchievementFull'), type: 'numeric' },
      ],
      rows: goals.map((g) => [g.description, g.targetDate || null, g.metric, g.baseline, g.currentValue, g.confidenceInterval, g.targetValue, num(g.achievementLevel)]),
    };
  },
});
