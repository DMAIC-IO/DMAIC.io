/**
 * D.Mike — snapshot of the API at a release (api-baseline.mjs)
 *
 *   npm run api:baseline                    at a release, after VERSION was raised
 *   npm run api:baseline -- --tag v2.12.0   the snapshot of a tagged release
 *
 * The first form compares with the old snapshot and stops at a break without an
 * exemption; then it writes `api-baseline.json` and empties
 * `api-compat-exemptions.mjs`. The second one reads the tag from Git and leaves
 * the exemptions alone. See docs/VERSIONING.md.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareSurfaces, checkCompat, parseBaseline, readApiSurface, renderBaseline } from './api-compat.mjs';
import { API_COMPAT_EXEMPTIONS } from './api-compat-exemptions.mjs';

/** @typedef {import('./api-compat.mjs').Surface} Surface */

const APP = fileURLToPath(new URL('../../', import.meta.url));
const EXEMPTIONS_FILE = fileURLToPath(new URL('./api-compat-exemptions.mjs', import.meta.url));

/** The checked-in snapshot. */
export const BASELINE_FILE = fileURLToPath(new URL('./api-baseline.json', import.meta.url));

/** @param {string} file @returns {Surface} */
export const readBaseline = (file) => parseBaseline(readFileSync(file, 'utf8'));

/**
 * The text of the new snapshot.
 * @param {{ baseline: Surface, current: Surface, exemptions: Array<{ id: string, reason: string }> }} input
 * @returns {string}
 * @throws {Error} when the version was not raised or a break has no exemption
 */
export function renewBaseline({ baseline, current, exemptions }) {
  if (baseline.version === current.version) {
    throw new Error(`the snapshot already holds ${current.version}; raise VERSION in js/core/version.js first (docs/VERSIONING.md)`);
  }
  const found = checkCompat({ baseline: { ...baseline, version: current.version }, current, exemptions });
  if (found.length > 0) throw new Error(`calls that were valid in ${baseline.version} are rejected now:\n${found.join('\n')}`);
  return renderBaseline(current);
}

/**
 * The text of the exemptions file with an empty list.
 * @param {string} text @returns {string}
 * @throws {Error} when the list is not found
 */
export function withoutExemptions(text) {
  const list = /(export const API_COMPAT_EXEMPTIONS = )\[[\s\S]*\];/;
  if (!list.test(text)) throw new Error('API_COMPAT_EXEMPTIONS not found in api-compat-exemptions.mjs');
  return text.replace(list, '$1[];');
}

/** The surface of a tag, read from Git. @param {string} tag @returns {Promise<Surface>} */
async function surfaceOfTag(tag) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`invalid tag ${JSON.stringify(tag)}; allowed: v<major>.<minor>.<patch>`);
  const dir = mkdtempSync(join(tmpdir(), 'api-baseline-'));
  try {
    const archive = execFileSync('git', ['archive', '--format=tar', tag, 'js', 'package.json'], { cwd: APP, maxBuffer: 1024 ** 3 });
    execFileSync('tar', ['-x', '-C', dir], { input: archive });
    // Some models import npm packages; the installed ones serve the tag too.
    symlinkSync(join(APP, 'node_modules'), join(dir, 'node_modules'));
    return await readApiSurface(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** @param {string[]} args @returns {Promise<void>} */
async function main(args) {
  const tag = args[0] === '--tag' ? args[1] ?? '' : null;
  if (args.length > 0 && tag === null) throw new Error(`unknown argument ${args[0]}; allowed: --tag v<version>`);
  if (tag !== null) {
    writeFileSync(BASELINE_FILE, renderBaseline(await surfaceOfTag(tag)));
    console.log(`api:baseline — snapshot of ${tag} written`);
    return;
  }
  const [baseline, current] = [readBaseline(BASELINE_FILE), await readApiSurface(APP)];
  const text = renewBaseline({ baseline, current, exemptions: API_COMPAT_EXEMPTIONS });
  const breaks = compareSurfaces(baseline, current);
  const exemptions = withoutExemptions(readFileSync(EXEMPTIONS_FILE, 'utf8'));
  writeFileSync(BASELINE_FILE, text);
  writeFileSync(EXEMPTIONS_FILE, exemptions);
  console.log(`api:baseline — ${baseline.version} → ${current.version} written, ${breaks.length} deliberate breaks`);
  for (const b of breaks) console.log(`  ${b.id}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(`api:baseline — ${err.message}`); process.exitCode = 1; });
}
