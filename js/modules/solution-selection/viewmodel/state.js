/**
 * D.Mike — Solution selection: UI state.
 *
 * The preview of the reorder gestures, and the sources and the choice of the
 * import dialogs. Per component, never stored.
 */
import { defineState, boolean, list, oneOf, number, object, text, unchecked } from '../../../core/model.js';

export const UiState = defineState({
  dropPreview: object({
    group: oneOf(['criteria', 'alternatives']),
    index: number({ integer: true, min: 0 }),
    id: text(),
  }, { nullable: true }),
  /** Whether the project has a source for each import. */
  hasBox: boolean(),
  hasComparison: boolean(),
  /** The import form the dialog holds. */
  openForm: oneOf(['conceptForm', 'criteriaForm'], { nullable: true }),
  /** Concepts on offer, read when the dialog opens. */
  concepts: list(unchecked()),
  /** Keys of the checked concepts. */
  pickedConcepts: list(text()),
  /** Comparisons on offer, read when the dialog opens. */
  comparisons: list(unchecked()),
  comparisonId: text({ nullable: true }),
  /** Keys of the checked criteria of the chosen comparison. */
  pickedCriteria: list(text()),
}, {
  drop: [
    'dropPreview', 'hasBox', 'hasComparison', 'openForm', 'concepts', 'pickedConcepts', 'comparisons',
    'comparisonId', 'pickedCriteria',
  ],
});
