/**
 * D.Mike — Data collection plan: UI state.
 *
 * The preview of the reorder gestures. Per component, never stored.
 */
import { defineState, number, object, oneOf, text } from '../../../core/model.js';

export const UiState = defineState({
  dropPreview: object({
    group: oneOf(['items', 'categories']),
    index: number({ integer: true, min: 0 }),
    id: text(),
  }, { nullable: true }),
}, {
  drop: ['dropPreview'],
});
