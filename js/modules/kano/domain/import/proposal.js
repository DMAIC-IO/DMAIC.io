/**
 * D.Mike — Kano: what a survey file seems to contain (domain/import/proposal.js)
 *
 * Proposes which column holds which question of which feature, which column
 * names the respondent and which level an answer text stands for. The user
 * sees and changes all of it before anything is taken over. Pure.
 */
import { levelOf, namesRespondent, normalize, readHeader } from './wording.js';

/**
 * @typedef {import('./wording.js').Question} Question
 * @typedef {{ index: number, name: string, cells: ReadonlyArray<string|null> }} Column cells trimmed, `null` if empty
 * @typedef {{ name: string, rowCount: number, columns: ReadonlyArray<Column> }} Table
 * @typedef {{ itemId: string|null, label: string, f: number|null, d: number|null, w: number|null }} Feature
 *   an item of the analysis or, without `itemId`, a new one; the columns by index
 * @typedef {{ key: string, text: string, count: number, level: number|null }} AnswerText
 */

/** The questions in the order of the dialog. @type {ReadonlyArray<Question>} */
export const QUESTIONS = Object.freeze(['f', 'd', 'w']);

/** Same wording for the user: case and punctuation do not count. @param {string} text @returns {string} */
export const textKey = (text) => normalize(text) || text;

/**
 * The column that names the respondents: filled, without repetition, under a
 * header that says so. An e-mail address is never proposed.
 * @param {Table} table
 * @returns {number|null} `null`: number the respondents
 */
export function proposeRespondent({ columns }) {
  const found = columns.find(({ name, cells }) => cells.length > 0 && namesRespondent(name)
    && cells.every((c) => c !== null && !c.includes('@')) && new Set(cells).size === cells.length);
  return found?.index ?? null;
}

/** At least half of the answers are known wordings; plain numbers may be anything. @param {Column} column @returns {boolean} */
function holdsAnswers({ cells }) {
  const filled = cells.filter((c) => c !== null);
  return filled.length > 0 && filled.filter((c) => !/^\d+$/.test(c) && levelOf(c) !== null).length * 2 >= filled.length;
}

/**
 * The items the features of a file mean: the one of the same name, else the
 * only one whose name occurs in the feature, if no other feature could mean it.
 * @param {ReadonlyArray<string>} features @param {ReadonlyArray<{ id: string, label: string }>} items
 * @returns {(string|null)[]} item per feature, each item once
 */
function itemsOf(features, items) {
  const names = features.map(normalize);
  const labels = items.map((i) => ({ id: i.id, label: normalize(i.label) })).filter((i) => i.label !== '');
  /** @type {Set<string>} */
  const taken = new Set();
  const same = names.map((name) => {
    const id = labels.find((i) => i.label === name && !taken.has(i.id))?.id ?? null;
    if (id !== null) taken.add(id);
    return id;
  });
  const within = names.map((name, n) => {
    const hits = same[n] === null ? labels.filter((i) => ` ${name} `.includes(` ${i.label} `)) : [];
    return hits.length === 1 && !taken.has(hits[0].id) ? hits[0].id : null;
  });
  return same.map((id, n) => id ?? (within.filter((w) => w === within[n]).length === 1 ? within[n] : null));
}

/**
 * The features with their columns: every item of the analysis, then the new
 * ones in the order of the file. A second column for the same question stays
 * unused; the dialog names it.
 * @param {Table} table
 * @param {ReadonlyArray<{ id: string, label: string }>} items items of the analysis
 * @param {number|null} respondentColumn
 * @returns {{ features: Feature[], guessed: boolean }} `guessed`: columns were paired by their order alone
 */
export function proposeFeatures({ columns }, items, respondentColumn) {
  /** @type {Feature[]} */
  const found = [];
  /** @type {{ column: Column, feature: string }[]} */
  const unmarked = [];
  for (const column of columns) {
    if (column.index === respondentColumn) continue;
    const { question, feature } = readHeader(column.name);
    if (question === null) {
      if (holdsAnswers(column)) unmarked.push({ column, feature });
      continue;
    }
    let row = found.filter((x) => normalize(x.label) === normalize(feature)).at(-1);
    // Headers that name no feature: a question that comes again starts the next one.
    if (!row || (feature === '' && row[question] !== null)) {
      row = { itemId: null, label: feature, f: null, d: null, w: null };
      found.push(row);
    }
    if (row[question] === null) row[question] = column.index;
  }
  // The classic questionnaire asks „present“ and „absent“ one after the other.
  for (let i = 0; i < unmarked.length; i += 2) {
    found.push({ itemId: null, label: unmarked[i].feature, f: unmarked[i].column.index, d: unmarked[i + 1]?.column.index ?? null, w: null });
  }
  const ids = itemsOf(found.map((x) => x.label), items);
  return {
    features: [
      ...items.map(({ id, label }) => ({ f: null, d: null, w: null, ...found[ids.indexOf(id)], itemId: id, label })),
      ...found.filter((_, n) => ids[n] === null),
    ],
    guessed: unmarked.length > 0,
  };
}

/**
 * The different answers in the columns of the two questions, the most
 * frequent first, each with the level it is known to stand for.
 * @param {Table} table
 * @param {ReadonlyArray<Feature>} features
 * @returns {AnswerText[]}
 */
export function answerTexts({ columns }, features) {
  /** @type {Map<string, AnswerText>} */
  const out = new Map();
  for (const index of new Set(features.flatMap((x) => [x.f, x.d]))) {
    if (index === null) continue;
    for (const cell of columns[index].cells) {
      if (cell === null) continue;
      const key = textKey(cell);
      const seen = out.get(key);
      if (seen) seen.count += 1;
      else out.set(key, { key, text: cell, count: 1, level: levelOf(cell) });
    }
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}
