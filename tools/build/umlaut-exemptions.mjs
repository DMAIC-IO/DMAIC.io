/**
 * German texts that keep an ae/oe/ue/ss spelling on purpose, one word in one
 * file. umlaut-gate.mjs reports everything else; an entry without a finding fails.
 * @type {Array<{ file: string, word: string, reason: string }>}
 */
export const UMLAUT_EXEMPTIONS = [
  { file: 'js/modules/stakeholder-analysis/resources/i18n/context-help.de.json', word: 'behoerde', reason: 'stored category key `behoerde` that API clients pass; the label is „Behörde“' },
  { file: 'js/modules/unit-converter/resources/i18n/context-help.de.json', word: 'laenge', reason: 'category key `laenge` that API clients pass; the label is „Länge“' },
  { file: 'js/modules/unit-converter/resources/i18n/context-help.de.json', word: 'flaeche', reason: 'category key `flaeche` that API clients pass; the label is „Fläche“' },
  { file: 'js/modules/worksheet/resources/i18n/help.de.json', word: 'strasse', reason: 'example of a spelling variant the duplicate finder groups („Straße“/„Strasse“)' },
  { file: 'js/modules/worksheet/resources/i18n/help.de.json', word: 'mueller', reason: 'example of a misspelling the fuzzy match catches („Mueller“/„Muller“)' },
];
