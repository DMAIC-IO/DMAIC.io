/**
 * D.Mike — test helper: captions of an open colour/style popup that lack a
 * context-help anchor (ADR design/help-anchor-on-every-label).
 */

/** Captions of a popup: editor-row `<label>`s and the extra slider/select line. */
export const POPUP_CAPTIONS = 'label, .dmike-chart-ed-cp-extra-label';

/**
 * Texts of the popup's captions with no `data-help-key` on the caption or
 * inside it. Not captions: the R/G/B/A letters, `#`, section titles, tabs.
 * @param {ParentNode} popup
 * @returns {string[]}
 */
export function unanchoredCaptions(popup) {
  return [...popup.querySelectorAll(POPUP_CAPTIONS)]
    .filter((el) => el.textContent.trim() !== '')
    .filter((el) => !el.matches('[data-help-key]') && !el.querySelector('[data-help-key]'))
    .map((el) => el.textContent.trim());
}
