/**
 * D.Mike — Control plan: rows from FMEA risks.
 *
 * Pure: no DOM, no i18n, no services. The result feeds the model command
 * `importRows`, so a row input never carries an `undefined` value.
 */

/**
 * One risk as `fmea` reads it (only the fields the import uses).
 * @typedef {object} FmeaRisk
 * @property {string} id
 * @property {string} [step]
 * @property {string} [failureMode]
 * @property {string} [control]
 * @property {string} [specialChar]  '', 'CC' or 'SC'
 */

/**
 * The rows for the risks that carry a special characteristic (CC/SC) and are
 * not linked from a plan row yet.
 * @param {FmeaRisk[]} risks the risks of one FMEA instance
 * @param {Array<{ fmea: { instanceId: string, riskId: string }|null }>} existingRows rows of the plan
 * @param {string} instanceId the FMEA instance the risks belong to
 * @returns {Array<{ characteristic: string, specialChar: string, method: string, fmea: { instanceId: string, riskId: string } }>}
 */
export function rowsFromRisks(risks, existingRows, instanceId) {
  const linked = new Set(existingRows
    .filter((r) => r.fmea && r.fmea.instanceId === instanceId)
    .map((r) => /** @type {{ riskId: string }} */ (r.fmea).riskId));
  return risks
    .filter((r) => (r.specialChar === 'CC' || r.specialChar === 'SC') && typeof r.id === 'string' && r.id !== '' && !linked.has(r.id))
    .map((r) => ({
      characteristic: r.failureMode || r.step || '',
      specialChar: /** @type {string} */ (r.specialChar),
      method: r.control ?? '',
      fmea: { instanceId, riskId: r.id },
    }));
}
