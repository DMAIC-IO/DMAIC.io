/**
 * D.Mike — Affinity diagram: exports.
 *
 * The cards with their group as a table, the content with its numbers as a
 * tree. Pure; `t` is the translator of the module.
 */
import { cardsIn, isWritten, summarize } from '../domain/board.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/**
 * The name of a group; the placeholder while it is empty.
 * @param {{ name: string }} group @param {number} index @param {Translate} t @returns {string}
 */
export const groupName = (group, index, t) => group.name.trim() || t('unnamedGroup', { n: index + 1 });

/**
 * One row per written card, the groups in order and the ungrouped cards last;
 * a group without a card has one row.
 * @param {Model} m @param {Translate} t @returns {string[][]|null} null without cards and groups
 */
export function toRows(m, t) {
  const written = m.cards.filter(isWritten);
  if (written.length === 0 && m.groups.length === 0) return null;
  const grouped = m.groups.flatMap((g, i) => {
    const name = groupName(g, i, t);
    const cards = cardsIn(written, g.id);
    return cards.length > 0 ? cards.map((c) => [name, c.text]) : [[name, '']];
  });
  return [[t('group'), t('card')], ...grouped, ...cardsIn(written, null).map((c) => [t('ungrouped'), c.text])];
}

/**
 * Content and numbers for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { topic, cards, groups } = m;
  return JSON.parse(JSON.stringify({ topic, cards, groups, summary: summarize(cards, groups) }));
}
