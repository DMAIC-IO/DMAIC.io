/**
 * D.Mike — Scenario confirm dialog (dialogs/scenario-confirm)
 * Asks before loading a scenario into the running project: states how many
 * modules and data collections will be created. Loading is purely additive —
 * nothing already open is overwritten. Numbers are computed by the caller via
 * describeScenario()/countScenarioWorksheets() (core/scenario-loader.js) —
 * this dialog only renders them, no side effects of its own.
 */

import { createDialog } from '../../core/create-dialog.js';
import { Model } from './scenario-confirm-model.js';
import { scenarioConfirmData } from './scenario-confirm-data.js';

/**
 * @param {{ i18n: object, eventBus: object }} ctx
 * @returns {{ prewarm: () => Promise<void>,
 *             open: (dialog: object, init: object, opts?: object) => Promise<true|null> }}
 */
export function buildScenarioConfirmDialog(ctx) {
  return createDialog({
    id: 'scenario-confirm',
    i18nKey: 'scenarios',
    titleKey: 'confirmTitle',
    Model,
    ctx,
    data: scenarioConfirmData,
  });
}
