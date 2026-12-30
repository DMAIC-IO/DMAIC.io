import { ImportError } from './import-errors.js';

/** @typedef {'fileBytes'|'rows'|'columns'|'cells'|'fieldChars'|'entryBytes'|'expandedBytes'|'depth'|'records'|'projects'|'moduleStates'} ImportMetric */
/** @typedef {Partial<Record<ImportMetric, number>>} ImportLimits */

/**
 * Enforce one format profile. `check` validates an absolute measurement;
 * `add` checks and advances a separate cumulative total for the metric.
 * Omitted metrics have no limit. Both operations check for cancellation.
 * @param {ImportLimits} limits
 * @param {{ signal?: AbortSignal }} [options]
 */
export function createImportBudget(limits, { signal } = {}) {
  const profile = Object.freeze({ ...limits });
  /** @type {ImportLimits} */
  const totals = {};

  /**
   * @param {ImportMetric} metric
   * @param {number} actual
   */
  function check(metric, actual) {
    if (signal?.aborted) throw new ImportError('cancelled');
    const limit = profile[metric];
    if (limit !== undefined && actual > limit) {
      throw new ImportError('limitExceeded', { params: { metric, limit, actual } });
    }
  }

  return {
    profile,
    check,
    /**
     * @param {ImportMetric} metric
     * @param {number} increment
     */
    add(metric, increment) {
      const actual = (totals[metric] ?? 0) + increment;
      check(metric, actual);
      totals[metric] = actual;
    },
  };
}

/**
 * Check estimated spare storage against the additional bytes the import needs,
 * including temporary storage. When no estimate is available, the format
 * budget still applies.
 * @param {number} requiredBytes
 * @param {() => Promise<StorageEstimate>} [estimate]
 * @returns {Promise<void>}
 */
export async function assertImportQuota(requiredBytes, estimate) {
  const capacity = await Promise.resolve().then(() => estimate?.()).catch(() => undefined);
  const { quota, usage } = capacity ?? {};
  if (!Number.isFinite(quota) || !Number.isFinite(usage)) return;
  if (requiredBytes > Math.max(0, quota - usage)) {
    throw new ImportError('insufficientQuota', { params: { requiredBytes } });
  }
}
