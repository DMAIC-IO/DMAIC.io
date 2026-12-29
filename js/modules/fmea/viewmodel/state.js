/**
 * D.Mike — FMEA: UI-State.
 *
 * Ob Skalen, Strukturtabelle und Risikoliste sichtbar sind und ob das
 * Burndown-Fenster offen ist; the SIPOCs and process maps to take steps from
 * (process-steps.js); the target while an element is moved (move-element.js). Nicht gespeichert.
 */
import { defineState, boolean, list, number, object, text } from '../../../core/model.js';

export const UiState = defineState({
  scaleVisible: boolean(),
  structureVisible: boolean(),
  riskTableVisible: boolean(),
  burndownOpen: boolean(),
  elementDrag: object({ id: text(), index: number(), level: number() }, { nullable: true }),
  stepSources: list(object({ instanceId: text(), moduleId: text(), title: text() })),
}, {
  keep: ['scaleVisible', 'structureVisible', 'riskTableVisible', 'burndownOpen'],
  drop: ['elementDrag', 'stepSources'],
});
