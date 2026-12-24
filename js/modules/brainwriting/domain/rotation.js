/**
 * D.Mike — Brainwriting: the way of the sheets and the numbers of the board.
 *
 * Every person starts one sheet. After each round it goes to the next person,
 * so there are as many rounds as people and every sheet is with everyone once.
 * Only ideas with a text count. Pure, no DOM, no i18n.
 */

/** @typedef {import('./model.types.js').StateFields['participants'][number]} Participant */
/** @typedef {import('./model.types.js').StateFields['ideas'][number]} Idea */

/** Ideas a person writes on a sheet in one round. */
export const IDEAS_PER_ROUND = 3;

/**
 * One sheet in one round.
 *
 * @typedef {object} SheetTurn
 * @property {string} sheetId  id of the person who started the sheet
 * @property {string} writerId  id of the person who writes on it in this round
 * @property {number} count  ideas written on it in this round
 */

/**
 * One round with all sheets.
 *
 * @typedef {object} Round
 * @property {number} round  number of the round, from 1
 * @property {number} count  ideas written in this round
 * @property {SheetTurn[]} sheets  the sheets in the order of the people
 */

/**
 * The rounds and the numbers of the whole board.
 *
 * @typedef {object} Board
 * @property {number} ideas  ideas with a text
 * @property {number} selected  selected ideas with a text
 * @property {number} capacity  ideas that fit on all sheets
 * @property {Round[]} rounds  one entry per round
 */

/**
 * Position of the person who writes on a sheet in a round.
 * @param {number} sheet position of the sheet, from 0 @param {number} round from 1 @param {number} people @returns {number}
 */
export function writerIndex(sheet, round, people) {
  return (sheet + round - 1) % people;
}

/** @param {{ text: string }} idea @returns {boolean} the idea has a text */
export const isWritten = (idea) => idea.text.trim() !== '';

/**
 * Who writes where in every round, and how many ideas there are.
 * @param {ReadonlyArray<Participant>} participants @param {ReadonlyArray<Idea>} ideas @returns {Board}
 */
export function boardOf(participants, ideas) {
  const people = participants.length;
  const written = ideas.filter(isWritten);
  const rounds = participants.map((_, i) => {
    const round = i + 1;
    const inRound = written.filter((idea) => idea.round === round);
    return {
      round,
      count: inRound.length,
      sheets: participants.map((p, sheet) => ({
        sheetId: p.id,
        writerId: participants[writerIndex(sheet, round, people)].id,
        count: inRound.filter((idea) => idea.sheetId === p.id).length,
      })),
    };
  });
  return {
    ideas: written.length,
    selected: written.filter((idea) => idea.selected).length,
    capacity: people * people * IDEAS_PER_ROUND,
    rounds,
  };
}
