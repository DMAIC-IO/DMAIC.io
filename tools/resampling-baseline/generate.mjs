/**
 * Stores the results of the resampling engine of a released version as the
 * reference for "the same seed gives the same numbers":
 *
 *   git archive v2.14.0 js package.json | tar -x -C <dir>
 *   node tools/resampling-baseline/generate.mjs <dir> > tests/fixtures/resampling/results-2.14.0.json
 *
 * Inputs are the four module examples plus one job per further statistic and
 * contrast. Never regenerate it from the current engine: it would then prove
 * nothing.
 */
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { digest } from '../../tests/helpers/float-digest.js';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const from = resolve(process.argv[2]);
const load = (rel) => import(pathToFileURL(join(from, rel)));
const { runJobSync } = await load('js/engines/resampling-engine.js');
const { readInputs, buildJobs, summarize, computeInputsHash } = await load('js/modules/resampling/domain/analyze.js');
const json = (rel) => JSON.parse(readFileSync(join(APP, rel), 'utf8'));

/** The state of an example and its samples. */
function example(id) {
  const state = json(`js/modules/resampling/resources/examples/projects/${id}.json`);
  const sheet = json(`examples/${state.sourceWorksheetFile}`);
  const columns = (sheet.sheets ?? [sheet]).flatMap((s) => s.state?.columns ?? s.columns);
  return { state, inputs: readInputs(state, (ref) => columns.find((c) => c.id === ref.columnId).values) };
}

const pizza = example('resampling-pizza-two').inputs;
const variant = (patch) => ({ state: { ...example('resampling-pizza-two').state, B: 2000, seed: 7, ...patch }, inputs: patch.mode === 'one' ? { x: pizza.x } : pizza });
const CASES = {
  ...Object.fromEntries(['resampling-ppk-bolzen', 'resampling-pizza-two', 'resampling-ruestzeit-paired', 'resampling-pizza-k'].map((id) => [id, example(id)])),
  'ratio-of-means': variant({ statisticId: 'mean', contrast: 'ratio', direction: 'less' }),
  'difference-of-variances': variant({ statisticId: 'variance' }),
  'trimmed-mean': variant({ mode: 'one', statisticId: 'trimmedMean' }),
  'quantile': variant({ mode: 'one', statisticId: 'quantile' }),
  'cv': variant({ mode: 'one', statisticId: 'cv' }),
};

const cases = Object.entries(CASES).map(([id, { state, inputs }]) => {
  const jobs = buildJobs(state, inputs);
  const outcomes = jobs.map(({ role, job }) => ({ role, result: runJobSync(job) }));
  const { labels: _labels, ...summary } = summarize(state, inputs, outcomes, computeInputsHash(state, inputs), []);
  return {
    id,
    jobs: jobs.map((j) => j.job),
    // Every single replicate counts, not only the summary.
    digests: outcomes.map(({ result }) => ({ replicates: digest(result.replicates), distribution: digest(result.test?.distribution) })),
    summary,
  };
});
console.log(JSON.stringify({ source: 'tools/resampling-baseline/generate.mjs on the sources of tag v2.14.0', cases }));
