/**
 * D.Mike — Kano: the wordings of a survey file (domain/import/wording.js)
 *
 * What an answer text and a column header mean, in German and English,
 * whatever the language of the app. Only wordings that are clear: a text that
 * is not listed has no level, the user assigns it. Pure.
 */

/** @typedef {'f'|'d'|'w'} Question present, absent, importance */

/**
 * The wordings of the five levels as `normalize` writes them, without a
 * leading „das“ or „ich“ / “I”.
 * @type {Readonly<Record<number, ReadonlyArray<string>>>}
 */
const LEVEL_WORDINGS = Object.freeze({
  1: [
    'würde mich sehr freuen', 'würde mich freuen', 'freut mich', 'freut mich sehr', 'gefällt mir', 'gefällt mir sehr', 'mag ich',
    'would be very happy', 'would be happy', 'like it', 'like it that way', 'would like it', 'like',
  ],
  2: [
    'setze ich voraus', 'erwarte ich', 'ist selbstverständlich', 'selbstverständlich', 'muss so sein',
    'expect it', 'expect it to be that way', 'must be', 'it must be that way', 'must be that way',
  ],
  3: [
    'ist mir egal', 'egal', 'neutral', 'bin neutral', 'indifferent',
    'am indifferent', 'am indifferent to it', 'am neutral', 'don t care', 'do not care',
  ],
  4: [
    'könnte ich in kauf nehmen', 'kann ich in kauf nehmen', 'nehme ich in kauf', 'kann damit leben', 'könnte damit leben',
    'damit kann ich leben', 'damit könnte ich leben', 'kann ich tolerieren', 'könnte ich tolerieren', 'kann ich hinnehmen', 'könnte ich hinnehmen',
    'could accept it', 'can accept it', 'can live with it', 'can live with it that way', 'could live with it', 'live with it', 'can tolerate it', 'tolerate it',
  ],
  5: [
    'würde mich sehr stören', 'würde mich stören', 'stört mich', 'stört mich sehr', 'gefällt mir nicht', 'gefällt mir gar nicht', 'mag ich nicht',
    'would dislike it a lot', 'would dislike it', 'dislike it', 'dislike it that way', 'dislike', 'would not like it',
  ],
});

/** @type {ReadonlyMap<string, number>} */
const LEVEL_OF = new Map(Object.entries(LEVEL_WORDINGS).flatMap(([level, texts]) => texts.map((t) => /** @type {[string, number]} */ ([t, Number(level)]))));

/**
 * Letters and digits in lower case, everything else one space.
 * @param {string} text
 * @returns {string}
 */
export function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * The level an answer text stands for: one of the known wordings, also with
 * its number in front („1 – Das würde mich sehr freuen“), or a plain number
 * from 1 to 5.
 * @param {string} text
 * @returns {number|null} `null` if the text is not known
 */
export function levelOf(text) {
  const plain = normalize(text);
  if (/^[1-5]$/.test(plain)) return Number(plain);
  const words = plain.replace(/^\d+ /, '');
  return LEVEL_OF.get(words) ?? LEVEL_OF.get(words.replace(/^(das|es|ich|i) /, '')) ?? null;
}

/**
 * The importance an answer stands for: a whole number from 1 to 9, also with
 * a text behind it („9 – außerordentlich wichtig“).
 * @param {string} text
 * @returns {number|null}
 */
export function importanceOf(text) {
  const m = /^\s*([1-9])(?!\d|[.,]\d)/.exec(text);
  return m ? Number(m[1]) : null;
}

/**
 * The words that tell the question, the clear ones first: „nicht vorhanden“
 * contains „vorhanden“, and the name of a feature may contain any of the later
 * ones.
 * @type {ReadonlyArray<[Question, RegExp]>}
 */
const QUESTION_WORDS = [
  ['d', /(?<!\p{L})(dysfunktionale?|dysfunctional)(?!\p{L})/giu],
  ['f', /(?<!\p{L})(funktionale?|functional)(?!\p{L})/giu],
  ['d', /(?<!\p{L})(nicht vorhanden|nicht erfüllt|nicht gäbe|fehlt|fehlte|fehlen würde|not present|not there|not available|were missing|is missing|absent)(?!\p{L})/giu],
  ['f', /(?<!\p{L})(vorhanden|erfüllt|gäbe|present|available)(?!\p{L})/giu],
  ['w', /(?<!\p{L})(wichtigkeit|importance|wie wichtig|how important)(?!\p{L})/giu],
];

/** „Lieferzeit_f“, „Lieferzeit (d)“, „Lieferzeit - w“ */
const ENDING = /[\s_\-.:/([]+([fdw])[)\]]?\s*$/i;

/** What a question says around the feature. */
const PHRASES = [
  /^\s*(wie (fänden|würden|finden) sie es,? wenn|was (würden|sagen) sie( sagen)?,? wenn|wie wäre es,? wenn|how (would|do) you feel if)(?!\p{L})/giu,
  /(?<!\p{L})(ist|wäre|würde|es|is|was|were|for you|für sie|sie)\s*\??\s*$/giu,
];

/** Brackets, separators and punctuation left over at the ends. @param {string} s @returns {string} */
const trimEnds = (s) => s.replace(/[([{]\s*[)\]}]/g, ' ').replace(/\s+/g, ' ')
  .replace(/^[\s\-–—_:;.,/|]+|[\s\-–—_:;.,/|?]+$/g, '');

/**
 * Question and feature of a piece of a header.
 * @param {string} header
 * @returns {{ question: Question|null, feature: string }}
 */
function split(header) {
  for (const [question, words] of QUESTION_WORDS) {
    if (header.search(words) === -1) continue;
    let rest = header.replace(words, ' ');
    for (const p of PHRASES) rest = trimEnds(rest).replace(p, ' ');
    return { question, feature: trimEnds(rest) };
  }
  const ending = ENDING.exec(header);
  if (ending) return { question: /** @type {Question} */ (ending[1].toLowerCase()), feature: trimEnds(header.slice(0, ending.index)) };
  return { question: null, feature: trimEnds(header) };
}

/**
 * What a column header asks: the question, if it says one, and the feature.
 * Online tools write the rows of a matrix question in brackets behind it:
 * „Wie fänden Sie es, wenn das vorhanden ist? [Kurze Lieferzeit]“.
 * @param {string} header
 * @returns {{ question: Question|null, feature: string }} `feature` may be empty
 */
export function readHeader(header) {
  const row = /^(.*\S)\s*\[([^[\]]+)\]\s*$/s.exec(header);
  if (row) {
    const inner = split(row[2]);
    // „Lieferzeit [funktional]“: the brackets hold the question, not the feature.
    if (inner.question === null || inner.feature !== '') {
      const outer = split(row[1]);
      if (outer.question !== null) return { question: outer.question, feature: row[2].trim() };
    }
  }
  return split(header);
}

/** Headers that name the respondent. */
const RESPONDENT = /(?<!\p{L})(id|token|kennung|code|nr|nummer|name|befragte|befragter|teilnehmer|teilnehmerin|respondent|participant)(?!\p{L})/iu;

/** @param {string} header @returns {boolean} the header names the respondent */
export const namesRespondent = (header) => RESPONDENT.test(header.replace(/_/g, ' ').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))
  && !/mail/i.test(header);
