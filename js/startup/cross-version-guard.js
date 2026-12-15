/**
 * D.Mike — guard of the cross-version import prompt (cross-version-guard.js)
 * When the prompt is offered: decided from localStorage and the project
 * state only. Kept apart from cross-version-prompt.js, whose dialog pulls in
 * Alpine, so it loads and is unit-tested in node.
 */

import { pickTakeoverSource } from '../core/cross-version-import.js';
import { readItem } from '../core/storage/local-store.js';
import { VERSION } from '../core/version.js';

/** localStorage key that remembers a dismissed prompt, per minor version. */
export const CROSS_VERSION_DISMISSED_KEY =
  `dmike_v${VERSION.split('.').slice(0, 2).join('.')}_crossVersionPromptDismissed`;

/**
 * Offer the import when an older version left data with content behind, the prompt was not
 * dismissed, and this version holds nothing but the fresh-install project.
 * @param {{ stateManager: { getProjects: () => object[], get: (path: string) => unknown } }} ctx
 * @returns {boolean}
 */
export function shouldOfferCrossVersionImport({ stateManager }) {
  if (pickTakeoverSource() === null) return false;
  if (readItem(CROSS_VERSION_DISMISSED_KEY) === '1') return false;
  return isFreshInstall(stateManager);
}

/**
 * One project, every phase empty.
 * @param {{ getProjects: () => object[], get: (path: string) => unknown }} stateManager
 * @returns {boolean}
 */
function isFreshInstall(stateManager) {
  const projects = stateManager.getProjects();
  if (projects.length !== 1) return false;
  const phases = stateManager.get('phases') || {};
  return Object.values(phases).every(arr => !arr || arr.length === 0);
}
