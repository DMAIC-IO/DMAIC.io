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

/**
 * A rejected import. `code` is the last part of the text key
 * `app.importError.<code>`.
 */
export class ImportError extends Error {
  /**
   * @param {'notJson'|'notExport'|'newerVersion'|'notStored'|'otherTab'|'projectChanged'|'projectDeleted'|'projectCompleted'} code
   * @param {{ params?: object, cause?: unknown }} [options]
   */
  constructor(code, { params = {}, cause } = {}) {
    super(`Import rejected: ${code}`, { cause });
    this.name = 'ImportError';
    this.code = code;
    this.params = params;
  }
}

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
 * @returns {{ data: any, multi: boolean, fileVersion: string }}
 * @throws {ImportError}
 */
export function readImportFile(json) {
  let data;
  try { data = JSON.parse(json); } catch (cause) { throw new ImportError('notJson', { cause }); }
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
  try { data = migrateToLatest(data, VERSION); } catch (cause) { throw new ImportError('notExport', { cause }); }
  return { data, multi, fileVersion };
}
