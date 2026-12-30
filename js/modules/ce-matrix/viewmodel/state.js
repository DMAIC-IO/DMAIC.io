/**
 * D.Mike — C&E matrix: UI state.
 *
 * The sources and the choice of the import dialog. Per component, never stored.
 */
import { defineState, list, text, unchecked } from '../../../core/model.js';

export const UiState = defineState({
  /** Sources on offer with their entries, read when the dialog opens. */
  sources: list(unchecked()),
  sourceId: text({ nullable: true }),
  /** Keys of the checked entries of the chosen source. */
  picked: list(text()),
}, {
  drop: ['sources', 'sourceId', 'picked'],
});
