/** Project export validation, migration and size checks shared with the import worker. */
import { VERSION } from './version.js';
import { parseVersion } from './version-utils.js';
import { migrateToLatest } from './migrations.js';
import { ImportError } from './import-errors.js';
import { createImportBudget, importStorageBytes, measureImportData } from './import-limits.js';
import { instanceModuleIds } from './redact.js';
import { countLegacyModelRecords } from './project-models.js';

/** @typedef {import('./import-limits.js').ImportBudget} ImportBudget */
/** @typedef {import('./import-limits.js').ImportLimits} ImportLimits */
/** @typedef {import('./parser/import-worker-client.js').ImportProgress} ImportProgress */
/** @typedef {{project: ImportLimits, all: ImportLimits}} ProjectImportProfiles */
/** @typedef {{ data: any, multi: boolean, fileVersion: string, requiredBytes: number, profile?: ImportLimits }} PreparedProjectImport */
/** @typedef {{ size: number, text: () => Promise<string> }} ProjectImportFile */

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {any} item entry of a phase's instance list
 * @returns {boolean}
 */
const isInstance = (item) => isObject(item)
  && typeof item.instanceId === 'string' && typeof item.moduleId === 'string';

/**
 * @param {any} project
 * @returns {boolean} whether the value has the shape of an exported project
 */
function isProject(project) {
  if (!isObject(project)) return false;
  for (const key of ['projectMeta', 'phases', 'moduleStates']) {
    if (project[key] != null && !isObject(project[key])) return false;
  }
  for (const key of ['phaseAchievement', 'phaseAchievementHistory', 'chartEdits', 'dashboard']) {
    if (project[key] != null && typeof project[key] !== 'object') return false;
  }
  return Object.values(project.phases ?? {})
    .every((list) => list == null || (Array.isArray(list) && list.every(isInstance)));
}

/**
 * Parse, check and migrate an export file.
 * @param {string} json
 * @param {{budget?: ImportBudget, profiles?: ProjectImportProfiles, signal?: AbortSignal, migrate?: typeof migrateToLatest, sourceBytes?: number}} [options]
 * @returns {PreparedProjectImport}
 * @throws {ImportError}
 */
export function readImportFile(json, { budget, profiles, signal, migrate = migrateToLatest, sourceBytes = 0 } = {}) {
  let data;
  try { data = JSON.parse(json); } catch (cause) { throw new ImportError('notJson', { cause }); }
  const multi = Array.isArray(data?.projects);
  if (profiles) {
    budget = createImportBudget(multi ? profiles.all : profiles.project, { signal });
    budget.check('fileBytes', sourceBytes);
  }
  if (budget) {
    measureImportData(data, budget);
    projectRecordCount(data, budget);
  }
  // Without phases a single file is no project: it would empty the open one.
  const valid = isObject(data)
    && (data.appVersion == null || typeof data.appVersion === 'string')
    && (data.settings == null || isObject(data.settings))
    && (multi ? data.projects.every(isProject) : isProject(data) && isObject(data.phases));
  if (!valid) throw new ImportError('notExport');

  const fileVersion = data.appVersion || '0.1.0';
  if (parseVersion(fileVersion).major > parseVersion(VERSION).major) {
    throw new ImportError('newerVersion', { params: { file: fileVersion, app: VERSION } });
  }
  try { data = migrate(data, VERSION); } catch (cause) { throw new ImportError('notExport', { cause }); }
  const bytes = measureImportData(data, budget);
  const records = projectRecordCount(data, budget);
  return { data, multi, fileVersion, requiredBytes: importStorageBytes(bytes, { records, sourceBytes }),
    ...(budget && { profile: budget.profile }) };
}

/** @param {any} data @param {ImportBudget} [budget] */
function projectRecordCount(data, budget) {
  const projects = Array.isArray(data?.projects) ? data.projects : [data];
  budget?.check('projects', projects.length);
  let total = 0;
  for (const project of projects) {
    const states = isObject(project?.moduleStates) ? project.moduleStates : {};
    total += Object.keys(states).length;
    if (isObject(project?.phases)) for (const id of instanceModuleIds(project.phases).keys()) {
      if (!Object.hasOwn(states, id)) total++;
    }
    // Before adoption, each legacy model can allocate at most one owner slot.
    // Once adopted, those potential slots are replaced by actual memberships.
    total += countLegacyModelRecords(project?.models);
    budget?.check('moduleStates', total);
  }
  return 1 + projects.length + total;
}

/**
 * Recheck an adopted and sanitized export before storing it.
 * @param {unknown} data
 * @param {ImportBudget} budget
 * @returns {void}
 */
export function checkPreparedProjectData(data, budget) {
  projectRecordCount(data, budget);
  measureImportData(data, budget);
}

/**
 * Worker entry for project files. Both the text and the full JSON tree stay
 * off the UI thread until the validated, migrated result is ready.
 * @param {ProjectImportFile} file
 * @param {ImportBudget} budget
 * @param {(p: ImportProgress) => void} [onProgress]
 * @param {typeof migrateToLatest} [migrate]
 * @param {ProjectImportProfiles} [profiles]
 * @param {AbortSignal} [signal]
 * @returns {Promise<PreparedProjectImport>}
 */
export async function readProjectImport(file, budget, onProgress, migrate, profiles, signal) {
  budget.check('fileBytes', file.size);
  onProgress?.({ readBytes: 0, totalBytes: file.size });
  const json = await file.text();
  budget.check('fileBytes', file.size);
  const result = readImportFile(json, { budget, profiles, signal, migrate, sourceBytes: file.size });
  onProgress?.({ readBytes: file.size, totalBytes: file.size });
  return result;
}
