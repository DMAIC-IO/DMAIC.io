/** Benefit tracking: shared states of the tests. */

/** Two hard lines and a soft one without a money value, all complete. */
export const FULL = Object.freeze({
  currency: 'EUR',
  benefits: [
    { id: 'scrap', name: 'Less scrap', kind: 'hard', unit: 'pcs', unitValue: 2.5, plannedQuantity: 4000, realizedQuantity: 3200, confirmedBy: 'Controlling' },
    { id: 'rework', name: 'Less rework', kind: 'hard', unit: 'h', unitValue: 45, plannedQuantity: 300, realizedQuantity: 340, confirmedBy: '' },
    { id: 'calls', name: 'Fewer calls', kind: 'soft', unit: 'calls', unitValue: null, plannedQuantity: 1200, realizedQuantity: 900, confirmedBy: '' },
  ],
  costs: [],
});

/** A copy of FULL with fields of one line changed. @param {string} id @param {object} changes @returns {any} */
export const withLine = (id, changes) => ({
  ...structuredClone(FULL),
  benefits: FULL.benefits.map((b) => (b.id === id ? { ...b, ...changes } : { ...b })),
});

/** One-off and running costs, planned and actual. */
export const COSTS = Object.freeze([
  { id: 'scale', name: 'New scale', recurrence: 'once', planned: 10000, actual: 11000 },
  { id: 'training', name: 'Training', recurrence: 'once', planned: 1750, actual: 1780 },
  { id: 'service', name: 'Maintenance', recurrence: 'yearly', planned: 2000, actual: 2000 },
]);

/** A copy of COSTS with fields of one line changed. @param {string} id @param {object} changes @returns {any[]} */
export const withCost = (id, changes) => COSTS.map((c) => (c.id === id ? { ...c, ...changes } : { ...c }));

/** Bookings from `[year, month, quantity]`, with ids `m1`, `m2`, … @param {...[number, number, number|null]} months @returns {any[]} */
export const bookings = (...months) => months.map(([year, month, quantity], i) => ({ id: `m${i + 1}`, year, month, quantity }));
