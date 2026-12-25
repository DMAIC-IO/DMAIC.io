/**
 * Reference evidence: which procedures are checked against an independent
 * source. A test case that counts carries `evidence`; a case without it is a
 * regression test and does not count.
 *
 *   "evidence": { "kind": "nist", "source": "https://…/Norris.dat", "retrieved_at": "2026-12-23" }
 *
 * - `kind`: one of EVIDENCE_KINDS. `scipy` includes statsmodels and scikit-learn
 *   and counts only if the library computes the result itself; a script that
 *   repeats our formula shares its mistakes.
 * - `source`: URL, function with version, Minitab version with menu path, or
 *   book with page. If it names fields, only those are covered.
 * - `retrieved_at`: date of the comparison.
 *
 * What to do about a finding:
 * - no case with evidence: add a case from an independent source. Only if there
 *   is none, add an entry with a reason to reference-exemptions.mjs.
 * - has evidence now: remove the exemption and lower EXEMPTION_COUNT.
 * - neither procedure nor helper: list the engine in tests/reference/procedures.mjs.
 * - read by no test: write a test that loads the file.
 * - named by no procedure: a file outside of every list escapes all checks above. Name it
 *   in the procedure it proves, or in FURTHER_FIXTURES (procedures.mjs) with a reason.
 */
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { collectLabData } from './lab-data.mjs';

/** Independent sources, best first. */
export const EVIDENCE_KINDS = ['nist', 'r', 'scipy', 'minitab', 'textbook'];

/** Fixture directories of procedures whose result depends on a convention. */
const CONVENTION_DIRS = ['capability', 'control-charts', 'msa'];

/**
 * @typedef {{ id: string, engine: string|null, fixtures: string[] }} Procedure
 *   `fixtures`: paths below tests/fixtures; `engine`: file name in js/engines without `.js`
 * @typedef {{ kind: string, source: string, retrieved_at: string }} Evidence
 */

/**
 * What is wrong with an evidence, or `null`.
 * @param {unknown} evidence
 * @returns {string|null}
 */
export function evidenceProblem(evidence) {
  if (!evidence || typeof evidence !== 'object') return 'evidence is not an object';
  const { kind, source, retrieved_at: date } = /** @type {Partial<Evidence>} */ (evidence);
  if (!EVIDENCE_KINDS.includes(kind ?? '')) return `kind "${kind}" is not one of ${EVIDENCE_KINDS.join(', ')}`;
  if (typeof source !== 'string' || !source.trim()) return 'source is empty';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return 'retrieved_at is not a date (YYYY-MM-DD)';
  return null;
}

/**
 * The evidence of the cases of a fixture file. Cases are the entries of its
 * top-level lists (`test_cases`, or `cases`, `two`, … in other formats).
 * @param {object} doc
 * @returns {Array<{ id: string, evidence: unknown }>}
 */
export function evidenceOf(doc) {
  return Object.values(doc).filter(Array.isArray).flat()
    .filter((c) => c && typeof c === 'object' && 'evidence' in c)
    .map(({ id, evidence }) => ({ id, evidence }));
}

/** Kinds of the valid evidence in the given fixture files. */
const kindsOf = (paths, fixtures) => paths.filter((p) => fixtures[p])
  .flatMap((p) => evidenceOf(fixtures[p]))
  .filter((c) => evidenceProblem(c.evidence) === null)
  .map((c) => /** @type {Evidence} */ (c.evidence).kind);

/**
 * Everything that breaks the rule "each procedure has at least one independent
 * reference case or is exempt", one line per finding.
 * @param {object} project
 * @param {Procedure[]} project.procedures
 * @param {string[]} project.engines  all engines, by file name without `.js`
 * @param {Array<{ engine: string, reason: string }>} project.helpers  engines without a result of their own
 * @param {Array<{ id: string, reason: string }>} project.exemptions
 * @param {number} project.exemptionCount
 * @param {Record<string, object>} project.fixtures  parsed files by path
 * @param {string[]} project.unread  fixture paths that no test reads
 * @param {string[]} project.unlisted  fixture paths that no procedure names
 * @param {Array<{ path: string, reason: string }>} project.furtherFixtures  files that prove no procedure of their own
 * @returns {string[]}
 */
export function checkEvidence({ procedures, engines, helpers, exemptions, exemptionCount, fixtures, unread, unlisted, furtherFixtures }) {
  const out = [];
  const paths = [...new Set(procedures.flatMap((p) => p.fixtures))];
  for (const path of paths) {
    if (!fixtures[path]) { out.push(`${path}: missing`); continue; }
    if (unread.includes(path)) out.push(`${path}: read by no test`);
    for (const { id, evidence } of evidenceOf(fixtures[path])) {
      const problem = evidenceProblem(evidence);
      if (problem) out.push(`${path} ${id}: ${problem}`);
    }
  }

  const exempt = new Set(exemptions.map((e) => e.id));
  for (const { id, fixtures: own } of procedures) {
    const proven = kindsOf(own, fixtures).length > 0;
    if (!proven && !exempt.has(id)) out.push(`${id}: no case with evidence from an independent source`);
    if (proven && exempt.has(id)) out.push(`${id}: has evidence now, remove the exemption`);
  }
  for (const { id, reason } of exemptions) {
    if (!procedures.some((p) => p.id === id)) out.push(`${id}: exempt, but not a procedure`);
    if (!reason) out.push(`${id}: exempt without a reason`);
  }
  if (exemptions.length !== exemptionCount) out.push(`${exemptions.length} exemptions, EXEMPTION_COUNT is ${exemptionCount}`);

  const tested = new Set(procedures.map((p) => p.engine).filter(Boolean));
  const helping = new Set(helpers.map((h) => h.engine));
  for (const engine of engines) {
    if (!tested.has(engine) && !helping.has(engine)) out.push(`${engine}: neither the engine of a procedure nor a helper`);
  }
  for (const engine of new Set([...tested, ...helping])) {
    if (!engines.includes(engine)) out.push(`${engine}: no such engine`);
    if (tested.has(engine) && helping.has(engine)) out.push(`${engine}: helper and procedure at once`);
  }
  for (const { engine, reason } of helpers) if (!reason) out.push(`${engine}: helper without a reason`);

  const further = new Set(furtherFixtures.map((f) => f.path));
  for (const path of unlisted) if (!further.has(path)) out.push(`${path}: named by no procedure`);
  for (const { path, reason } of furtherFixtures) {
    if (!unlisted.includes(path)) out.push(`${path}: further fixture, but missing or named by a procedure`);
    if (!reason) out.push(`${path}: further fixture without a reason`);
  }
  return out;
}

/**
 * Procedures whose result depends on a convention and that have no Minitab
 * case. Information only: another independent source is enough for the gate.
 * @param {Procedure[]} procedures
 * @param {Record<string, object>} fixtures
 * @returns {string[]} ids
 */
export function withoutMinitab(procedures, fixtures) {
  return procedures
    .filter((p) => p.fixtures.some((path) => CONVENTION_DIRS.includes(path.split('/')[0])))
    .filter((p) => !kindsOf(p.fixtures, fixtures).includes('minitab'))
    .map((p) => p.id);
}

/**
 * Procedures, engines and fixtures of the app. Every Algorithm Lab entry is a
 * procedure, its fixture file has the same name.
 * @param {string} appDir
 * @param {{ procedures: Procedure[], labFixtures: Record<string, string[]>, labEngines: Record<string, string> }} listed
 *   procedures outside the Lab; further fixture files and the engine of Lab entries, by id
 * @returns {Promise<{ procedures: Procedure[], engines: string[], fixtures: Record<string, object>, unread: string[], unlisted: string[] }>}
 */
export async function readProject(appDir, { procedures: listed, labFixtures, labEngines }) {
  const engines = (await readdir(join(appDir, 'js/engines'))).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3));
  const { algos } = await collectLabData(appDir);
  const own = (a) => `${a.category}/${a.id}.fixtures.json`;
  const lab = Object.values(algos).map((a) => ({
    id: a.id,
    engine: labEngines[a.id] ?? (a.source?.file_path?.startsWith('js/engines/') ? basename(a.source.file_path, '.js') : null),
    fixtures: [own(a), ...(labFixtures[a.id] ?? [])],
  }));
  const procedures = [...lab, ...listed];

  const fixtures = {};
  for (const path of new Set(procedures.flatMap((p) => p.fixtures))) {
    const text = await readFile(join(appDir, 'tests/fixtures', path), 'utf8').catch(() => null);
    if (text !== null) fixtures[path] = JSON.parse(text);
  }

  const named = new Set(procedures.flatMap((p) => p.fixtures));
  const unlisted = (await readdir(join(appDir, 'tests/fixtures'), { recursive: true }))
    .map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.fixtures.json') && !named.has(f)).sort();

  // The Lab runs its own files in the validation tab; every other file needs a test that names it.
  const inLab = new Set(Object.values(algos).map(own));
  const tests = await Promise.all((await readdir(join(appDir, 'tests'), { recursive: true }))
    .filter((f) => f.endsWith('.test.js')).map((f) => readFile(join(appDir, 'tests', f), 'utf8')));
  const isRead = (path) => {
    const [dir, file] = path.split('/');
    const name = new RegExp(`['"\`/]${file.replace(/(\.fixtures)?\.json$/, '')}['"\`.]`);
    return tests.some((text) => text.includes(`fixtures/${dir}/`) && name.test(text));
  };
  const unread = Object.keys(fixtures).filter((path) => !inLab.has(path) && !isRead(path));
  return { procedures, engines, fixtures, unread, unlisted };
}
