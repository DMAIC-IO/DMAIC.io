/**
 * D.Mike — Affinity diagram: UI state.
 *
 * Where the dragged card would land. Transient, never stored.
 */
import { defineState, number, object, text } from '../../../core/model.js';

export const UiState = defineState({
  dropPreview: object({ group: text(), index: number({ integer: true, min: 0 }) }, { nullable: true }),
}, {
  drop: ['dropPreview'],
});
