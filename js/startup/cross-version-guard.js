/**
 * D.Mike — guard of the cross-version import prompt (cross-version-guard.js)
 * Finds the source for an eligible fresh install. Kept separate from the
 * Alpine dialog for testing in Node.
 */

import { pickTakeoverSource } from '../core/cross-version-import.js';
import { readItem } from '../core/storage/local-store.js';
import { REVISIONED_PREFIX } from '../core/idb-store.js';

/** localStorage key that remembers a dismissed prompt, per minor version. */
export const CROSS_VERSION_DISMISSED_KEY = `${REVISIONED_PREFIX}crossVersionPromptDismissed`;

/**
 * Offer the import when an older version left data with content behind, the prompt was not
 * dismissed, and this version holds nothing but the fresh-install project.
 * @param {{ stateManager: { getProjects: () => object[], get: (path: string) => unknown, getActiveProjectId?: () => string|null } }} ctx
 * @returns {ReturnType<typeof pickTakeoverSource>}
 */
export async function findCrossVersionSource({ stateManager }) {
  if (readItem(CROSS_VERSION_DISMISSED_KEY) === '1' || !isFreshInstall(stateManager)) return null;
  if (stateManager.getActiveProjectId && !stateManager.getActiveProjectId()) return null;
  return pickTakeoverSource();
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
