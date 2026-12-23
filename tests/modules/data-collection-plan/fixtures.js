/** Shared fixtures of the data collection plan tests. */

/** Two reasons over two shifts: late 7, cold 2, together 9. */
export const S = Object.freeze({
  items: [{
    id: 'i1', metric: 'Delivery time', definition: 'Order to doorbell', dataType: 'continuous', source: 'Till',
    sample: '5 per shift', owner: 'Kim', period: 'Week 2', msaStatus: 'open',
  }],
  sheetTitle: 'Complaints',
  categories: [{ id: 'late', name: 'Late' }, { id: 'cold', name: 'Cold' }],
  columns: [{ id: 'early', name: 'Early shift' }, { id: 'night', name: 'Night shift' }],
  counts: { 'late:early': 3, 'late:night': 4, 'cold:night': 2 },
  tab: 'checksheet',
});
