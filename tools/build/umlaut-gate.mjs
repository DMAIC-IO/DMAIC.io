/**
 * Build gate real umlauts: German user-visible texts write ä, ö, ü and ß, never
 * the substitutes ae, oe, ue and ss (ADR business/bilingual).
 *
 * German texts are every string of a tracked `de.json` / `*.de.json` (app
 * i18n, module i18n — ui, help, context help —, catalog, example files) and
 * every value below a `"de"` key in the other tracked JSON files (glossary,
 * Algorithm Lab, examples). `tests/`, `tools/`, `schemas/`, `vendor/` and
 * `node_modules/` are not read.
 *
 * Word heuristic, built for near-zero false positives — "neue", "Quelle",
 * "Prozess", "Mauer" or "Koeffizient" are correct German; a dictionary is not
 * needed:
 * 1. A word with ae/oe/ue/ss is a finding when one of its umlaut forms (one
 *    pair replaced, or all) occurs as a word anywhere in the German texts —
 *    "Laenge" next to "Länge", "Ausreisser" next to "Ausreißer".
 * 2. A word that contains one of SUBSTITUTE_STEMS is a finding even when the
 *    correct form occurs nowhere ("fuer", "pruefen", "Groesse").
 * Ignored: words of one or two letters (`HH:mm:ss`), words in capitals (acronyms such as SS, and AUSSERHALB, where SS is
 * the correct capital form of ß), placeholders `{…}` / `{{…}}`, inline code,
 * HTML tags, URLs and entities. Words that are correct in both spellings
 * (Masse/Maße) stand in LEGITIMATE_WORDS; a single use in one file (an enum
 * key, a quoted misspelling) in umlaut-exemptions.mjs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const SKIPPED = /^(tests|tools|schemas|vendor|node_modules)\/|\/vendor\//;
const GERMAN_FILE = /(^|\/|\.)de\.json$/;
const OTHER_LANGUAGE_FILE = /(^|\/|\.)en\.json$/;
const PAIR = /ae|oe|ue|ss/g;
const UMLAUT = { ae: 'ä', oe: 'ö', ue: 'ü', ss: 'ß' };

/** Stems that only occur in a German word written with a substitute. */
export const SUBSTITUTE_STEMS = Object.freeze([
  'fuer', 'ueber', 'koenn', 'moeglich', 'groess', 'aender', 'waehl', 'pruef', 'loesch', 'zurueck',
  'schliess', 'strasse', 'ausreisser', 'massnahm', 'gemaess', 'maessig', 'aeusser', 'schluessel',
  'spaeter', 'naechst', 'haeufig', 'qualitaet', 'faehig', 'zaehl', 'oeffn', 'fuehr', 'muess', 'wuerd',
  'waehrend', 'erklaer', 'schaetz', 'abhaeng', 'loesung', 'stueck', 'gueltig', 'verfueg', 'natuerlich',
  'unterstuetz', 'benoetig', 'moecht', 'beruecksicht', 'hoehe', 'staerk', 'fuenf', 'zwoelf', 'tatsaech',
  'ueblich', 'verknuepf', 'eintraeg', 'ergaenz', 'bestaetig', 'aehnlich', 'grosse', 'heisst', 'ausserhalb',
]);

/** Words that are correct German in both spellings. */
export const LEGITIMATE_WORDS = Object.freeze(new Set([
  'masse', 'massen', // Masse (mass) and Maße (dimensions)
]));

/**
 * Lower-case words of a text that the heuristic looks at.
 * @param {string} text
 * @returns {string[]}
 */
export function wordsOf(text) {
  const visible = text
    .replace(/\{\{[^}]*\}\}|\{[^}]*\}/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/&[a-z0-9#]+;/gi, ' ')
    .replace(/[*_]/g, '');
  return (visible.match(/[A-Za-zÄÖÜäöüß]+/g) || [])
    .filter((w) => w.length < 2 || w !== w.toUpperCase())
    .map((w) => w.toLowerCase());
}

/**
 * Umlaut forms of a word: each ae/oe/ue/ss replaced on its own, and all at once.
 * @param {string} word
 * @returns {string[]}
 */
function umlautForms(word) {
  const forms = new Set();
  for (const m of word.matchAll(PAIR)) forms.add(word.slice(0, m.index) + UMLAUT[m[0]] + word.slice(m.index + 2));
  forms.add(word.replace(PAIR, (p) => UMLAUT[p]));
  forms.delete(word);
  return [...forms];
}

/**
 * Every German user-visible string of the app.
 * @param {string} appDir root of app/dev (a git work tree; only tracked files count)
 * @returns {{file: string, path: string, text: string}[]}
 */
export function collectGermanTexts(appDir) {
  const files = execFileSync('git', ['ls-files', '*.json'], { cwd: appDir, encoding: 'utf8' })
    .split('\n').filter((f) => f && !SKIPPED.test(f));
  const out = [];
  const all = (value, file, path) => {
    if (typeof value === 'string') out.push({ file, path, text: value });
    else if (Array.isArray(value)) value.forEach((v, i) => all(v, file, `${path}.${i}`));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) if (k !== '_schema' && k !== '$schema') all(v, file, `${path}.${k}`);
    }
  };
  const below = (value, file, path) => {
    if (Array.isArray(value)) value.forEach((v, i) => below(v, file, `${path}.${i}`));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) (k === 'de' ? all : below)(v, file, `${path}.${k}`);
    }
  };
  for (const file of files) {
    const german = GERMAN_FILE.test(file);
    if (!german && OTHER_LANGUAGE_FILE.test(file)) continue;
    let data;
    try { data = JSON.parse(readFileSync(join(appDir, file), 'utf8')); } catch { continue; }
    (german ? all : below)(data, file, '');
  }
  return out;
}

/**
 * Words written with ae/oe/ue/ss where German needs ä/ö/ü/ß.
 * @param {{file: string, path: string, text: string}[]} texts
 * @returns {{file: string, path: string, word: string, umlautForm: string|null}[]} one entry per word and file
 */
export function findUmlautSubstitutes(texts) {
  const vocabulary = new Set();
  const perText = texts.map((t) => {
    const words = wordsOf(t.text);
    for (const w of words) vocabulary.add(w);
    return words;
  });
  const findings = [];
  const seen = new Set();
  texts.forEach((t, i) => {
    for (const word of perText[i]) {
      if (word.length < 3 || !/ae|oe|ue|ss/.test(word) || LEGITIMATE_WORDS.has(word) || seen.has(`${t.file}\0${word}`)) continue;
      const umlautForm = umlautForms(word).find((f) => vocabulary.has(f)) ?? null;
      if (umlautForm === null && !SUBSTITUTE_STEMS.some((s) => word.includes(s))) continue;
      seen.add(`${t.file}\0${word}`);
      findings.push({ file: t.file, path: t.path, word, umlautForm });
    }
  });
  return findings;
}

/**
 * Findings against the exemptions; an exemption without a finding is an error too.
 * @param {{file: string, path: string, word: string, umlautForm: string|null}[]} findings
 * @param {readonly {file: string, word: string, reason: string}[]} exemptions
 * @returns {{errors: string[]}}
 */
export function checkUmlauts(findings, exemptions) {
  const errors = [];
  const key = (file, word) => `${file}\0${word}`;
  const exempt = new Set(exemptions.map((e) => key(e.file, e.word)));
  const found = new Set(findings.map((f) => key(f.file, f.word)));
  for (const f of findings) {
    if (exempt.has(key(f.file, f.word))) continue;
    const hint = f.umlautForm ? `„${f.umlautForm}“ is used elsewhere` : 'known substitute';
    errors.push(`${f.file}${f.path}: „${f.word}“ — write ä/ö/ü/ß (${hint})`);
  }
  for (const e of exemptions) {
    if (!found.has(key(e.file, e.word))) errors.push(`umlaut-exemptions.mjs: ${e.file} „${e.word}“ has no finding any more — remove the entry`);
  }
  return { errors };
}
