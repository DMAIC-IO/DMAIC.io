/**
 * D.Mike — Project closure: table and tree of the export. Pure; `t` is the
 * translator of the module.
 */
import { summarize } from '../domain/checklist.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../domain/checklist.js').Point} Point
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/** The text of a point: a provided one from the language files. @param {Pick<Point, 'key'|'text'>} p @param {Translate} t @returns {string} */
export const pointText = (p, t) => (p.key === '' ? p.text : t(`points.${p.key}`));

/**
 * One row per point.
 * @param {Model} m @param {Translate} t @returns {string[][]|null} null without points
 */
export function toRows(m, t) {
  if (m.points.length === 0) return null;
  return [[t('point'), t('status'), t('note')], ...m.points.map((p) => [pointText(p, t), t(`status_${p.status}`), p.note])];
}

/**
 * The checklist for the table menu, without points `null`.
 * @param {Model} m @param {Translate} t
 * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
 */
export function checklistTable(m, t) {
  if (m.points.length === 0) return null;
  return {
    title: t('checklist'),
    columns: ['point', 'status', 'note'].map((key) => ({ label: t(key), type: /** @type {const} */ ('text') })),
    rows: m.points.map((p) => [pointText(p, t), t(`status_${p.status}`), p.note || null]),
  };
}

/**
 * The open topics for the table menu, dates as ISO; without topics `null`.
 * @param {Model} m @param {Translate} t
 * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
 */
export function topicTable(m, t) {
  if (m.topics.length === 0) return null;
  return {
    title: t('topics'),
    columns: ['topic', 'person', 'due'].map((key) => ({ label: t(key), type: /** @type {const} */ ('text') })),
    rows: m.topics.map((x) => [x.text, x.person || null, x.due || null]),
  };
}

/**
 * Content and numbers for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { subject, handedOverBy, processOwner, points, acceptance, topics } = m;
  return JSON.parse(JSON.stringify({ subject, handedOverBy, processOwner, points, acceptance, topics, summary: summarize(m) }));
}
