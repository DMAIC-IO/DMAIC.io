/**
 * D.Mike — Benefit tracking: UI state.
 *
 * The benefit texts read from the project charters. Per component, never stored.
 */
import { defineState, list, object, text } from '../../../core/model.js';

export const UiState = defineState({
  charterTexts: list(object({ instanceId: text(), title: text(), hard: text(), soft: text() })),
});
