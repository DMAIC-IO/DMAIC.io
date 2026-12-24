/**
 * D.Mike — Brainwriting: model.
 *
 * The question, the people in the order in which the sheets travel, and the
 * ideas with their sheet, round and writer. The commands keep the circle as it
 * is while there are ideas, because every sheet visits everyone once; a write of
 * `participants` may change it and leaves every idea with its writer. No DOM,
 * no i18n.
 *
 * Stored: `{ _schema, question, participants, ideas, tab, activeRound }`.
 */
import { defineModel, command, list, object, text, number, boolean, oneOf, idOf } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { boardOf, IDEAS_PER_ROUND, writerIdAt, writerIdOf } from './rotation.js';

export { IDEAS_PER_ROUND };
/** Fewest people: a sheet has to go to somebody. */
export const MIN_PARTICIPANTS = 2;
/** Most people in one circle. */
export const MAX_PARTICIPANTS = 8;

/**
 * Lists the types the derived value uses, so the description shows their shape.
 * @typedef {import('./rotation.js').Board} Board
 * @typedef {import('./rotation.js').Round} Round
 * @typedef {import('./rotation.js').SheetTurn} SheetTurn
 * @typedef {import('./rotation.js').Idea} Idea
 */

/**
 * Reject with `param` and the hint `hintKey` for the user interface.
 * @param {string} param @param {unknown} value @param {boolean} ok @param {string} allowed @param {string} hintKey
 */
function requireHinted(param, value, ok, allowed, hintKey) {
  try {
    requireForm(param, value, ok, allowed);
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { hintKey });
  }
}

/** @param {ReadonlyArray<{ id: string }>} items @returns {boolean} */
function distinctIds(items) {
  return items.every((x) => x.id !== '') && new Set(items.map((x) => x.id)).size === items.length;
}

/** Empty and repeated ids are renewed; the first owner keeps its id. @param {{ id: string }[]} items */
function renewIds(items) {
  const seen = new Set();
  for (const x of items) {
    if (x.id === '' || seen.has(x.id)) x.id = uid();
    seen.add(x.id);
  }
}

/**
 * The ideas that have a place: an existing sheet, an existing round and no more than fit there.
 * @template {{ sheetId: string, round: number }} T
 * @param {ReadonlyArray<{ id: string }>} participants @param {ReadonlyArray<T>} ideas @returns {T[]}
 */
function placedIdeas(participants, ideas) {
  const sheets = new Set(participants.map((p) => p.id));
  /** @type {Map<string, number>} */
  const used = new Map();
  return ideas.filter((idea) => {
    if (!sheets.has(idea.sheetId) || idea.round > participants.length) return false;
    const place = JSON.stringify([idea.sheetId, idea.round]);
    const n = (used.get(place) ?? 0) + 1;
    used.set(place, n);
    return n <= IDEAS_PER_ROUND;
  });
}

/** Persisted state of the brainwriting: question, people and ideas. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** what ideas are sought for */
    question: text(),
    /** the people in the order in which the sheets travel; each starts one sheet */
    participants: list(object({ id: text(), name: text() }), {
      minCount: 2,
      maxCount: 8,
      default: [
        { id: 'p1', name: '' }, { id: 'p2', name: '' }, { id: 'p3', name: '' },
        { id: 'p4', name: '' }, { id: 'p5', name: '' }, { id: 'p6', name: '' },
      ],
    }),
    /**
     * the ideas in the order of entry; `sheetId` is the id of the person who started the sheet,
     * `writerId` of the one who wrote the idea. Without it the rotation decides (`writerIdOf`).
     */
    ideas: list(object({
      id: text(),
      sheetId: text(),
      round: number({ integer: true, min: 1, max: 8, default: 1 }),
      text: text(),
      selected: boolean(),
      writerId: text({ optional: true }),
    }), { maxCount: 192 }),
  },
  view: {
    /** collecting and selecting are apart, so nothing is judged too early */
    tab: oneOf(['collect', 'select']),
    /** the shown round */
    activeRound: number({ integer: true, min: 1, max: 8, default: 1 }),
  },
  invariants: {
    uniqueIds: {
      fields: ['participants', 'ideas'],
      test(m) { return distinctIds(m.participants) && distinctIds(m.ideas); },
      repair(m) {
        renewIds(m._v.participants);
        renewIds(m._v.ideas);
      },
    },
    knownPlaces: {
      fields: ['ideas', 'participants'],
      test(m) { return placedIdeas(m.participants, m.ideas).length === m.ideas.length; },
      repair(m) { m._v.ideas = placedIdeas(m._v.participants, m._v.ideas); },
    },
  },
  commands: {
    addIdea: command({
      params: { sheetId: idOf('participants'), round: number({ integer: true, min: 1, max: 8 }), text: text() },
      returns: text(),
      run({ sheetId, round, text: words }) {
        const rounds = this.participants.length;
        requireForm('round', round, round <= rounds, `1 to ${rounds}, one round per person`);
        const there = this.ideas.filter((i) => i.sheetId === sheetId && i.round === round).length;
        requireHinted('text', words, there < IDEAS_PER_ROUND, `at most ${IDEAS_PER_ROUND} ideas per sheet and round`, 'maxIdeas');
        const id = uid();
        this.ideas.push({ id, sheetId, round, text: words, selected: false, writerId: writerIdAt(this.participants, this.ideas, sheetId, round) });
        return id;
      },
    }),
    removeIdea: command({
      params: { ideaId: idOf('ideas') },
      run({ ideaId }) { this.ideas = this.ideas.filter((i) => i.id !== ideaId); },
    }),
    addParticipant: command({
      returns: text(),
      run() {
        this.requireOpenCircle('addParticipant');
        requireHinted('command', 'addParticipant', this.participants.length < MAX_PARTICIPANTS, `at most ${MAX_PARTICIPANTS} people`, 'maxParticipants');
        const id = uid();
        this.participants.push({ id, name: '' });
        return id;
      },
    }),
    removeParticipant: command({
      params: { participantId: idOf('participants') },
      run({ participantId }) {
        this.requireOpenCircle('removeParticipant');
        requireHinted('command', 'removeParticipant', this.participants.length > MIN_PARTICIPANTS, `at least ${MIN_PARTICIPANTS} people`, 'minParticipants');
        this.participants = this.participants.filter((p) => p.id !== participantId);
        this.activeRound = Math.min(this.activeRound, this.participants.length);
      },
    }),
  },
  derived: {
    /**
     * Who writes on which sheet in every round, and the numbers of ideas.
     * @this {import('./model.types.js').StateModel}
     * @returns {Board}
     */
    board() { return boardOf(this.participants, this.ideas); },
  },
}) {
  /** @returns {{ id: string, name: string }[]} the people in the order in which the sheets travel */
  get participants() { return super.participants; }

  /**
   * Every write of the people passes here, loading and undo do not. Ideas
   * without a writer first get the one of the circle so far; a circle that will
   * be refused writes nothing down.
   */
  set participants(next) {
    const before = this.participants;
    super.participants = next;
    const { participants, ideas } = this;
    if (ideas.every((/** @type {Idea} */ i) => i.writerId)) return;
    if (!distinctIds(participants) || placedIdeas(participants, ideas).length < ideas.length) return;
    this.ideas = ideas.map((/** @type {Idea} */ i) => ({ ...i, writerId: writerIdOf(before, i) }));
  }

  /** Reject a change of the circle while ideas depend on its order. @param {string} name the command */
  requireOpenCircle(name) {
    requireHinted('command', name, this.ideas.length === 0, 'only without ideas; remove all ideas first', 'circleLocked');
  }
}
