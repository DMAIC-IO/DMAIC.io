/**
 * D.Mike — Datenimport: UI-State.
 *
 * `sourceRev` zählt die eingelesenen Quellen; der Lauf `parse` liest ihn,
 * damit eine neue Quelle (Bytes in `ctx.session`) ihn neu
 * startet. Nicht gespeichert.
 */
import { boolean, defineState, number } from '../../../core/model.js';

export const UiState = defineState({
  sourceRev: number({ integer: true, min: 0, default: 0 }),
  previewRev: number({ integer: true, min: 0, default: 0 }),
  importCancelled: boolean(),
  importCommitting: boolean(),
}, {
  drop: ['sourceRev', 'previewRev', 'importCancelled', 'importCommitting'],
});
