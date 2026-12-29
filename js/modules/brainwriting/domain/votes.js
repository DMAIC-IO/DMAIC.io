/**
 * D.Mike — Brainwriting: points per person and groups of similar ideas.
 *
 * Everybody spreads the same number of points over the ideas, several on one if
 * they like. Points inform the selection, they do not set it. Only ideas with a
 * text count in the sums; what a person has given counts everywhere. Pure, no
 * DOM, no i18n.
 */
import { isWritten } from './rotation.js';

/** @typedef {import('./rotation.js').Idea} Idea */
/** @typedef {import('./model.types.js').StateFields} StateFields */

/**
 * The points of one person.
 *
 * @typedef {object} VoterPoints
 * @property {string} participantId  id of the person
 * @property {number} given  points given to ideas
 * @property {number} left  points still to give
 */

/**
 * The points of one idea.
 *
 * @typedef {object} IdeaPoints
 * @property {string} ideaId  id of the idea
 * @property {number} points  points of all people together
 */

/**
 * The sums of one group.
 *
 * @typedef {object} GroupPoints
 * @property {string} groupId  id of the group
 * @property {number} ideas  ideas with a text in the group
 * @property {number} points  points of these ideas
 */

/**
 * Points per person, per idea and per group.
 *
 * @typedef {object} Votes
 * @property {VoterPoints[]} voters  one entry per person
 * @property {IdeaPoints[]} ideas  one entry per idea with a text, in the order of entry
 * @property {GroupPoints[]} groups  one entry per group
 */

/** @param {Pick<Idea, 'points'>} idea @returns {number} points of all people together */
export const pointsOf = (idea) => Object.values(idea.points ?? {}).reduce((sum, n) => sum + n, 0);

/**
 * Points a person has given.
 * @param {ReadonlyArray<Pick<Idea, 'points'>>} ideas @param {string} participantId @returns {number}
 */
export function givenBy(ideas, participantId) {
  return ideas.reduce((sum, i) => sum + (i.points?.[participantId] ?? 0), 0);
}

/**
 * Nobody has given more points than allowed, also nobody who has left.
 * @param {ReadonlyArray<Idea>} ideas @param {number} budget @returns {boolean}
 */
export function withinBudget(ideas, budget) {
  const people = new Set(ideas.flatMap((i) => Object.keys(i.points ?? {})));
  return [...people].every((id) => givenBy(ideas, id) <= budget);
}

/**
 * The ideas without the points beyond the budget; the first ideas keep theirs.
 * @param {ReadonlyArray<Idea>} ideas @param {number} budget @returns {Idea[]}
 */
export function cutToBudget(ideas, budget) {
  /** @type {Map<string, number>} */
  const given = new Map();
  return ideas.map((idea) => {
    if (!idea.points) return idea;
    /** @type {[string, number][]} */
    const kept = [];
    for (const [id, n] of Object.entries(idea.points)) {
      const before = given.get(id) ?? 0;
      const points = Math.min(n, budget - before);
      given.set(id, before + points);
      if (points > 0) kept.push([id, points]);
    }
    const { points: _, ...rest } = idea;
    return kept.length > 0 ? { ...rest, points: Object.fromEntries(kept) } : rest;
  });
}

/**
 * The ideas in the order to show; ideas with equal points keep the order of entry.
 * @template {Idea} T
 * @param {ReadonlyArray<T>} ideas @param {'entry'|'points'} sort @returns {T[]}
 */
export function sortedIdeas(ideas, sort) {
  return sort === 'points' ? [...ideas].sort((a, b) => pointsOf(b) - pointsOf(a)) : [...ideas];
}

/**
 * The sums of points per person, idea and group.
 * @param {Pick<StateFields, 'participants'|'ideas'|'groups'|'pointsPerPerson'>} state @returns {Votes}
 */
export function votesOf({ participants, ideas, groups, pointsPerPerson }) {
  const written = ideas.filter(isWritten);
  return {
    voters: participants.map((p) => {
      const given = givenBy(ideas, p.id);
      return { participantId: p.id, given, left: pointsPerPerson - given };
    }),
    ideas: written.map((i) => ({ ideaId: i.id, points: pointsOf(i) })),
    groups: groups.map((g) => {
      const members = written.filter((i) => i.groupId === g.id);
      return { groupId: g.id, ideas: members.length, points: members.reduce((sum, i) => sum + pointsOf(i), 0) };
    }),
  };
}
