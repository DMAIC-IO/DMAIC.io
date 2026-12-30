/**
 * D.Mike — Checking an import file (import-file.js)
 *
 * Everything that can be wrong with a project export is found here, before
 * anything is applied. Module states are only checked for their shape: each
 * module migrates its own state when it opens, as for any stored project.
 */
import { ImportError } from './import-errors.js';
import { createImportBudget } from './import-limits.js';
import { createImportWorker, runImportWorker } from './parser/import-worker-client.js';
import { readProjectImport } from './project-import-data.js';

/** @typedef {import('./import-limits.js').ImportBudget} ImportBudget */
/** @typedef {import('./parser/import-worker-client.js').ImportProgress} ImportProgress */
/** @typedef {import('./project-import-data.js').PreparedProjectImport} PreparedProjectImport */
/** @typedef {import('./project-import-data.js').ProjectImportFile} ProjectImportFile */

export { ImportError };
export { readImportFile } from './project-import-data.js';

/**
 * @param {unknown} err
 * @param {{ t: (key: string, params?: object) => string }} i18n
 * @returns {string} the translated reason
 */
export function importErrorText(err, i18n) {
  if (err instanceof ImportError) {
    const key = `app.importError.${err.code}`;
    if (err.code === 'limitExceeded' && 'metric' in err.params) {
      return i18n.t(key, { ...err.params, metric: i18n.t(`app.importMetric.${err.params.metric}`) });
    }
    return i18n.t(key, err.params);
  }
  return i18n.t('app.importError.notExport');
}

/**
 * Read a bounded project in the import worker, with the same validation used by
 * callers that already have project text.
 * @param {ProjectImportFile} file
 * @param {{ budget: ImportBudget, signal?: AbortSignal, onProgress?: (p: ImportProgress) => void,
 *   profiles?: import('./project-import-data.js').ProjectImportProfiles,
 *   dependencies?: { migrate: typeof import('./migrations.js').migrateToLatest } }} options
 * @returns {Promise<PreparedProjectImport>}
 */
export async function prepareProjectImport(file, { budget, signal, onProgress, profiles, dependencies }) {
  if (signal?.aborted) throw new ImportError('cancelled');
  budget.check('fileBytes', file.size);
  if (dependencies) {
    return readProjectImport(file, createImportBudget(budget.profile, { signal }), onProgress, dependencies.migrate, profiles, signal);
  }
  return runImportWorker(createImportWorker(), { file, format: 'project', profile: budget.profile, projectProfiles: profiles }, { signal, onProgress });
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
