/**
 * D.Mike — Kano: what an import would do (domain/import/plan.js)
 *
 * From the file, the assignment of its columns and the levels of its answer
 * texts to the arguments of the command `importAnswers`, with every number
 * the user needs before and after. Each cell of an assigned column is
 * counted: assigned, missing or not assignable. Pure.
 */
import { importanceOf, normalize } from './wording.js';
import { QUESTIONS, textKey } from './proposal.js';

/**
 * @typedef {import('./proposal.js').Table} Table
 * @typedef {import('./proposal.js').Feature} Feature
 * @typedef {{ f: number|null, d: number|null, w: number|null }} Answer
 * @typedef {'skip'|'replace'|'add'} Existing what happens to respondents who are there already
 * @typedef {'incomplete'|'unnamed'|'sameName'|'columnTwice'} Problem
 * @typedef {{ items: ({ id: string }|{ label: string })[], respondents: { name: string, answers: Answer[] }[], existing: Existing }} ImportArgs
 * @typedef {object} ImportPlan
 * @property {{ feature: number, problem: Problem }[]} problems  why it cannot be taken over, by position of the feature
 * @property {ImportArgs|null} args  arguments of the command; `null` with a problem or without anything to take over
 * @property {number} rows  respondents in the file
 * @property {number} added  respondents who are not there yet
 * @property {number} known  respondents who are there already
 * @property {number} empty  rows without any assigned answer, left out
 * @property {number} numbered  names that occur again in the file and get a number
 * @property {number} assigned  answers with a level
 * @property {number} missing  empty cells
 * @property {number} unassignable  answers without a level
 * @property {{ text: string, count: number }[]} unassignableTexts  these answers, the most frequent first
 * @property {number} changed  answers there that „replace“ would change
 * @property {boolean} seenBefore  every new respondent answered exactly like one who is there under another name
 * @property {string[]} unused  names of the columns that are not used
 */

/**
 * What keeps the features from being taken over, by position.
 * @param {ReadonlyArray<Feature>} features
 * @param {ReadonlyArray<{ label: string }>} items items of the analysis
 * @param {number|null} respondentColumn
 * @returns {{ feature: number, problem: Problem }[]}
 */
function problemsOf(features, items, respondentColumn) {
  const used = [respondentColumn, ...features.flatMap((x) => QUESTIONS.map((q) => x[q]))];
  const names = [...items, ...features.filter((x) => x.itemId === null && isUsed(x))].map((x) => normalize(x.label));
  /** @type {{ feature: number, problem: Problem }[]} */
  const out = [];
  for (const [feature, x] of features.entries()) {
    if (!isUsed(x)) continue;
    if (x.f === null || x.d === null) out.push({ feature, problem: 'incomplete' });
    if (QUESTIONS.some((q) => x[q] !== null && used.filter((c) => c === x[q]).length > 1)) out.push({ feature, problem: 'columnTwice' });
    if (x.itemId !== null) continue;
    if (x.label.trim() === '') out.push({ feature, problem: 'unnamed' });
    else if (names.filter((n) => n === normalize(x.label)).length > 1) out.push({ feature, problem: 'sameName' });
  }
  return out;
}

/** @param {Feature} x @returns {boolean} the feature has a column */
const isUsed = (x) => QUESTIONS.some((q) => x[q] !== null);

/** @param {Answer} a @returns {boolean} */
const isBlank = (a) => QUESTIONS.every((q) => a[q] === null);

/**
 * Whether every new respondent answered exactly like one who is there; each of
 * those counts once.
 * @param {ReadonlyArray<{ answers: Answer[] }>} fresh
 * @param {ReadonlyArray<string|null>} itemIds item per answer, `null` for a new one
 * @param {{ respondents: ReadonlyArray<{ id: string }>, answers: Readonly<Record<string, Readonly<Record<string, Answer>>>> }} model
 * @returns {boolean}
 */
function allSeenBefore(fresh, itemIds, { respondents, answers }) {
  if (fresh.length === 0 || itemIds.some((id) => id === null)) return false;
  const print = (/** @type {(Answer|undefined)[]} */ xs) => xs.map((a) => `${a?.f ?? ''}/${a?.d ?? ''}/${a?.w ?? ''}`).join(' ');
  /** @type {Map<string, number>} */
  const there = new Map();
  for (const r of respondents) {
    const key = print(itemIds.map((id) => answers[r.id]?.[/** @type {string} */ (id)]));
    there.set(key, (there.get(key) ?? 0) + 1);
  }
  return fresh.every((r) => {
    const key = print(r.answers);
    const left = there.get(key) ?? 0;
    there.set(key, left - 1);
    return left > 0;
  });
}

/**
 * The plan of an import.
 * @param {{ table: Table, features: ReadonlyArray<Feature>, respondentColumn: number|null, levels: ReadonlyMap<string, number|null>,
 *   existing: Existing, rowName: (n: number) => string,
 *   model: { items: ReadonlyArray<{ id: string, label: string }>, respondents: ReadonlyArray<{ id: string, name: string }>,
 *     answers: Readonly<Record<string, Readonly<Record<string, Answer>>>> } }} opts
 *   `levels` by `textKey`; `rowName` the name of the respondent in row n if no column names them
 * @returns {ImportPlan}
 */
export function planImport({ table, features, respondentColumn, levels, existing, rowName, model }) {
  const used = features.filter(isUsed);
  const { columns } = table;
  const problems = problemsOf(features, model.items, respondentColumn);
  let assigned = 0;
  let missing = 0;
  /** @type {Map<string, { text: string, count: number }>} */
  const odd = new Map();

  /** @param {number|null} index @param {number} row @param {(text: string) => number|null} read @returns {number|null} */
  const answer = (index, row, read) => {
    if (index === null) return null;
    const text = columns[index].cells[row] ?? null;
    if (text === null) { missing += 1; return null; }
    const value = read(text);
    if (value !== null) { assigned += 1; return value; }
    const key = textKey(text);
    const seen = odd.get(key);
    if (seen) seen.count += 1; else odd.set(key, { text, count: 1 });
    return null;
  };
  const level = (/** @type {string} */ text) => levels.get(textKey(text)) ?? null;

  const names = Array.from({ length: table.rowCount }, (_, row) => (respondentColumn === null ? null : columns[respondentColumn].cells[row]) ?? rowName(row + 1));
  const taken = new Set(names);
  /** @type {Set<string>} */
  const given = new Set();
  let numbered = 0;
  let empty = 0;
  /** @type {{ name: string, answers: Answer[] }[]} */
  const respondents = [];
  for (const [row, base] of names.entries()) {
    const answers = used.map((x) => ({ f: answer(x.f, row, level), d: answer(x.d, row, level), w: answer(x.w, row, importanceOf) }));
    let name = base;
    if (given.has(base)) {
      for (let n = 2; given.has(name) || taken.has(name); n += 1) name = `${base} (${n})`;
      numbered += 1;
    }
    given.add(name);
    if (answers.every(isBlank)) empty += 1;
    else respondents.push({ name, answers });
  }

  const idOf = new Map([...model.respondents].reverse().map((r) => [r.name, r.id]));
  const known = respondents.filter((r) => idOf.has(r.name));
  const fresh = respondents.filter((r) => !idOf.has(r.name));
  const itemIds = used.map((x) => x.itemId);
  const changed = known.reduce((sum, r) => sum + r.answers.reduce((n, a, i) => {
    const old = model.answers[/** @type {string} */ (idOf.get(r.name))]?.[itemIds[i] ?? ''];
    return n + QUESTIONS.filter((q) => a[q] !== null && old && old[q] !== null && old[q] !== a[q]).length;
  }, 0), 0);

  const taking = new Set([respondentColumn, ...used.flatMap((x) => QUESTIONS.map((q) => x[q]))]);
  const nothing = used.length === 0 || respondents.length === 0 || (existing === 'skip' && fresh.length === 0);
  return {
    problems,
    args: problems.length > 0 || nothing ? null : {
      items: used.map((x) => (x.itemId === null ? { label: x.label.trim() } : { id: x.itemId })), respondents, existing,
    },
    rows: table.rowCount,
    added: fresh.length,
    known: known.length,
    empty,
    numbered,
    assigned,
    missing,
    unassignable: [...odd.values()].reduce((n, o) => n + o.count, 0),
    unassignableTexts: [...odd.values()].sort((a, b) => b.count - a.count),
    changed,
    seenBefore: allSeenBefore(fresh, itemIds, model),
    unused: columns.filter((c) => !taking.has(c.index)).map((c) => c.name),
  };
}
