/**
 * D.Mike — chart editor: sorting the legend entries (editor-legend.js)
 *
 * Attaches the core gesture `legendEntry` to the editor panel. The panel stays
 * while its sections are rebuilt, so after a keyboard move the core finds the
 * handle of the moved entry again (`data-id`). While moving only the target row
 * is marked; the drop writes once (one undo step).
 */
import { attachGesture } from '../interaction/attach.js';
import { legendEntry } from './interaction/legend-entry.js';

/** Class of the row the entry would land on. */
const TARGET = 'is-drop-target';

/**
 * A copy of `keys` with the entry at `from` moved to index `to`.
 * @param {string[]} keys
 * @param {number} from
 * @param {number} to - index after the move
 * @returns {string[]} the same list when nothing moves
 */
export function moveKey(keys, from, to) {
  if (from === to || from < 0 || to < 0 || from >= keys.length || to >= keys.length) return keys;
  const next = keys.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * @param {HTMLElement} inner - editor panel; its rows come from `edLegendSection`
 * @param {{ onReorder: (keys: string[]) => void, t: (key: string, params?: object) => string,
 *   notify?: (message: string, type: string) => void }} opts
 *   onReorder gets the new key list; t resolves full keys (`common.gesture.*`)
 * @returns {(() => void) & { cancel: () => void }} detach, see `attachGesture`
 */
export function attachLegendGesture(inner, { onReorder, t, notify }) {
  const rows = () => /** @type {HTMLElement[]} */ ([...inner.querySelectorAll('.dmike-chart-ed-legend-row')]);
  const host = {
    /** @param {{ index: number }|null} pos */
    setPreview(pos) {
      rows().forEach((row, i) => row.classList.toggle(TARGET, i === pos?.index));
    },
  };
  const env = {
    /** @param {string} name @param {{ from: number, to: number }} args */
    execute(name, { from, to }) {
      if (name !== 'legend.moveEntry') throw new Error(`unknown command ${name}`);
      const keys = rows().map((row) => row.dataset.id ?? '');
      const next = moveKey(keys, from, to);
      if (next !== keys) onReorder(next);
    },
    t,
    notify,
    errorText: (/** @type {unknown} */ err) => (err instanceof Error ? err.message : String(err)),
  };
  return attachGesture(inner, legendEntry, host, env);
}
