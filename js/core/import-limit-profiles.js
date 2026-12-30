/** @typedef {import('./import-limits.js').ImportLimits} ImportLimits */
/** @typedef {'project'|'all'|'worksheet.csv'|'worksheet.tsv'|`data.${string}`} ImportProfileKey */

// Populate these entries after the reference runs qualify the numbers for release.
/** @type {Readonly<Partial<Record<ImportProfileKey, ImportLimits>>>} */
const releasedProfiles = Object.freeze({});
/** @type {Partial<Record<ImportProfileKey, ImportLimits>>} */
let testProfiles = {};

/**
 * Override file limits in an opt-in E2E page. Passing an empty object restores
 * every built-in profile. The startup concern exposes this only to E2E pages.
 * @param {Partial<Record<ImportProfileKey, ImportLimits>>} profiles
 * @returns {void}
 */
export function overrideImportProfilesForTest(profiles) {
  testProfiles = Object.fromEntries(Object.entries(profiles).map(([key, profile]) => [key, { ...profile }]));
}

/**
 * Return the limits for one file entry point.
 * @param {ImportProfileKey} key
 * @returns {ImportLimits}
 */
export function importLimitProfile(key) {
  return testProfiles[key] ?? releasedProfiles[key] ?? {};
}
