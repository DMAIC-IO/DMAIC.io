/**
 * D.Mike — Locale of the app language (locale.js)
 *
 * The only place that names a display locale. Dates and times go through
 * `date.toLocaleDateString(localeOf(lang), …)`, numbers through
 * `number-format.js`. The build gate `tools/build/locale-gate.mjs` rejects a
 * locale written anywhere else.
 */

/**
 * @param {string|null|undefined} lang app language (`i18n.getLanguage()`)
 * @returns {'de-DE'|'en-US'} German `de-DE`, everything else `en-US`
 */
export function localeOf(lang) {
  return lang === 'de' ? 'de-DE' : 'en-US';
}
