/**
 * D.Mike — Control plan: UI state.
 *
 * The control charts of the project (for the pick list) and what the plan has
 * read from them (viewmodel/charts.js), the FMEA instances and their risks
 * (viewmodel/fmea.js) — per component, never stored.
 */
import { defineState, text, list, object, boolean, number } from '../../../core/model.js';

export const UiState = defineState({
  loaded: boolean(),
  charts: list(object({ instanceId: text(), moduleId: text(), title: text() })),
  fmeaLoaded: boolean(),
  fmeas: list(object({ instanceId: text(), title: text() })),
  fmeaReads: list(object({
    instanceId: text(),
    ok: boolean(),
    risks: list(object({ id: text(), step: text(), failureMode: text(), cause: text() })),
  })),
  chartReads: list(object({
    instanceId: text(),
    ok: boolean(),
    signalLog: list(object({
      index: number({ integer: true }),
      rules: list(number({ integer: true })),
      signal: text({ optional: true }),
      comment: text(),
      date: text(),
      user: text(),
      excluded: boolean(),
      acknowledged: boolean(),
    })),
  })),
}, {
  drop: ['loaded', 'charts', 'fmeaLoaded', 'fmeas', 'fmeaReads', 'chartReads'],
});
