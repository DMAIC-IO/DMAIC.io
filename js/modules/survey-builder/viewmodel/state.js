/**
 * D.Mike — Survey builder: UI state (viewmodel/state.js)
 *
 * Not stored: the selected section of the draft (the selected question is a
 * view field of the model), the rows of the condition editor before they
 * hold a source and an option and how they combine, the target
 * while something is moved (interaction/reorder.js), the expanded responses, the open ranking,
 * the free texts and the rating rows ticked for the VoC tree, a counter that renews the list of
 * Kano instances, the stakeholders on offer as recipients with those
 * ticked, and the VoC trees on offer for a Kano question with the level shown
 * and the nodes ticked, and whether that dialog is open.
 */
import { defineState, list, object, oneOf, text, boolean, number, unchecked } from '../../../core/model.js';

export const UiState = defineState({
  selectedSectionId: text({ nullable: true }),
  conditionDraft: list(object({ key: text(), questionId: text(), optionIds: list(text()), not: boolean() })),
  conditionMode: oneOf(['any', 'all']),
  drag: object({ kind: oneOf(['section', 'question', 'item']), group: text(), index: number(), id: text() }, { nullable: true }),
  expandedResponses: list(text()),
  rankingOpen: boolean(),
  vocSelected: list(text()),
  needSelected: list(text()),
  kanoRev: number({ integer: true }),
  hasStakeholders: boolean(),
  stakeholders: list(unchecked()),
  pickedStakeholders: list(text()),
  hasTrees: boolean(),
  nodesOpen: boolean(),
  nodeQuestionId: text(),
  nodeTrees: list(unchecked()),
  nodeLevel: oneOf(['need', 'driver', 'req']),
  pickedNodes: list(text()),
}, {
  keep: ['selectedSectionId', 'expandedResponses', 'rankingOpen'],
  drop: [
    'conditionDraft', 'conditionMode', 'drag', 'vocSelected', 'needSelected', 'kanoRev', 'hasStakeholders',
    'stakeholders', 'pickedStakeholders', 'hasTrees', 'nodesOpen', 'nodeQuestionId', 'nodeTrees',
    'nodeLevel', 'pickedNodes',
  ],
});
