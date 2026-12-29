/**
 * D.Mike — Benefit tracking: UI state.
 *
 * The benefit texts read from the project charters and the benefit whose months
 * are shown. Per component, never stored.
 */
import { defineState, list, object, text } from '../../../core/model.js';

export const UiState = defineState({
  /** the benefit whose bookings are shown; empty: none chosen */
  bookingBenefitId: text(),
  charterTexts: list(object({ instanceId: text(), title: text(), hard: text(), soft: text() })),
}, {
  keep: ['bookingBenefitId'],
  drop: ['charterTexts'],
});
