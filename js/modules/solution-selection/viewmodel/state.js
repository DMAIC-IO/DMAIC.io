/**
 * D.Mike — Solution selection: UI state.
 *
 * The preview of the reorder gestures. Per component, never stored.
 */
import { defineState, oneOf, number, object, text } from '../../../core/model.js';

export const UiState = defineState({
  dropPreview: object({
    group: oneOf(['criteria', 'alternatives']),
    index: number({ integer: true, min: 0 }),
    id: text(),
  }, { nullable: true }),
});
