/**
 * D.Mike — Names of the core tasks (core-task-names.js)
 *
 * Pure so build gates in Node can import it. See ADR architecture/core-tasks.
 */

/** @type {readonly string[]} */
export const CORE_TASK_NAMES = Object.freeze(['tableToWorksheet', 'linkTable', 'pinTable', 'snapshotTable']);
