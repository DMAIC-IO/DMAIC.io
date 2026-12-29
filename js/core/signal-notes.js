/**
 * Signal notes: annotations on the points of a control chart that checks its
 * points without numbered rules (rare event, short run, time weighted,
 * multivariate, transformed I-MR). One field `annotationSets` keeps one set of
 * annotations per choice of data columns; the keys inside a set are those of
 * `core/point-annotations.js` (worksheet row id, else position). Pure: the
 * view members are in `core/signal-notes-view.js`.
 *
 * Field and commands are written out in each `domain/model.js`: the build reads
 * the schema from literals (tools/build/module-gates.mjs). Their `run` calls
 * the functions of the block.
 */
import { cloneJSON } from './model.js';
import { refToKey } from './source-columns.js';
import { requireForm, requireIndex, requireKnownId } from './validate.js';
import {
  mergeAnnotation, signalLogOf, resolveAnnotations, rowOfPointIn, storedKeyAt, replaceAnnotation, requireRowKey, isPositionKey,
} from './point-annotations.js';

/** @typedef {import('./source-reader.js').Source} Source */
/** @typedef {import('./point-annotations.js').Annotation} Annotation */
/** @typedef {{ instanceId: string, sheetId: string, columnId: string }} Ref */
/** @typedef {{ refs: Ref[], annotations: Record<string, Annotation> }} AnnotationSet */
/** @typedef {{ annotationSets: any }} NotedModel */
/** @typedef {(key: string, params?: object) => string} Translate */

/**
 * The signals of a chart: `count` plotted points and one entry per signalling
 * point and check; `key` is the text key of the check in the module's texts.
 * @typedef {{ count: number, signals: Array<{ index: number, key: string }> }} Signals
 */

/**
 * One line of `signalLog`.
 * @typedef {{ index: number, rules: number[], signal: string, comment: string, date: string, user: string,
 *   excluded: boolean, acknowledged: boolean, row: string|null }} SignalNote
 */

/**
 * What a chart tells the block about itself.
 * @typedef {object} NotesConfig
 * @property {(m: any) => Ref[]} refsOf  the data columns charted now, empty without a choice; the
 *   rows behind the points are those of the first one
 * @property {(cells: any[]) => boolean} keep  whether a worksheet row (its cells in the order of
 *   `refsOf`) becomes a point; the same filter as the calculation
 * @property {(m: any, src: Source) => Signals|null} signalsOf  the signals, `null` without a result
 */

/**
 * Whether two lists name the same columns, in any order.
 * @param {readonly Ref[]} a @param {readonly Ref[]} b @returns {boolean}
 */
function sameColumns(a, b) {
  const keys = new Set(a.map(refToKey));
  return keys.size === new Set(b.map(refToKey)).size && b.every((r) => keys.has(refToKey(r)));
}

/**
 * The stored annotations of a choice of columns, by their keys.
 * @param {NotedModel} m @param {readonly Ref[]} refs
 * @returns {Record<string, Annotation>}
 */
export function storedNotes(m, refs) {
  return m.annotationSets.find((/** @type {AnnotationSet} */ s) => sameColumns(s.refs, refs))?.annotations ?? {};
}

/**
 * The field after setting or removing one annotation, as a copy; a set without
 * annotations is dropped.
 * @param {NotedModel} m @param {readonly Ref[]} refs
 * @param {number} index point, from 0
 * @param {Annotation|null} annotation `null` removes it
 * @param {string|null} row row key of the point, `null` without row ids
 * @returns {{ annotationSets: AnnotationSet[] }}
 */
export function withNote(m, refs, index, annotation, row) {
  /** @type {AnnotationSet[]} */
  const sets = cloneJSON(m.annotationSets);
  const annotations = replaceAnnotation(storedNotes(m, refs), index, annotation, row);
  const at = sets.findIndex((s) => sameColumns(s.refs, refs));
  const next = Object.keys(annotations).length ? [{ refs: at < 0 ? cloneJSON([...refs]) : sets[at].refs, annotations }] : [];
  sets.splice(at < 0 ? sets.length : at, at < 0 ? 0 : 1, ...next);
  return { annotationSets: sets };
}

/**
 * The worksheet row behind each point; `null` without columns, when one is not
 * readable or when the sheet has no row ids.
 * @param {{ values: (ref: any) => any[]|null, rowIds: (ref: any) => string[]|null }} read column reader (`sourceColumns`)
 * @param {readonly Ref[]} refs
 * @param {(cells: any[]) => boolean} keep
 * @returns {string[]|null}
 */
export function pointRows(read, refs, keep) {
  if (!refs.length) return null;
  const columns = refs.map((r) => read.values(r));
  const ids = read.rowIds(refs[0]);
  if (!ids || !columns.every(Array.isArray) || ids.length !== /** @type {any[]} */ (columns[0]).length) return null;
  const length = Math.min(...columns.map((c) => /** @type {any[]} */ (c).length));
  return ids.slice(0, length).filter((_, i) => keep(columns.map((c) => /** @type {any[]} */ (c)[i])));
}

/**
 * The signal log: one line per signalling point, ascending; the texts of
 * several checks are joined.
 * @param {Signals} signals
 * @param {Record<string, Annotation>} stored annotations of the charted columns
 * @param {string[]|null} rows worksheet row per point
 * @param {Translate} t translator of the module
 * @returns {SignalNote[]}
 */
export function signalNotesOf({ count, signals }, stored, rows, t) {
  /** @type {Map<number, string[]>} */
  const texts = new Map();
  for (const { index, key } of signals) texts.set(index, [...(texts.get(index) ?? []), t(key)]);
  return signalLogOf(signals.map(({ index }) => ({ index, ruleId: 0 })), resolveAnnotations(stored, rows).byPoint, count)
    .map((e) => ({
      ...e, rules: [], signal: (texts.get(e.index) ?? []).join(', '), row: rowOfPointIn(stored, rows, e.index),
    }));
}

/**
 * The block for one chart: the signal log and what the two model commands do.
 * @param {NotesConfig} config
 * @param {(ref: Source) => { values: (ref: any) => any[]|null, rowIds: (ref: any) => string[]|null }} columnsOf
 *   column reader of a source (`sourceColumns`)
 */
export function signalNotes({ refsOf, keep, signalsOf }, columnsOf) {
  /**
   * The stored annotations and the key a command writes under. With a reader
   * the point must exist in the current result.
   * @param {any} m @param {number} index @param {string|undefined} row @param {Source|null} src
   */
  const target = (m, index, row, src) => {
    const refs = refsOf(m);
    requireForm('index', index, refs.length > 0, 'none, no data column is chosen');
    if (src) requireIndex('index', index, signalsOf(m, src)?.count ?? 0, { existing: true });
    const stored = storedNotes(m, refs);
    const key = requireRowKey(stored, src ? pointRows(columnsOf(src), refs, keep) : null, index, row);
    return { refs, stored, key, at: storedKeyAt(stored, index, key) };
  };
  return Object.freeze({
    refsOf,
    /**
     * The signal log of a model, `null` without a result.
     * @param {any} m @param {Source} src @param {Translate} t @returns {SignalNote[]|null}
     */
    log(m, src, t) {
      const signals = signalsOf(m, src);
      if (!signals) return null;
      const refs = refsOf(m);
      return signalNotesOf(signals, storedNotes(m, refs), pointRows(columnsOf(src), refs, keep), t);
    },
    /**
     * Command `annotate`: only the given values are overwritten; an entry
     * without content is removed.
     * @param {any} m the model
     * @param {{ index: number, row?: string, comment?: string, date?: string, user?: string }} params
     * @param {Source|null} src
     */
    annotate(m, { index, row, comment, date, user }, src) {
      const { refs, stored, key, at } = target(m, index, row, src);
      const merged = mergeAnnotation(at === null ? undefined : stored[at], { comment, date, user });
      Object.assign(m, withNote(m, refs, index, merged, key));
    },
    /**
     * Command `removeAnnotation`: a point without an annotation is rejected.
     * @param {any} m the model
     * @param {{ index: number, row?: string }} params
     * @param {Source|null} src
     */
    remove(m, { index, row }, src) {
      const { refs, stored, key, at } = target(m, index, row, src);
      if (at === null) requireKnownId('index', index, Object.keys(stored).filter(isPositionKey).map(Number));
      Object.assign(m, withNote(m, refs, index, null, key));
    },
  });
}
