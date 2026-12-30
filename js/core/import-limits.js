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


/** @typedef {ReturnType<typeof createImportBudget>} ImportBudget */

/**
 * Check the shape of materialized JSON-compatible import data while estimating
 * a conservative serialized size. The traversal needs only one iterator per
 * nesting level, even for wide arrays and objects.
 * @param {unknown} value
 * @param {ImportBudget} [budget]
 * @returns {number}
 */
export function measureImportData(value, budget) {
  /** @param {object} node @returns {IterableIterator<[string|null, any]>} */
  function* children(node) {
    if (Array.isArray(node)) {
      for (const child of node) yield [null, child];
    } else {
      for (const key in node) if (Object.hasOwn(node, key)) yield [key, node[key]];
    }
  }

  let bytes = 0;
  const stack = [children([value])];
  while (stack.length) {
    const next = stack.at(-1).next();
    if (next.done) {
      stack.pop();
      continue;
    }
    const [key, node] = next.value;
    if (key !== null) {
      budget?.check('fieldChars', key.length);
      bytes += 6 * key.length + 3;
    }
    if (node !== null && typeof node === 'object') {
      budget?.check('depth', stack.length);
      bytes += 3;
      stack.push(children(node));
    } else if (typeof node === 'string') {
      budget?.check('fieldChars', node.length);
      // A JSON escape takes at most six bytes per UTF-16 code unit.
      bytes += 6 * node.length + 3;
    } else {
      bytes += typeof node === 'number' ? 26 : 6;
    }
  }
  return bytes;
}

/**
 * Allow for the incoming representation and another copy during replacement
 * or rollback, plus keys, record metadata, and the input still being held.
 * @param {number} dataBytes
 * @param {{records?: number, sourceBytes?: number}} [options]
 */
export function importStorageBytes(dataBytes, { records = 1, sourceBytes = 0 } = {}) {
  return 2 * (dataBytes + 1024 * records) + sourceBytes;
}
