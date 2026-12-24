/**
 * D.Mike — Brainwriting: points and groups (view part).
 *
 * One person gives points at a time. The list of an idea offers only what this
 * person has left, so the budget cannot be exceeded here.
 */
import { MAX_GROUPS } from '../domain/model.js';
import { sortedIdeas } from '../domain/votes.js';
import { groupName } from '../io/export.js';

/** @typedef {import('../domain/rotation.js').Idea} Idea */
/** @typedef {import('../domain/votes.js').VoterPoints} VoterPoints */
/** @typedef {import('../domain/votes.js').IdeaPoints} IdeaPoints */
/** @typedef {import('../domain/votes.js').GroupPoints} GroupPoints */

/** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
export const votesView = () => ({
  sorts: ['entry', 'points'],
  /** The ideas in the order to show. @returns {Idea[]} */
  get rows() { return sortedIdeas(this.model.ideas, this.model.sort); },

  // ─── Points ───────────────────────────────────────────
  /** Whose points are being given; the stored person may have left. @returns {VoterPoints} */
  get voter() {
    return this.votes.voters.find((/** @type {VoterPoints} */ v) => v.participantId === this.model.voterId) ?? this.votes.voters[0];
  },
  /** @param {string} id @returns {boolean} */
  isVoter(id) { return this.voter.participantId === id; },
  get pointsLeftText() { return this.t('pointsLeft', { n: this.voter.left, max: this.model.pointsPerPerson }); },
  /** Points of the shown person. Read by id: a loop entry may be older than the model. @param {string} id @returns {number} */
  ownPoints(id) {
    return this.model.ideas.find((/** @type {Idea} */ i) => i.id === id)?.points?.[this.voter.participantId] ?? 0;
  },
  /** What the shown person can give to an idea. @param {string} id @returns {number[]} */
  pointChoices(id) { return Array.from({ length: this.ownPoints(id) + this.voter.left + 1 }, (_, n) => n); },
  /** @param {string} id @param {number} n @returns {boolean} */
  isOwnPoints(id, n) { return this.ownPoints(id) === n; },
  /** @param {string} ideaId @param {Event} event the points select changed */
  pointsChanged(ideaId, event) {
    const points = Number(/** @type {HTMLSelectElement} */ (event.target).value);
    this.model.setPoints({ ideaId, participantId: this.voter.participantId, points });
  },
  /** Points of all people. @param {string} id @returns {number} */
  totalPoints(id) { return this.votes.ideas.find((/** @type {IdeaPoints} */ i) => i.ideaId === id)?.points ?? 0; },
  /** @param {string} id @returns {string} */
  pointsLabel(id) {
    return this.t('pointsFor', { name: this.nameOf(this.voter.participantId), idea: this.model.ideas.find((/** @type {Idea} */ i) => i.id === id)?.text ?? '' });
  },

  // ─── Groups ───────────────────────────────────────────
  get hasGroups() { return this.model.groups.length > 0; },
  /** @returns {string} why no group can be added; empty when one can */
  get groupBlocked() { return this.model.groups.length >= MAX_GROUPS ? this.t('maxGroups') : ''; },
  get isGroupBlocked() { return this.groupBlocked !== ''; },
  /** @param {string} id @returns {string} */
  groupLabel(id) { return groupName(this.model.groups, id, this.t); },
  /** @param {number} index @returns {string} */
  groupPlaceholder(index) { return this.t('unnamedGroup', { n: index + 1 }); },
  /** @param {string} id @returns {string} */
  groupSums(id) {
    const g = this.votes.groups.find((/** @type {GroupPoints} */ x) => x.groupId === id);
    return g ? this.t('groupSums', { ideas: g.ideas, points: g.points }) : '';
  },
  /** @param {string} ideaId @param {string} groupId empty for none @returns {boolean} */
  isInGroup(ideaId, groupId) {
    return (this.model.ideas.find((/** @type {Idea} */ i) => i.id === ideaId)?.groupId ?? '') === groupId;
  },
  /** @param {string} ideaId @param {Event} event the group select changed */
  groupChanged(ideaId, event) {
    this.model.setGroup({ ideaId, groupId: /** @type {HTMLSelectElement} */ (event.target).value || null });
  },
  /** Append a group and focus the name. */
  addGroupAndFocus() {
    const id = this.model.addGroup({});
    this.$nextTick(() => {
      /** @type {HTMLElement|null} */ (this.$root.querySelector(`[data-group="${id}"] [data-field="group-name"]`))?.focus();
    });
  },
});
