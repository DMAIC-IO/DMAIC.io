/**
 * D.Mike — Risk register: UI state.
 *
 * The barriers read from the project charters. Per component, never stored.
 */
import { defineState, list, object, text } from '../../../core/model.js';

export const UiState = defineState({
  charterBarriers: list(object({ instanceId: text(), title: text(), text: text() })),
}, {
  drop: ['charterBarriers'],
});
