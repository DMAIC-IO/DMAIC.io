/** Risk register: shared states of the tests. */

/** A show-stopper, a high acceptance risk, a closed high risk and one without a rating. */
export const FULL = Object.freeze({
  risks: [
    { id: 'oven', name: 'New oven arrives late', category: 'implementation', probability: 'high', impact: 'high', measure: 'Order now', owner: 'Kim', status: 'open' },
    { id: 'drivers', name: 'Drivers reject the route planner', category: 'acceptance', probability: 'medium', impact: 'high', measure: 'Pilot with two drivers', owner: 'Alex', status: 'open' },
    { id: 'software', name: 'Route planner fails', category: 'solution', probability: 'high', impact: 'medium', measure: 'Paper map', owner: '', status: 'closed' },
    { id: 'season', name: 'Peak season', category: 'implementation', probability: 'low', impact: '', measure: '', owner: '', status: 'open' },
  ],
});

/** A copy of FULL with fields of one risk changed. @param {string} id @param {object} changes @returns {any} */
export const withRisk = (id, changes) => ({
  risks: FULL.risks.map((r) => (r.id === id ? { ...r, ...changes } : { ...r })),
});
