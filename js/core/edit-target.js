/**
 * D.Mike — what kind of form control an event hits (edit-target.js)
 */

/**
 * `<input>`-Typen ohne Texteingabe: das Browser-Rückgängig tut dort nichts,
 * Strg+Z/Strg+Y gehen an den Modulverlauf. Alle übrigen Typen (text, search,
 * email, url, tel, password, number, Datum/Zeit, unbekannte) behalten das
 * Rückgängig des Browsers.
 */
const NON_TEXT_INPUT_TYPES = new Set([
  'radio', 'checkbox', 'button', 'submit', 'reset', 'image', 'range', 'color', 'file',
]);

/**
 * Liegt der Fokus in einer Texteingabe oder bearbeitbaren Fläche, in der das
 * Browser-Rückgängig gilt?
 * @param {Element} t
 * @returns {boolean}
 */
export function isTextEditTarget(t) {
  if (/** @type {HTMLElement} */ (t).isContentEditable || t.closest('[contenteditable]:not([contenteditable="false"])')) return true;
  // `<select>` fehlt bewusst: das Browser-Rückgängig tut dort nichts, und
  // der Fokus bleibt nach der Wahl auf der Liste — Strg+Z gehört dem Modul.
  if (t.closest('textarea')) return true;
  const input = t.closest('input');
  return Boolean(input) && !NON_TEXT_INPUT_TYPES.has(input.type);
}
