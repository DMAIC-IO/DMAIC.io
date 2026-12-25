/**
 * D.Mike — Project closure: model.
 *
 * The points to settle before a project ends, the acceptance by the process
 * owner and the topics that stay open. Numbers and state are derived
 * (`checklist.js`). No DOM, no i18n.
 *
 * Stored: `{ _schema, subject, handedOverBy, processOwner, points, acceptance,
 * topics, handovers }`. A provided point is stored by its `key`; its text comes
 * from the language files. `handovers` keeps which task came from a topic; an
 * entry whose topic is gone is ignored, not refused.
 */
import { defineModel, command, list, object, text, oneOf, date, idOf } from '../../../core/model.js';
import { requireForm } from '../../../core/validate.js';
import { uid } from '../../../core/uid.js';
import { obstacleOf, summarize } from './checklist.js';

/** The provided points in display order. */
export const POINT_KEYS = Object.freeze(['goal', 'benefit', 'controlPlan', 'reaction', 'documents', 'training', 'access', 'lessons', 'team']);
/** Most points, and most open topics, of a closure. */
export const MAX_ROWS = 50;

/**
 * Names the type the derived value uses, so the description shows its shape.
 * @typedef {import('./checklist.js').Summary} Summary
 */

/** What an agent reads when `accept` refuses. */
const OBSTACLES = Object.freeze({
  acceptNeedsPoint: 'at least one point',
  acceptOpen: 'no point with status open',
  acceptUnexplained: 'a note on every point with status notApplicable',
  acceptNeedsOwner: 'a processOwner',
  acceptOtherOwner: 'the processOwner who accepted',
});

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

/** @param {ReadonlyArray<string>} values @returns {boolean} */
const distinct = (values) => new Set(values).size === values.length;
/** @param {ReadonlyArray<{ id: string }>} items @returns {boolean} */
const distinctIds = (items) => items.every((x) => x.id !== '') && distinct(items.map((x) => x.id));
/** @param {ReadonlyArray<{ key: string }>} points @returns {string[]} */
const keysOf = (points) => points.map((p) => p.key).filter((k) => k !== '');

/** Empty and repeated ids are renewed; the first owner keeps its id. @param {{ id: string }[]} items */
function renewIds(items) {
  const seen = new Set();
  for (const x of items) {
    if (x.id === '' || seen.has(x.id)) x.id = uid();
    seen.add(x.id);
  }
}

/** Persisted state of the project closure: checklist, acceptance and open topics. */
export class State extends defineModel({
  version: '1.0',
  fields: {
    /** what is handed over, usually the improved process */
    subject: text(),
    handedOverBy: text(),
    processOwner: text(),
    /** the checklist; `key` names a provided point and is empty for an own one, which has a `text` */
    points: list(object({
      id: text(),
      key: oneOf(['', 'goal', 'benefit', 'controlPlan', 'reaction', 'documents', 'training', 'access', 'lessons', 'team']),
      text: text(),
      status: oneOf(['open', 'done', 'notApplicable']),
      note: text(),
    }), {
      maxCount: 50,
      default: [
        { id: 'goal', key: 'goal', text: '', status: 'open', note: '' },
        { id: 'benefit', key: 'benefit', text: '', status: 'open', note: '' },
        { id: 'controlPlan', key: 'controlPlan', text: '', status: 'open', note: '' },
        { id: 'reaction', key: 'reaction', text: '', status: 'open', note: '' },
        { id: 'documents', key: 'documents', text: '', status: 'open', note: '' },
        { id: 'training', key: 'training', text: '', status: 'open', note: '' },
        { id: 'access', key: 'access', text: '', status: 'open', note: '' },
        { id: 'lessons', key: 'lessons', text: '', status: 'open', note: '' },
        { id: 'team', key: 'team', text: '', status: 'open', note: '' },
      ],
    }),
    /** who accepted and when; written by `accept` and `revokeAcceptance` only */
    acceptance: object({ date: date(), processOwner: text() }, { nullable: true, apiWrite: false }),
    /** what stays open after the project */
    topics: list(object({ id: text(), text: text(), person: text(), due: date({ empty: true }) }), { maxCount: 50 }),
    /** which task came from which topic; `text`, `person` and `due` are what was handed over */
    handovers: list(object({
      topicId: text(),
      instanceId: text(),
      itemId: text(),
      text: text(),
      person: text(),
      due: date({ empty: true }),
    }), { apiWrite: false }),
  },
  invariants: {
    uniquePointIds: {
      fields: ['points'],
      test(m) { return distinctIds(m.points); },
      repair(m) { renewIds(m._v.points); },
    },
    uniqueKeys: {
      fields: ['points'],
      test(m) { return distinct(keysOf(m.points)); },
      repair(m) {
        const seen = new Set();
        m._v.points = m._v.points.filter((/** @type {{ key: string }} */ p) => p.key === '' || (!seen.has(p.key) && seen.add(p.key)));
      },
    },
    uniqueTopicIds: {
      fields: ['topics'],
      test(m) { return distinctIds(m.topics); },
      repair(m) { renewIds(m._v.topics); },
    },
  },
  commands: {
    addPoint: command({
      params: { text: text({ trim: true, nonEmpty: true }) },
      returns: text(),
      run({ text: words }) {
        requireHinted('text', words, this.points.length < MAX_ROWS, `at most ${MAX_ROWS} points`, 'maxPoints');
        const id = uid();
        this.points.push({ id, key: '', text: words, status: 'open', note: '' });
        return id;
      },
    }),
    removePoint: command({
      params: { pointId: idOf('points') },
      run({ pointId }) { this.points = this.points.filter((p) => p.id !== pointId); },
    }),
    accept: command({
      params: { date: date() },
      run({ date: day }) {
        requireHinted('command', 'accept', this.acceptance === null, 'a closure without an acceptance; call revokeAcceptance first', 'alreadyAccepted');
        const obstacle = obstacleOf(this);
        if (obstacle) requireHinted('command', 'accept', false, OBSTACLES[obstacle.key], 'notReady');
        this.acceptance = { date: day, processOwner: this.processOwner.trim() };
      },
    }),
    revokeAcceptance: command({
      run() { this.acceptance = null; },
    }),
    addTopic: command({
      params: { text: text({ trim: true, nonEmpty: true }) },
      returns: text(),
      run({ text: words }) {
        requireHinted('text', words, this.topics.length < MAX_ROWS, `at most ${MAX_ROWS} topics`, 'maxTopics');
        const id = uid();
        this.topics.push({ id, text: words, person: '', due: '' });
        return id;
      },
    }),
    removeTopic: command({
      params: { topicId: idOf('topics') },
      run({ topicId }) {
        this.topics = this.topics.filter((x) => x.id !== topicId);
        if (this.handovers.some((h) => h.topicId === topicId)) this.handovers = this.handovers.filter((h) => h.topicId !== topicId);
      },
    }),
    recordHandover: command({
      params: {
        topicId: idOf('topics'),
        instanceId: text({ nonEmpty: true }),
        itemId: text({ nonEmpty: true }),
        text: text(),
        person: text(),
        due: date({ empty: true }),
      },
      run(marker) { this.handovers = [...this.handovers.filter((h) => h.topicId !== marker.topicId), { ...marker }]; },
    }),
  },
  derived: {
    /**
     * The numbers of the closure and where it stands.
     * @this {import('./model.types.js').StateModel}
     * @returns {Summary}
     */
    summary() { return summarize(this); },
  },
}) {}
