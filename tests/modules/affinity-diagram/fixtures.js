/** Affinity diagram: shared states of the tests. */

/** Two named groups with cards, an unnamed one with a card, a named one without, two ungrouped cards. */
export const FULL = Object.freeze({
  topic: 'What annoys our customers about the delivery?',
  cards: [
    { id: 'cold', text: 'Pizza was cold', groupId: 'warm' },
    { id: 'late', text: 'Waited an hour', groupId: 'time' },
    { id: 'lukewarm', text: 'Only lukewarm', groupId: 'warm' },
    { id: 'rude', text: 'Driver was rude', groupId: 'noname' },
    { id: 'box', text: 'Box was crushed' },
    { id: 'app', text: 'App crashed' },
  ],
  groups: [
    { id: 'warm', name: 'Food arrives hot' },
    { id: 'time', name: 'Delivery is on time' },
    { id: 'noname', name: '' },
    { id: 'empty', name: 'Fair price' },
  ],
});
