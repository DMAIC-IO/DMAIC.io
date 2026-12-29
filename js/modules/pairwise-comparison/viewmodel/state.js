/**
 * D.Mike — Pairwise comparison: UI state.
 *
 * The VoC→CTx tree from the last read (`ctx.instances`) and the selection
 * dialog. Per component, never stored.
 */
import { defineState, list, text, oneOf, boolean, unchecked } from '../../../core/model.js';
import { LEVELS } from '../domain/link.js';

export const UiState = defineState({
  /** Whether the project's trees have been read once: no notice before that. */
  treeKnown: boolean(),
  /** The linked tree, else the first of the project. */
  treeId: text({ nullable: true }),
  vocs: list(unchecked()),
  pickOpen: boolean(),
  pickLevel: oneOf([...LEVELS]),
  /** Node ids of the checked boxes. */
  picked: list(text()),
}, {
  drop: ['treeKnown', 'treeId', 'vocs', 'pickOpen', 'pickLevel', 'picked'],
});
