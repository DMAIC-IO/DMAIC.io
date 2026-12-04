/**
 * Known literal bounds outside the schema (gate field-bounds.mjs). `file` is
 * relative to js/modules, `match` a part of the reported text. An entry that
 * matches nothing fails the test.
 *
 * @type {{ file: string, match: string, reason: string }[]}
 */
export const FIELD_BOUNDS_EXEMPTIONS = [
  {
    file: 'ishikawa/resources/view.html',
    match: 'ishikawa__rating-input',
    reason: 'Known defect: the cause rating is not bound with x-field yet.',
  },
  {
    file: 'ishikawa/viewmodel/causes.js',
    match: 'Math.min(9, n)',
    reason: 'Known defect: the handler of the same rating field clamps instead of rejecting.',
  },
];
