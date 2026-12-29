/**
 * D.Mike — Worksheet: hand-over to the chart suggestion (viewmodel/suggestion.js)
 *
 * Fills the chart suggestion in the phase of this worksheet with columns, or
 * adds one there. Showing it is up to the button (`toolbar.js`).
 */
import { asyncTask } from '../../../core/async-task.js';
import { fillInstance, findInOwnPhase } from '../../../core/instance-handoff.js';
import { list, text } from '../../../core/model.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { columnIndex, sheetOf } from '../domain/commands-cells.js';

const TARGET = 'chart-suggestion';

/** Runs of the module. */
export const suggestionTasks = {
  toChartSuggestion: asyncTask({
    params: { sheetId: text({ nonEmpty: true }), columnIds: list(text({ nonEmpty: true })) },
    /** @returns {string|null} why nothing can be handed over */
    blocked() { return readOnlyReason(this.model); },
    /**
     * @param {{ sheetId: string, columnIds: string[] }} args
     * @returns {Promise<{ instanceId: string }>} the chart suggestion with the columns
     */
    async run({ sheetId, columnIds }) {
      const { services } = this._ui;
      const sheet = sheetOf(this.model, sheetId);
      if (columnIds.length === 0) throw new Error('columnIds must name at least one column');
      for (const id of columnIds) columnIndex(sheet, id); // throws for an unknown column
      const columns = columnIds.map((columnId) => ({ instanceId: services.instanceId, sheetId, columnId }));
      const texts = { failed: this.t('suggestChartFailed'), notSaved: this.t('suggestChartNotSaved') };
      const { instanceId } = await fillInstance(services,
        { moduleId: TARGET, instanceId: findInOwnPhase(services, TARGET), values: { columns } }, texts);
      return { instanceId };
    },
  }),
};
