/**
 * D.Mike — Affinity diagram: model.
 *
 * The question, single statements as cards, and the groups they are sorted
 * into. Numbers are derived (`board.js`). No DOM, no i18n.
 *
 * Stored: `{ _schema, topic, cards, groups, handovers }`. `handovers` keeps
 * which need of a VoC tree came from a group; an entry whose group is gone is
 * ignored, not refused.
 */
import { defineModel, command, list, object, text, number, idOf } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { cardsIn, linesOf, summarize, withKnownGroups, withMoved } from './board.js';

/** Most cards of a diagram. */
export const MAX_CARDS = 200;
/** Most groups of a diagram. */
export const MAX_GROUPS = 30;

/**
 * Lists the types the derived value uses, so the description shows their shape.
 * @typedef {import('./board.js').Summary} Summary
 * @typedef {import('./board.js').GroupCount} GroupCount
 */

/**
 * Reject with the hint `hintKey` for the user interface.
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
const distinctIds = (items) => items.every((x) => x.id !== '') && new Set(items.map((x) => x.id)).size === items.length;

/** Empty and repeated ids are renewed; the first owner keeps its id. @param {{ id: string }[]} items */
function renewIds(items) {
  const seen = new Set();
  for (const x of items) {
    if (x.id === '' || seen.has(x.id)) x.id = uid();
    seen.add(x.id);
  }
}

/** Persisted state of the affinity diagram: question, cards and groups. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** the question the statements on the cards answer */
    topic: text(),
    /** the cards; the order inside a group is the order here, without `groupId` a card is ungrouped */
    cards: list(object({ id: text(), text: text(), groupId: text({ optional: true }) }), { maxCount: 200 }),
    /** the groups in display order; the name says what the cards have in common */
    groups: list(object({ id: text(), name: text() }), { maxCount: 30 }),
    /** which need of a VoC tree came from which group; `text` is what was handed over */
    handovers: list(object({
      groupId: text(),
      instanceId: text(),
      vocId: text(),
      needId: text(),
      text: text(),
    }), { apiWrite: false }),
  },
  invariants: {
    uniqueIds: {
      fields: ['cards'],
      test(m) { return distinctIds(m.cards); },
      repair(m) { renewIds(m._v.cards); },
    },
    uniqueGroupIds: {
      fields: ['groups'],
      test(m) { return distinctIds(m.groups); },
      repair(m) { renewIds(m._v.groups); },
    },
    knownGroups: {
      fields: ['cards', 'groups'],
      test(m) { return m.cards.every((c) => c.groupId === undefined || m.groups.some((g) => g.id === c.groupId)); },
      repair(m) { m._v.cards = withKnownGroups(m._v.cards, m._v.groups); },
    },
  },
  commands: {
    addCards: command({
      params: { text: text({ trim: true, nonEmpty: true }), groupId: idOf('groups', { nullable: true, optional: true }) },
      returns: list(text()),
      run({ text: words, groupId = null }) {
        const lines = linesOf(words);
        const free = MAX_CARDS - this.cards.length;
        requireHinted('text', words, lines.length <= free, `at most ${free} more lines, ${MAX_CARDS} cards in total`, 'maxCards');
        const cards = lines.map((line) => ({ id: uid(), text: line, ...(groupId === null ? {} : { groupId }) }));
        this.cards.push(...cards);
        return cards.map((c) => c.id);
      },
    }),
    removeCard: command({
      params: { cardId: idOf('cards') },
      run({ cardId }) { this.cards = this.cards.filter((c) => c.id !== cardId); },
    }),
    moveCard: command({
      params: { cardId: idOf('cards'), groupId: idOf('groups', { nullable: true }), to: number({ integer: true, min: 0 }) },
      run({ cardId, groupId, to }) {
        const last = cardsIn(this.cards.filter((c) => c.id !== cardId), groupId).length;
        requireForm('to', to, to <= last, `0 to ${last}, the position in the target after the move`);
        this.cards = withMoved(this.cards, cardId, groupId, to);
      },
    }),
    addGroup: command({
      returns: text(),
      run() {
        requireHinted('command', 'addGroup', this.groups.length < MAX_GROUPS, `at most ${MAX_GROUPS} groups`, 'maxGroups');
        const id = uid();
        this.groups.push({ id, name: '' });
        return id;
      },
    }),
    removeGroup: command({
      params: { groupId: idOf('groups') },
      run({ groupId }) {
        const left = this.groups.filter((g) => g.id !== groupId);
        this.cards = withKnownGroups(this.cards, left);
        this.groups = left;
        if (this.handovers.some((h) => h.groupId === groupId)) this.handovers = this.handovers.filter((h) => h.groupId !== groupId);
      },
    }),
    recordHandover: command({
      params: {
        groupId: idOf('groups'),
        instanceId: text({ nonEmpty: true }),
        vocId: text({ nonEmpty: true }),
        needId: text({ nonEmpty: true }),
        text: text(),
      },
      run(marker) { this.handovers = [...this.handovers.filter((h) => h.groupId !== marker.groupId), { ...marker }]; },
    }),
  },
  derived: {
    /**
     * The numbers of the diagram: cards, groups and what can be handed over.
     * @this {import('./model.types.js').StateModel}
     * @returns {Summary}
     */
    summary() { return summarize(this.cards, this.groups); },
  },
}) {}
