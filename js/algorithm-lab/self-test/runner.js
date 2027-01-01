/**
 * Algorithm Lab — self-test: runs the cases of every Lab entry and counts.
 *
 * Works on the page with the engine files the modules use. No DOM, no texts;
 * the result holds case ids, sources and differences, never project data.
 */
import { buildFunction, runCase, toleranceOf } from '../lab-exec.js';

/**
 * @typedef {'passed'|'failed'|'notRun'} CaseStatus
 * @typedef {'failed'|'notRun'|'noReference'|'passed'} ProcedureResult
 * @typedef {{ kind: string, source: string, retrieved_at: string }} Evidence
 * @typedef {{ relative: number, absolute: number }} Tolerance
 * @typedef {{ id: string, status: CaseStatus, key: string|null, details: string,
 *   evidence: Evidence|null, tolerance: Tolerance|null }} CaseRecord
 *   `key`: text below `lab.validation`; `evidence`: only on independent reference cases
 * @typedef {{ id: string, name: any, category: string, version: string, loadFailed: boolean, cases: CaseRecord[] }} ProcedureRecord
 * @typedef {{ startedAt: Date, finishedAt: Date, cancelled: boolean, procedures: ProcedureRecord[] }} SelfTestRecord
 * @typedef {{ done: number, total: number, current: any }} Progress `current`: name of the procedure
 */

/** Results in the order in which they need attention. @type {ProcedureResult[]} */
export const RESULTS = ['failed', 'notRun', 'noReference', 'passed'];

/** How long the run may hold the page before it lets it react. */
const SLICE_MS = 16;

/**
 * A pause in which the page can react. A message, not a timer: browsers slow
 * timers of a page in the background down to one per second.
 * @returns {Promise<void>}
 */
export function nextTask() {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(null);
  });
}

/**
 * Independent is a case whose expected values come from another source; a case
 * without `evidence` is a regression test.
 * @param {{ expected?: unknown, evidence?: Evidence }} tc
 * @returns {boolean}
 */
export const isIndependent = (tc) => Boolean(tc.evidence && tc.expected);

/**
 * A case before it ran.
 * @param {object} fixtures @param {object} tc @returns {CaseRecord}
 */
function openCase(fixtures, tc) {
  return {
    id: tc.id, status: 'notRun', key: null, details: '',
    evidence: isIndependent(tc) ? tc.evidence : null,
    tolerance: tc.expected ? toleranceOf(fixtures, tc) : null,
  };
}

/**
 * Run all cases of all Lab entries, one after the other.
 * @param {import('../lab-registry.js').LabRegistry} registry
 * @param {{ onProgress?: (progress: Progress) => void, signal?: AbortSignal,
 *   pause?: () => Promise<void>, now?: () => number }} [opts]
 * @returns {Promise<SelfTestRecord>} after a cancel the rest is `notRun`
 */
export async function runSelfTest(registry, { onProgress = () => {}, signal, pause = nextTask, now = () => performance.now() } = {}) {
  const startedAt = new Date();
  await registry.loadIndex();
  const order = registry.getCategories().map((c) => c.id);
  const algos = (await Promise.all(registry.getAllEntries().map((e) => registry.getAlgorithm(e.id))))
    .map((algo, i) => ({ algo, i }))
    .sort((a, b) => order.indexOf(a.algo.category) - order.indexOf(b.algo.category) || a.i - b.i)
    .map(({ algo }) => algo);
  const fixtures = await Promise.all(algos.map((a) => registry.getFixtures(a.id)));

  /** @type {ProcedureRecord[]} */
  const procedures = algos.map((algo, i) => ({
    id: algo.id, name: algo.name, category: algo.category, version: algo.version, loadFailed: false,
    cases: (fixtures[i]?.test_cases ?? []).map((tc) => openCase(fixtures[i], tc)),
  }));
  const total = procedures.reduce((n, p) => n + p.cases.length, 0);
  let done = 0;
  let sliceStart = now();
  const breathe = async (current) => {
    if (now() - sliceStart < SLICE_MS) return;
    onProgress({ done, total, current });
    await pause();
    sliceStart = now();
  };

  for (const [i, algo] of algos.entries()) {
    if (signal?.aborted) break;
    const record = procedures[i];
    let fn;
    try { fn = await buildFunction(algo); }
    catch (err) {
      console.error(`[self-test] ${algo.id} not loaded`, err);
      record.loadFailed = true;
      done += record.cases.length;
      continue;
    }
    for (const [k, tc] of (fixtures[i]?.test_cases ?? []).entries()) {
      await breathe(algo.name);
      if (signal?.aborted) break;
      const { pass, key, details, error } = runCase(fn, algo, fixtures[i], tc);
      if (error && !pass) console.warn(`[self-test] ${algo.id} ${tc.id}`, error);
      Object.assign(record.cases[k], { status: pass ? 'passed' : 'failed', key, details });
      done += 1;
    }
  }
  const cancelled = procedures.some((p) => !p.loadFailed && p.cases.some((c) => c.status === 'notRun'));
  return { startedAt, finishedAt: new Date(), cancelled, procedures };
}

/** @param {CaseRecord[]} cases */
const count = (cases) => ({
  total: cases.length,
  passed: cases.filter((c) => c.status === 'passed').length,
  failed: cases.filter((c) => c.status === 'failed').length,
  notRun: cases.filter((c) => c.status === 'notRun').length,
});

/**
 * The one result of a procedure. Without an independent reference case it is
 * never `passed`, and neither is one that did not run completely.
 * @param {ProcedureRecord} procedure
 * @returns {ProcedureResult}
 */
export function resultOf({ cases }) {
  if (cases.some((c) => c.status === 'failed')) return 'failed';
  if (cases.length === 0 || cases.some((c) => c.status === 'notRun')) return 'notRun';
  return cases.some((c) => c.evidence) ? 'passed' : 'noReference';
}

/**
 * The numbers of a procedure: independent reference cases and the other ones
 * separately, the sources and the tolerances in use.
 * @param {ProcedureRecord} procedure
 * @returns {{ result: ProcedureResult, all: ReturnType<typeof count>, reference: ReturnType<typeof count>,
 *   other: ReturnType<typeof count>, kinds: string[], tolerances: Tolerance[] }}
 */
export function figuresOf(procedure) {
  const { cases } = procedure;
  const tolerances = new Map(cases.filter((c) => c.tolerance)
    .map((c) => /** @type {Tolerance} */ (c.tolerance)).map((t) => [`${t.relative}/${t.absolute}`, t]));
  return {
    result: resultOf(procedure),
    all: count(cases),
    reference: count(cases.filter((c) => c.evidence)),
    other: count(cases.filter((c) => !c.evidence)),
    kinds: [...new Set(cases.flatMap((c) => (c.evidence ? [c.evidence.kind] : [])))],
    tolerances: [...tolerances.values()].sort((a, b) => a.relative - b.relative || a.absolute - b.absolute),
  };
}

/**
 * The numbers of the whole run.
 * @param {SelfTestRecord} record
 * @returns {{ procedures: Record<ProcedureResult, number> & { total: number }, all: ReturnType<typeof count>,
 *   reference: ReturnType<typeof count>, other: ReturnType<typeof count> }}
 */
export function totalsOf({ procedures }) {
  const cases = procedures.flatMap((p) => p.cases);
  const results = procedures.map(resultOf);
  const by = (/** @type {ProcedureResult} */ r) => results.filter((x) => x === r).length;
  return {
    procedures: { total: procedures.length, failed: by('failed'), notRun: by('notRun'), noReference: by('noReference'), passed: by('passed') },
    all: count(cases),
    reference: count(cases.filter((c) => c.evidence)),
    other: count(cases.filter((c) => !c.evidence)),
  };
}
