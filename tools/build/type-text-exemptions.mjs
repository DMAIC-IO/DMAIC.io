/**
 * Types under `types.*` with texts that no result key and no help anchor uses.
 * An entry without such a text fails.
 * @type {Array<{ module: string, types: string[], reason: string }>}
 */
export const TYPE_TEXT_EXEMPTIONS = [
  { module: 'control-chart', types: ['Annotation', 'FrozenLimits'], reason: 'stored fields, described under fields.*' },
  { module: 'survey-builder', types: ['RatingStatRow', 'KanoStatRow'], reason: 'rows of a question are a union without a name' },
];
