/**
 * D.Mike — Brainwriting: UI state.
 *
 * What the timer shows. Transient, never stored.
 */
import { boolean, defineState, number } from '../../../core/model.js';

export const UiState = defineState({
  /** milliseconds left on the timer */
  timerLeft: number({ min: 0, default: 0 }),
  /** the timer is running */
  timerRunning: boolean(),
}, {
  drop: ['timerLeft', 'timerRunning'],
});
