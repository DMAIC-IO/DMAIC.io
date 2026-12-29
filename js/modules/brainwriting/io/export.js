/**
 * D.Mike — Brainwriting: exports.
 *
 * The written ideas with sheet, round and writer as a table, the content with
 * its board and points as a tree. Pure; `t` is the translator of the module.
 */
import { boardOf, isWritten, writerIdOf } from '../domain/rotation.js';
import { pointsOf, votesOf } from '../domain/votes.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/**
 * The name of a person; the placeholder while it is empty.
 * @param {ReadonlyArray<{ name: string }>} participants @param {number} index @param {Translate} t @returns {string}
 */
export function participantName(participants, index, t) {
  return participants[index]?.name.trim() || t('unnamedParticipant', { n: index + 1 });
}

/**
 * The name of the person who wrote an idea; somebody who has left has none.
 * @param {ReadonlyArray<{ id: string, name: string }>} participants
 * @param {import('../domain/rotation.js').Idea} idea @param {Translate} t @returns {string}
 */
export function writerName(participants, idea, t) {
  const id = writerIdOf(participants, idea);
  const index = participants.findIndex((p) => p.id === id);
  return index < 0 ? t('formerParticipant') : participantName(participants, index, t);
}

/**
 * The name of a group; the placeholder while it is empty.
 * @param {ReadonlyArray<{ id: string, name: string }>} groups @param {string|undefined} id @param {Translate} t
 * @returns {string} empty without a group
 */
export function groupName(groups, id, t) {
  const index = groups.findIndex((g) => g.id === id);
  return index < 0 ? '' : groups[index].name.trim() || t('unnamedGroup', { n: index + 1 });
}

/**
 * The written ideas; null without any. Points and group are columns once used.
 * @param {Model} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function ideaTable(m, t) {
  const { participants, groups } = m;
  const written = m.ideas.filter(isWritten);
  if (written.length === 0) return null;
  const hasPoints = written.some((i) => pointsOf(i) > 0);
  const hasGroups = written.some((i) => i.groupId !== undefined);
  return {
    title: t('tableTitle'),
    columns: [
      { label: t('selected'), type: 'text' },
      { label: t('idea'), type: 'text' },
      { label: t('sheet'), type: 'text' },
      { label: t('round'), type: 'numeric' },
      { label: t('writer'), type: 'text' },
      ...(hasPoints ? [{ label: t('points'), type: /** @type {const} */ ('numeric') }] : []),
      ...(hasGroups ? [{ label: t('group'), type: /** @type {const} */ ('text') }] : []),
    ],
    rows: written.map((idea) => {
      const sheet = participants.findIndex((p) => p.id === idea.sheetId);
      return [
        idea.selected ? t('yes') : '', idea.text, participantName(participants, sheet, t), idea.round,
        writerName(participants, idea, t),
        ...(hasPoints ? [pointsOf(idea)] : []),
        ...(hasGroups ? [groupName(groups, idea.groupId, t)] : []),
      ];
    }),
  };
}

/**
 * The table as rows with a header for the file export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) {
  const table = ideaTable(m, t);
  return table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];
}

/**
 * Content, board and points for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { question, participants, ideas, pointsPerPerson, groups } = m;
  return JSON.parse(JSON.stringify({
    question, participants, ideas, pointsPerPerson, groups, board: boardOf(participants, ideas), votes: votesOf(m),
  }));
}
