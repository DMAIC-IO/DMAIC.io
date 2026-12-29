/**
 * D.Mike — Brainwriting: the way of the sheets and the numbers of the board.
 *
 * Every person starts one sheet. After each round it goes to the next person,
 * so there are as many rounds as people and every sheet is with everyone once.
 * Only ideas with a text count. An idea keeps its writer when the people
 * change; without a stored writer the rotation decides. Pure, no DOM, no i18n.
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
 * @property {string} writerId  id of the person who writes or wrote on it in this round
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

/**
 * The person who writes on a sheet in a round by the rotation.
 * @param {ReadonlyArray<{ id: string }>} participants @param {string} sheetId @param {number} round
 * @returns {string} empty for an unknown sheet
 */
function rotationWriter(participants, sheetId, round) {
  const sheet = participants.findIndex((p) => p.id === sheetId);
  return sheet < 0 ? '' : participants[writerIndex(sheet, round, participants.length)].id;
}

/**
 * Id of the person who wrote an idea; possibly of somebody who has left.
 * @param {ReadonlyArray<{ id: string }>} participants @param {Pick<Idea, 'sheetId'|'round'|'writerId'>} idea @returns {string}
 */
export function writerIdOf(participants, idea) {
  return idea.writerId || rotationWriter(participants, idea.sheetId, idea.round);
}

/**
 * Id of the person who has a sheet in a round: who wrote on it, as long as
 * that person is still there, otherwise the one the rotation gives.
 * @param {ReadonlyArray<{ id: string }>} participants @param {ReadonlyArray<Idea>} ideas
 * @param {string} sheetId @param {number} round @returns {string}
 */
export function writerIdAt(participants, ideas, sheetId, round) {
  const wrote = ideas.find((i) => i.sheetId === sheetId && i.round === round && participants.some((p) => p.id === i.writerId));
  return wrote?.writerId ?? rotationWriter(participants, sheetId, round);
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
      sheets: participants.map((p) => ({
        sheetId: p.id,
        writerId: writerIdAt(participants, ideas, p.id, round),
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
