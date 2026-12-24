/**
 * D.Mike — Brainwriting: blank sheets for paper (view part).
 *
 * One landscape page per person: the question, whose sheet it is, and a row per
 * round with the writer and three empty fields. The pages are one element under
 * `body` that only the print shows (style.css); it goes when the print is done.
 */
import { IDEAS_PER_ROUND } from '../domain/rotation.js';

/** @typedef {import('../domain/rotation.js').Round} Round */
/** @typedef {import('../domain/rotation.js').SheetTurn} SheetTurn */

const ROOT = 'brainwriting-print';

/**
 * An element with a text and children.
 * @param {string} tag @param {string} name class behind the block, empty for none @param {string} [words] @param {Node[]} [children]
 * @returns {HTMLElement}
 */
function node(tag, name, words = '', children = []) {
  const el = document.createElement(tag);
  if (name) el.className = `${ROOT}__${name}`;
  if (words) el.textContent = words;
  el.append(...children);
  return el;
}

/** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
export const printView = () => {
  /** @type {HTMLElement|null} */
  let pages = null;
  const clear = () => {
    pages?.remove();
    pages = null;
    window.removeEventListener('afterprint', clear);
  };
  return {
    destroy() { clear(); },

    /** The page of one person. @param {string} sheetId @returns {HTMLElement} */
    blankSheet(sheetId) {
      const ideas = Array.from({ length: IDEAS_PER_ROUND }, (_, i) => i + 1);
      const head = node('tr', '', '', [
        node('th', 'round', this.t('round')),
        node('th', 'writer', this.t('writer')),
        ...ideas.map((n) => node('th', '', this.t('printIdea', { n }))),
      ]);
      const rows = this.board.rounds.map((/** @type {Round} */ r) => {
        const turn = /** @type {SheetTurn} */ (r.sheets.find((s) => s.sheetId === sheetId));
        return node('tr', '', '', [node('td', '', String(r.round)), node('td', '', this.nameOf(turn.writerId)), ...ideas.map(() => node('td', ''))]);
      });
      return node('section', 'sheet', '', [
        node('h1', 'question', this.model.question.trim() || this.t('name')),
        node('p', 'owner', this.sheetTitle(sheetId)),
        node('table', 'table', '', [node('thead', '', '', [head]), node('tbody', '', '', rows)]),
        node('p', 'rule', this.t('roundRule')),
      ]);
    },
    /** Open the print dialog with one page per person. */
    printBlankSheets() {
      clear();
      pages = document.createElement('div');
      pages.className = ROOT;
      pages.append(...this.model.participants.map((/** @type {{ id: string }} */ p) => this.blankSheet(p.id)));
      document.body.append(pages);
      window.addEventListener('afterprint', clear);
      window.print();
    },
  };
};
