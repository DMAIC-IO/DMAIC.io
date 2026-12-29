/**
 * D.Mike — Project closure: UI state.
 *
 * The date chosen for the acceptance before it is recorded; empty for today.
 * Transient, never stored.
 */
import { date, defineState } from '../../../core/model.js';

export const UiState = defineState({
  acceptDate: date({ empty: true }),
}, {
  keep: ['acceptDate'],
});
