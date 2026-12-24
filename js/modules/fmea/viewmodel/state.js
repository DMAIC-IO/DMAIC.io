/**
 * D.Mike — FMEA: UI-State.
 *
 * Ob die Skalen und die Strukturtabelle sichtbar sind und ob das
 * Burndown-Fenster offen ist. Nicht gespeichert.
 */
import { defineState, boolean } from '../../../core/model.js';

export const UiState = defineState({
  scaleVisible: boolean(),
  structureVisible: boolean(),
  burndownOpen: boolean(),
});
