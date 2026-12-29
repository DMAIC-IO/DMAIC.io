/** Project closure: shared states of the tests. */

/** Every point settled, owner named: ready for acceptance. Two topics with a text, one empty. */
export const READY = Object.freeze({
  subject: 'Delivery',
  handedOverBy: 'Project lead',
  processOwner: 'Branch manager',
  points: [
    { id: 'goal', key: 'goal', text: '', status: 'done', note: 'Report 7' },
    { id: 'access', key: 'access', text: '', status: 'notApplicable', note: 'Nothing new' },
    { id: 'own', key: '', text: 'Spare oven serviced', status: 'done', note: '' },
  ],
  acceptance: null,
  topics: [
    { id: 'route', text: 'Check the second branch', person: 'Branch manager', due: '2027-03-31' },
    { id: 'card', text: 'Card payment', person: '', due: '' },
    { id: 'blank', text: ' ', person: 'x', due: '' },
  ],
  handovers: [],
});
