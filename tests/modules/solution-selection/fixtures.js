/** Shared fixtures of the solution selection tests. */

/** Weighted sum: sums A 140, B 156, C 134 of at most 230. */
export const W = Object.freeze({
  method: 'weighted',
  criteria: [
    { id: 'cost', name: 'Cost', kind: 'weighted', weight: 8 },
    { id: 'time', name: 'Time', kind: 'weighted', weight: 10 },
    { id: 'effort', name: 'Effort', kind: 'weighted', weight: 5 },
  ],
  alternatives: ['A', 'B', 'C'].map((id) => ({ id, name: `Solution ${id}`, note: '', origin: null })),
  datumId: 'A',
  mustChecks: {},
  pughRatings: {},
  scores: {
    'A:cost': 5, 'A:time': 6, 'A:effort': 8,
    'B:cost': 7, 'B:time': 9, 'B:effort': 2,
    'C:cost': 8, 'C:time': 4, 'C:effort': 6,
  },
});

/** Pugh against A: B better twice, C fails the must criterion. */
export const P = Object.freeze({
  method: 'pugh',
  criteria: [
    { id: 'safety', name: 'Safety', kind: 'must', weight: 5 },
    { id: 'cost', name: 'Cost', kind: 'weighted', weight: 8 },
    { id: 'time', name: 'Time', kind: 'weighted', weight: 10 },
  ],
  alternatives: W.alternatives,
  datumId: 'A',
  mustChecks: { 'A:safety': 'met', 'B:safety': 'met', 'C:safety': 'failed' },
  pughRatings: { 'A:B:cost': 1, 'A:B:time': 1, 'A:C:cost': -1, 'A:C:time': 1 },
  scores: {},
});
