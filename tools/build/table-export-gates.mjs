/**
 * Gate of the table export (ADR architecture/core-tasks, spec
 * docs/superpowers/specs/2026-11-30-table-export-design.md): every result
 * table `<table class="dmike-table">` in a module template sits inside an
 * element carrying `x-table-export` (or inside a `stats-table` widget mount),
 * so it can be exported. Modules not converted yet are listed in
 * PENDING_TABLE_EXPORT; the list can only shrink.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { TAG, bodyEnd } from './template-scan.mjs';

/**
 * Modules that still show a `.dmike-table` without `x-table-export`.
 * Packages P2–P5 of the table export remove ids from here; never add one.
 */
export const PENDING_TABLE_EXPORT = Object.freeze([
  'bar',
  'data-transformation',
  'distribution-fit',
  'doe-advisor',
  'fmea',
  'glm-regression',
  'heatmap',
  'hypothesis-test',
  'ishikawa',
  'kano',
  'makigami',
  'morphological-box',
  'mosaic',
  'msa-typ1',
  'msa-typ2',
  'msa-typ4',
  'msa-typ5',
  'msa-typ6',
  'multi-vari',
  'outlier-test',
  'pareto',
  'pie-chart',
  'process-capability',
  'project-charter',
  'regression',
  'resampling',
  'response-optimization',
  'short-run-chart',
  'stakeholder-analysis',
  'survey-builder',
  'todo',
  'transformed-imr-chart',
  'unit-converter',
]);

const MODULE_PATH = /^js\/modules\/([^/]+)\/resources\//;
const COVERING = /\sx-table-export(?:\s*=|[\s/]|$)|\sx-widget\s*=\s*"stats-table"/;
const RESULT_TABLE = /\sclass\s*=\s*"(?:[^"]*\s)?dmike-table(?:\s[^"]*)?"/;

/** Blank out HTML comments, keeping every offset. @param {string} html */
const stripComments = (html) => html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));

/**
 * Line number of an offset. @param {string} text @param {number} at
 * @returns {number}
 */
const lineOf = (text, at) => text.slice(0, at).split('\n').length;

/**
 * Check that every result table of a module template can be exported.
 *
 * @param {{ path: string, html: string }[]} files module templates, paths relative to app/dev
 * @param {readonly string[]} pending module ids still waiting for their package
 * @returns {string[]} one message per uncovered table and per stale pending id
 */
export function checkTableExportCoverage(files, pending) {
  const out = [];
  const skip = new Set(pending);
  const withTables = new Set();
  for (const { path, html } of files) {
    const id = MODULE_PATH.exec(path)?.[1] ?? null;
    const text = stripComments(html);
    /** @type {Array<[number, number]>} */
    const covered = [];
    /** @type {number[]} */
    const tables = [];
    for (const m of text.matchAll(TAG)) {
      const [whole, tag, attrs] = m;
      const at = /** @type {number} */ (m.index);
      if (COVERING.test(` ${attrs}`)) covered.push([at, bodyEnd(text, at + whole.length, tag)]);
      if (tag.toLowerCase() === 'table' && RESULT_TABLE.test(` ${attrs}`)) tables.push(at);
    }
    const open = tables.filter((at) => !covered.some(([from, to]) => at > from && at < to));
    if (id && open.length) withTables.add(id);
    if (id && skip.has(id)) continue;
    for (const at of open) out.push(`table-export: ${path}:${lineOf(text, at)}: <table class="dmike-table"> outside x-table-export`);
  }
  for (const id of pending) {
    if (!withTables.has(id)) out.push(`table-export: ${id}: listed in PENDING_TABLE_EXPORT but has no uncovered table — remove it`);
  }
  return out;
}

/**
 * Read every module template (`js/modules/<id>/resources/*.html`).
 * @param {string} appDir app/dev
 * @returns {{ path: string, html: string }[]}
 */
export function loadModuleTemplates(appDir) {
  const root = join(appDir, 'js', 'modules');
  const files = [];
  for (const id of readdirSync(root).sort()) {
    const dir = join(root, id, 'resources');
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith('.html')) continue;
      files.push({ path: `js/modules/${id}/resources/${name}`, html: readFileSync(join(dir, name), 'utf8') });
    }
  }
  return files;
}
