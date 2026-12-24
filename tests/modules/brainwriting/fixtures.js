/** Brainwriting: shared states of the tests. */

/** Three people, so three rounds; ideas in two of them, one emptied, two selected. */
export const FULL = Object.freeze({
  question: 'How does the pizza arrive in time?',
  participants: [{ id: 'anna', name: 'Anna' }, { id: 'ben', name: 'Ben' }, { id: 'kim', name: '' }],
  ideas: [
    { id: 'i1', sheetId: 'anna', round: 1, text: 'Second oven', selected: true },
    { id: 'i2', sheetId: 'anna', round: 1, text: 'Prepare dough at noon', selected: false },
    { id: 'i3', sheetId: 'ben', round: 1, text: '', selected: true },
    { id: 'i4', sheetId: 'anna', round: 2, text: 'Oven with two belts', selected: true },
  ],
});

/** @param {number} n @returns {{ id: string, name: string }[]} */
export const people = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: '' }));
