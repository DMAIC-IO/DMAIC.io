/**
 * D.Mike — Scenario confirm dialog: line helpers (scenario-confirm-data.js)
 * DOM-free part of dialogs/scenario-confirm.
 */

/** @typedef {import('./scenario-confirm-model.js').Model} Model */

/**
 * Line helpers for the dialog template. Each <p> is bound via x-text (no
 * rAF-gated x-show) — content reflects immediately on the reactive pass.
 * Mirrors js/dialogs/cycle-switch-confirm/cycle-switch-confirm.js.
 *
 * Exported separately (rather than inlined in createDialog's `data` option)
 * and kept out of scenario-confirm.js so it loads without Alpine — see
 * tests/dialogs/scenario-confirm-data.test.js (node).
 * @param {(key: string, params?: object) => string} t
 * @returns {{ newLine: (this: {model: Model}) => string,
 *             worksheetLine: (this: {model: Model}) => string,
 *             skippedLine: (this: {model: Model}) => string }}
 */
export function scenarioConfirmData(t) {
  return {
    newLine() { return t('confirmNew', { count: this.model.newCount }); },
    worksheetLine() { return t('confirmWorksheets', { count: this.model.worksheetCount }); },
    skippedLine() { return t('confirmSkipped', { modules: this.model.skipped.join(', ') }); },
  };
}
