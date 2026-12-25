/**
 * D.Mike — FMEA: UI-State.
 *
 * Ob Skalen, Strukturtabelle und Risikoliste sichtbar sind und ob das
 * Burndown-Fenster offen ist. Nicht gespeichert.
 */
import { defineState, boolean } from '../../../core/model.js';

export const UiState = defineState({
  scaleVisible: boolean(),
  structureVisible: boolean(),
  riskTableVisible: boolean(),
  burndownOpen: boolean(),
});
