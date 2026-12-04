/**
 * D.Mike — What a locked column says about itself (datagrid/view/lock-text.js)
 */

/**
 * The heading of the lock message.
 * @param {{ lock?: string, reason?: string }} col
 * @param {(key: string) => string} tt translator below `ui.datagrid`
 * @returns {string}
 */
export function lockTitle({ lock, reason }, tt) {
  if (reason?.startsWith('linked-table')) return tt('lockReadOnlyTitle');
  return lock === 'hard' ? tt('lockHardTitle') : tt('lockSoftTitle');
}
