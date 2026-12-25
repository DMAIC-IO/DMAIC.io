/**
 * D.Mike — Affinity diagram: cards and their groups. Pure, no DOM, no i18n.
 *
 * The cards are one list. A card names its group; without one it is ungrouped.
 * The order inside a group is the order in the list.
 */

/** @typedef {import('./model.types.js').StateFields['cards'][number]} Card */
/** @typedef {import('./model.types.js').StateFields['groups'][number]} Group */

/**
 * The cards of one group.
 *
 * @typedef {object} GroupCount
 * @property {string} groupId  id of the group
 * @property {number} cards  cards with a text in the group
 */

/**
 * The numbers of the diagram. A card without a text counts nowhere.
 *
 * @typedef {object} Summary
 * @property {number} cards  cards with a text
 * @property {number} grouped  of these, the ones in a group
 * @property {number} ungrouped  of these, the ones without a group
 * @property {number} groups  groups, with or without a name
 * @property {number} ready  groups with a name and a card, which can be handed over
 * @property {GroupCount[]} perGroup  one entry per group, in display order
 */

/** @param {Pick<Card, 'text'>} card @returns {boolean} the card has a text */
export const isWritten = (card) => card.text.trim() !== '';

/**
 * The cards of a group in display order.
 * @template {Pick<Card, 'groupId'>} T
 * @param {ReadonlyArray<T>} cards @param {string|null} groupId null for the ungrouped ones @returns {T[]}
 */
export const cardsIn = (cards, groupId) => cards.filter((c) => (c.groupId ?? null) === groupId);

/** The lines of a text that have content, trimmed. @param {string} text @returns {string[]} */
export const linesOf = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');

/** @param {Card} card @param {string|null} groupId @returns {Card} the card in another group */
function inGroup(card, groupId) {
  const { groupId: _, ...rest } = card;
  return groupId === null ? rest : { ...rest, groupId };
}

/**
 * The cards with one of them moved.
 * @param {ReadonlyArray<Card>} cards @param {string} cardId @param {string|null} groupId target, null for ungrouped
 * @param {number} to index in the target after the move @returns {Card[]}
 */
export function withMoved(cards, cardId, groupId, to) {
  const moved = inGroup(/** @type {Card} */ (cards.find((c) => c.id === cardId)), groupId);
  const rest = cards.filter((c) => c.id !== cardId);
  const next = cardsIn(rest, groupId)[to];
  const at = next ? rest.indexOf(next) : rest.length;
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

/**
 * Cards whose group does not exist become ungrouped.
 * @param {ReadonlyArray<Card>} cards @param {ReadonlyArray<Pick<Group, 'id'>>} groups @returns {Card[]}
 */
export function withKnownGroups(cards, groups) {
  const known = new Set(groups.map((g) => g.id));
  return cards.map((c) => (c.groupId === undefined || known.has(c.groupId) ? c : inGroup(c, null)));
}

/**
 * The groups that can be handed over: with a name and at least one written card.
 * @template {Group} G
 * @param {ReadonlyArray<G>} groups @param {ReadonlyArray<Card>} cards @returns {G[]}
 */
export function readyGroups(groups, cards) {
  const used = new Set(cards.filter(isWritten).map((c) => c.groupId));
  return groups.filter((g) => g.name.trim() !== '' && used.has(g.id));
}

/**
 * The numbers of the diagram.
 * @param {ReadonlyArray<Card>} cards @param {ReadonlyArray<Group>} groups @returns {Summary}
 */
export function summarize(cards, groups) {
  const written = cards.filter(isWritten);
  const ungrouped = cardsIn(written, null).length;
  return {
    cards: written.length,
    grouped: written.length - ungrouped,
    ungrouped,
    groups: groups.length,
    ready: readyGroups(groups, cards).length,
    perGroup: groups.map((g) => ({ groupId: g.id, cards: cardsIn(written, g.id).length })),
  };
}
