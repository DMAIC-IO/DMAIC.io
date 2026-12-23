/** Benefit tracking: shared states of the tests. */

/** Two hard lines and a soft one without a money value, all complete. */
export const FULL = Object.freeze({
  currency: 'EUR',
  benefits: [
    { id: 'scrap', name: 'Less scrap', kind: 'hard', unit: 'pcs', unitValue: 2.5, plannedQuantity: 4000, realizedQuantity: 3200, confirmedBy: 'Controlling' },
    { id: 'rework', name: 'Less rework', kind: 'hard', unit: 'h', unitValue: 45, plannedQuantity: 300, realizedQuantity: 340, confirmedBy: '' },
    { id: 'calls', name: 'Fewer calls', kind: 'soft', unit: 'calls', unitValue: null, plannedQuantity: 1200, realizedQuantity: 900, confirmedBy: '' },
  ],
});

/** A copy of FULL with fields of one line changed. @param {string} id @param {object} changes @returns {any} */
export const withLine = (id, changes) => ({
  ...structuredClone(FULL),
  benefits: FULL.benefits.map((b) => (b.id === id ? { ...b, ...changes } : { ...b })),
});
