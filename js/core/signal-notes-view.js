/**
 * Signal notes in the interface: the list below a control chart
 * (`signal-notes.view.part.html`) and what the command `setAnnotation` behind
 * the dialog does (its parameters are literal in the module's viewmodel).
 * Storage and model commands: `core/signal-notes.js`.
 *
 *   view: [signalNotesView, (ctx) => ({ … })],
 *
 * The dialog form (`x-ref="annForm"`) stays in the module's template: its help
 * anchors are literal keys of the module. Read from `this`: `signalLog`, `t`.
 */
import { setFields } from './model.js';
import { mergeAnnotation, userNameOf, requireRowKey, storedKeyAt } from './point-annotations.js';
import { storedNotes, withNote } from './signal-notes.js';
import { requireForm, requireKnownId } from './validate.js';
import { todayISO, dateLabel } from './local-date.js';

/** @typedef {import('./signal-notes.js').SignalNote} SignalNote */

/**
 * Whether a line of the log carries an annotation.
 * @param {SignalNote|undefined} e @returns {boolean}
 */
const isNoted = (e) => Boolean(e && (e.comment || e.date || e.user));

/**
 * The start values of the dialog: the annotation of the point, else today and
 * the user name from the settings.
 * @param {any} vm viewmodel @param {number|null|undefined} index point, from 0
 * @returns {{ comment: string, date: string, user: string }}
 */
export function currentNote(vm, index) {
  const e = (vm.signalLog ?? []).find((/** @type {SignalNote} */ x) => x.index === index);
  if (e && isNoted(e)) return { comment: e.comment, date: e.date, user: e.user };
  return { comment: '', date: todayISO(), user: userNameOf(vm._ui?.services?.stateManager) };
}

/**
 * Saves the dialog. Accepts signalling points only; a new point saved without
 * a comment stores nothing, so the prefilled date and user alone never create
 * an annotation.
 * @param {any} vm viewmodel
 * @param {{ refsOf: (m: any) => any[] }} notes the block of the chart (`signalNotes`)
 * @param {{ index: number, row?: string, comment: string, date?: string, user?: string }} params
 */
export function saveNote(vm, notes, { index, row, comment, date, user }) {
  /** @type {SignalNote[]} */
  const log = vm.signalLog ?? [];
  requireKnownId('index', index, log.map((e) => e.index));
  const e = /** @type {SignalNote} */ (log.find((x) => x.index === index));
  // The rows may have moved while the dialog was open.
  if (row !== undefined && e.row !== null) {
    requireForm('row', row, row === e.row, `the row of point ${index} as read() reports it in signalLog[].row: ${e.row}`);
  }
  const refs = notes.refsOf(vm.model);
  const stored = storedNotes(vm.model, refs);
  const key = e.row ?? requireRowKey(stored, null, index, row);
  const at = storedKeyAt(stored, index, key);
  const merged = mergeAnnotation(at === null ? undefined : stored[at], { comment, date, user });
  setFields(vm.model, withNote(vm.model, refs, index, at === null && !comment ? null : merged, key));
}

/**
 * The members `signal-notes.view.part.html` expects.
 * @param {any} ctx context of the view block
 */
export function signalNotesView(ctx) {
  return {
    /**
     * The lines of the list: signal, comment, date and user.
     * @this {any}
     * @returns {Array<{ index: number, row: string|null, idx: string, signal: string, noted: boolean, comment: string, meta: string }>}
     */
    get signalRows() {
      const lang = ctx.i18n.getLanguage();
      return (this.signalLog ?? []).map((/** @type {SignalNote} */ e) => ({
        index: e.index, row: e.row, idx: this.t('common.pointLabel', { n: e.index + 1 }), signal: e.signal,
        noted: isNoted(e), comment: e.comment, meta: [e.date ? dateLabel(e.date, lang) : '', e.user].filter(Boolean).join(' · '),
      }));
    },
    /** Heading of the list with the number of signals. @this {any} @returns {string} */
    get signalNotesTitle() { return this.t('common.signalNotes.title', { count: this.signalRows.length }); },
    /** There are signals. @this {any} @returns {boolean} */
    get hasSignalRows() { return this.signalRows.length > 0; },
    /** There is a result without signals. @this {any} @returns {boolean} */
    get hasNoSignals() { return Boolean(this.hasResult) && !this.hasSignalRows; },
    /**
     * Opens the dialog of a signal; it offers delete only for an annotation.
     * @this {any} @param {{ index: number, row: string|null, noted: boolean }} row @returns {Promise<void>}
     */
    openAnnotation(row) {
      return ctx.openDialog('annForm', {
        args: row.row === null ? { index: row.index } : { index: row.index, row: row.row },
        title: this.t('common.signalNotes.dialogTitle', { idx: row.index + 1 }),
        confirmLabel: 'common.save',
        delete: row.noted ? 'removeAnnotation' : undefined,
      });
    },
    /**
     * Enter or Space on a line opens the dialog.
     * @this {any} @param {{ index: number, row: string|null, noted: boolean }} row @param {KeyboardEvent} event
     */
    onSignalKey(row, event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.openAnnotation(row);
    },
  };
}
