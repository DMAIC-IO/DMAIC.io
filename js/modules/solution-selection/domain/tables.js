/**
 * D.Mike — Solution selection: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { namesOf } from './names.js';
import { sensitivity } from './sensitivity.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {import('./sensitivity.js').Flip} Flip
 * @typedef {(key: string, params?: Record<string, any>) => string} T
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * Per weighted criterion the nearest weights that change the leader.
 * @param {import('./model.types.js').StateModel} m
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without the weighted sum or with fewer than two ranked solutions
 */
export function sensitivityTable(m, t) {
  const rows = sensitivity(m);
  if (!rows) return null;
  const names = namesOf(m, t);
  /** @param {Flip|null} flip @returns {[number|null, string|null]} */
  const cells = (flip) => (flip ? [flip.weight, flip.leaderIds.map(names.alternative).join(', ')] : [null, null]);
  return {
    title: t('sensitivityTitle'),
    columns: [
      { key: 'criterion', label: t('criterion'), type: 'text' },
      numeric('weight', t('weight')),
      numeric('lowerWeight', t('flipLower')), { key: 'lowerLeaders', label: t('exportLowerLeaders'), type: 'text' },
      numeric('higherWeight', t('flipHigher')), { key: 'higherLeaders', label: t('exportHigherLeaders'), type: 'text' },
    ],
    rows: rows.map((r) => [names.criterion(r.criterionId), r.weight, ...cells(r.lower), ...cells(r.higher)]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  sensitivity: ({ model, t }) => sensitivityTable(model, t),
};
