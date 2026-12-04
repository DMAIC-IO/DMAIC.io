/**
 * Types under `types.*` with texts that no result key and no help anchor uses.
 * An entry without such a text fails.
 * @type {Array<{ module: string, types: string[], reason: string }>}
 */
const TASK = 'result of a calculation run: the generator does not read result types of asyncTasks';
export const TYPE_TEXT_EXEMPTIONS = [
  { module: 'control-chart', types: ['Annotation', 'FrozenLimits'], reason: 'stored fields, described under fields.*' },
  { module: 'data-transformation', types: ['Result', 'Descriptives'], reason: TASK },
  { module: 'multi-vari', types: ['Result', 'Strip', 'Panel', 'Group', 'Series', 'Limit', 'Vc', 'VcTerm'], reason: TASK },
  { module: 'resampling', types: ['Result', 'Intervals', 'Bin', 'Perm', 'KResult', 'PostHoc'], reason: TASK },
  { module: 'rest-api', types: ['Response'], reason: TASK },
  { module: 'survey-builder', types: ['RatingStatRow', 'KanoStatRow'], reason: 'rows of a question are a union without a name' },
  { module: 'transformed-imr-chart', types: ['Result', 'IndividualLimits', 'Limits', 'Point'], reason: TASK },
];
