/**
 * D.Mike — Checking an import file (import-file.js)
 *
 * Everything that can be wrong with a project export is found here, before
 * anything is applied. Module states are only checked for their shape: each
 * module migrates its own state when it opens, as for any stored project.
 */
import { VERSION } from './version.js';
import { parseVersion } from './version-utils.js';
import { migrateToLatest } from './migrations.js';
import { ImportError } from './import-errors.js';
import { createImportBudget, importStorageBytes, measureImportData } from './import-limits.js';
import { createImportWorker, runImportWorker } from './parser/import-worker-client.js';

/** @typedef {import('./import-limits.js').ImportBudget} ImportBudget */
/** @typedef {import('./parser/import-worker-client.js').ImportProgress} ImportProgress */
/** @typedef {{ data: any, multi: boolean, fileVersion: string, requiredBytes: number }} PreparedProjectImport */
/** @typedef {{ size: number, text: () => Promise<string> }} ProjectImportFile */

export { ImportError };

/**
 * @param {unknown} err
 * @param {{ t: (key: string, params?: object) => string }} i18n
 * @returns {string} the translated reason
 */
export function importErrorText(err, i18n) {
  if (err instanceof ImportError) return i18n.t(`app.importError.${err.code}`, err.params);
  return i18n.t('app.importError.notExport');
}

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
 * @param {{budget?: ImportBudget, migrate?: typeof migrateToLatest, sourceBytes?: number}} [options]
 * @returns {PreparedProjectImport}
 * @throws {ImportError}
 */
export function readImportFile(json, { budget, migrate = migrateToLatest, sourceBytes = 0 } = {}) {
  let data;
  try { data = JSON.parse(json); } catch (cause) { throw new ImportError('notJson', { cause }); }
  if (budget) {
    measureImportData(data, budget);
    projectRecordCount(data, budget);
  }
  const multi = Array.isArray(data?.projects);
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
  return { data, multi, fileVersion, requiredBytes: importStorageBytes(bytes, { records, sourceBytes }) };
}

/** @param {any} data @param {ImportBudget} [budget] */
function projectRecordCount(data, budget) {
  const projects = Array.isArray(data?.projects) ? data.projects : [data];
  budget?.check('projects', projects.length);
  let total = 0;
  for (const project of projects) {
    const moduleStates = isObject(project?.moduleStates) ? Object.keys(project.moduleStates).length : 0;
    const instances = isObject(project?.phases) ? Object.values(project.phases)
      .reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0) : 0;
    total += Math.max(moduleStates, instances);
    budget?.check('moduleStates', total);
  }
  return 1 + projects.length + total;
}

/**
 * Read a bounded project in the import worker, with the same validation used by
 * callers that already have project text.
 * @param {ProjectImportFile} file
 * @param {{ budget: ImportBudget, signal?: AbortSignal, onProgress?: (p: ImportProgress) => void,
 *   dependencies?: { migrate: typeof migrateToLatest } }} options
 * @returns {Promise<PreparedProjectImport>}
 */
export async function prepareProjectImport(file, { budget, signal, onProgress, dependencies }) {
  if (signal?.aborted) throw new ImportError('cancelled');
  budget.check('fileBytes', file.size);
  if (dependencies) {
    return readProjectImport(file, createImportBudget(budget.profile, { signal }), onProgress, dependencies.migrate);
  }
  return runImportWorker(createImportWorker(), { file, format: 'project', profile: budget.profile }, { signal, onProgress });
}

/**
 * Worker entry for project files. Both the text and the full JSON tree stay
 * off the UI thread until the validated, migrated result is ready.
 * @param {ProjectImportFile} file
 * @param {ImportBudget} budget
 * @param {(p: ImportProgress) => void} [onProgress]
 * @param {typeof migrateToLatest} [migrate]
 * @returns {Promise<PreparedProjectImport>}
 */
export async function readProjectImport(file, budget, onProgress, migrate) {
  budget.check('fileBytes', file.size);
  onProgress?.({ readBytes: 0, totalBytes: file.size });
  const json = await file.text();
  budget.check('fileBytes', file.size);
  const result = readImportFile(json, { budget, migrate, sourceBytes: file.size });
  onProgress?.({ readBytes: file.size, totalBytes: file.size });
  return result;
}

/**
 * Turn an uncommitted worksheet receipt into the same reason as a project import.
 * @param {Exclude<import('./storage/storage-adapter.js').CommitOutcome, { status: 'committed' }>} result
 * @returns {ImportError}
 */
export function importCommitError(result) {
  switch (result.status) {
    case 'conflict': return new ImportError('otherTab');
    case 'missing': return new ImportError('projectDeleted');
    case 'read_only': return new ImportError('projectCompleted');
    case 'cancelled': return new ImportError('cancelled');
    default: return new ImportError('notStored');
  }
}
