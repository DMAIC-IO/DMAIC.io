/**
 * Deliberate breaks of API calls since the last release, each with its reason.
 * `id` is the finding as `api-compat.test.mjs` prints it, up to the dash, for
 * example `sipoc/rows[].owner: new required key`. An entry without a finding
 * fails the gate. `npm run api:baseline` empties the list at the release; a
 * break listed here is also named in the changelog under "Changed".
 *
 * @type {Array<{ id: string, reason: string }>}
 */
export const API_COMPAT_EXEMPTIONS = [
  { id: 'control-plan: new rule stepTargets (rows)', reason: 'tests only noTo, a key that is new since 2.12.0' },
];
