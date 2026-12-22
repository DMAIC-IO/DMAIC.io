/**
 * Gates der Beispiele (Spec A2/A3 §5.5), zusätzlich zur Schema-Prüfung
 * (json-schemas.mjs):
 *   - Beispiel- und Szenario-Ids sind global eindeutig,
 *   - jede `file` existiert (relativ zu ihrer Basis; `shared/…` immer relativ zu `examples/`),
 *   - jedes `sourceWorksheetFile` existiert,
 *   - jedes Szenario-Item verweist auf ein Beispiel; ein `#modul` ist eines seiner Module.
 *   - jeder Text der Beispiele hat eine Übersetzung (`checkExampleTexts`).
 * Das `exampleRefs`-Ziel prüft checkDescriptor (module-gates.mjs).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readIndexEntries, readScenarios, readModuleExamples, readJsonFile } from './example-catalog.mjs';
import { collectExampleCatalog } from './catalog.mjs';
import { CONVERTED_MODULES } from './converted-modules.mjs';
import { EXAMPLE_TEXT_LANGUAGES, translateTexts } from '../../js/core/example-texts.js';
import { parseCsv, parseScenarioItem } from '../../js/core/examples-registry.js';

const INDEX = 'examples/index.json';
const SCENARIOS = 'examples/shared/scenarios.json';

/**
 * Alle Beispiele mit Quelldatei, Pfadbasis, Besitzer und Modulen (eigene + exampleRefs).
 * @param {string} appDir
 * @param {readonly string[]} converted
 * @returns {Array<{ entry: any, where: string, base: string, owner: string|null, modules: string[] }>}
 */
function allExamples(appDir, converted) {
  const { exampleRefs } = collectExampleCatalog(appDir, converted);
  const withRefs = (id, mods) => [...new Set([...mods, ...(Object.hasOwn(exampleRefs, id) ? exampleRefs[id] : [])])];
  const out = readIndexEntries(appDir).map((entry) => ({
    entry, where: INDEX, base: 'examples', owner: null, modules: withRefs(entry.id, entry.modules ?? []),
  }));
  for (const id of converted) {
    const base = `js/modules/${id}/resources/examples`;
    for (const entry of readModuleExamples(appDir, id)) {
      out.push({ entry, where: `${base}/examples.json`, base, owner: id, modules: withRefs(entry.id, [id]) });
    }
  }
  return out;
}

/**
 * Datei eines Beispiels relativ zu `app/dev/`; `shared/…` liegt unter `examples/`.
 * @param {string} base @param {string} file @returns {string}
 */
const pathOf = (base, file) => `${file.startsWith('shared/') ? 'examples' : base}/${file}`;

/**
 * Alle Beispiel-Gates.
 * @param {string} [appDir]
 * @param {readonly string[]} [converted]
 * @returns {string[]} Befunde (Präfix `examples: `), leer = stimmig
 */
export function checkExamples(appDir = join(import.meta.dirname, '..', '..'), converted = CONVERTED_MODULES) {
  const out = [];
  const examples = allExamples(appDir, converted);
  const scenarios = readScenarios(appDir);
  const exists = (rel) => existsSync(join(appDir, ...rel.split('/')));

  const seen = new Map();
  for (const { entry, where } of [...examples, ...scenarios.map((entry) => ({ entry, where: SCENARIOS }))]) {
    if (seen.has(entry.id)) out.push(`examples: Id doppelt: ${entry.id} (${seen.get(entry.id)}, ${where})`);
    else seen.set(entry.id, where);
  }

  for (const { entry, where, base } of examples) {
    if (!entry.file) continue;
    const rel = pathOf(base, entry.file);
    if (!exists(rel)) { out.push(`examples: ${where}: ${entry.id}: Datei fehlt: ${rel}`); continue; }
    if (entry.format !== 'json') continue;
    const ws = readJsonFile(join(appDir, ...rel.split('/')))?.sourceWorksheetFile;
    if (typeof ws !== 'string') continue;
    const wsRel = pathOf(base, ws);
    if (!exists(wsRel)) out.push(`examples: ${where}: ${entry.id}: sourceWorksheetFile fehlt: ${wsRel}`);
  }

  const byId = new Map(examples.map((x) => [x.entry.id, x]));
  for (const s of scenarios) {
    for (const item of s.items ?? []) {
      const { exampleId, moduleId } = parseScenarioItem(item);
      const target = byId.get(exampleId);
      if (!target) out.push(`examples: ${SCENARIOS}: ${s.id}: ${item} — unbekanntes Beispiel`);
      else if (moduleId && !target.modules.includes(moduleId)) {
        out.push(`examples: ${SCENARIOS}: ${s.id}: ${item} — ${moduleId} ist kein Modul von ${exampleId} (${target.modules.join(', ')})`);
      }
    }
  }
  return [...out, ...checkExampleTexts(appDir, examples)];
}

/** Fields that hold no text to translate: ids, references, enums, formats. */
const TECHNICAL_FIELD = /^(_.*|id|.*Ids?|.*File|type|role|color|resolution|currency|norm|dateFormat|timeFormat|targetDate|due|formulas)$/;
/** Lower-case words are enum values, except in these free-text fields. */
const FREE_TEXT_FIELD = /^(verb)$/;
/** Codes such as `T01`, `A-001`, `PR-26-001`, `H`; dates and colors. */
const CODE = /^([A-Z]{1,3}-?\d[\d-]*|[A-Z]|\d{4}-\d\d.*|#[0-9a-fA-F]{3,8})$/;

/**
 * Texts of an example file that a user reads, with the field they stand in.
 * @param {any} value @param {string} [field]
 * @returns {string[]}
 */
export function exampleTextsOf(value, field = '') {
  if (typeof value === 'string') {
    if (TECHNICAL_FIELD.test(field) || CODE.test(value)) return [];
    return FREE_TEXT_FIELD.test(field) || /[A-ZÄÖÜäöüß]|\p{L}.* | .*\p{L}/u.test(value) ? [value] : [];
  }
  if (Array.isArray(value)) return value.flatMap((v) => exampleTextsOf(v, field));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => exampleTextsOf(v, k));
  return [];
}

/** Names of the columns of every sheet, one list per sheet. @param {any} data @returns {string[][]} */
const columnNames = (data) => [...(data?.sheets ?? []).map((/** @type {any} */ s) => s.state ?? s.data ?? s), data]
  .filter((s) => Array.isArray(s?.columns)).map((s) => s.columns.map((/** @type {any} */ c) => c?.name));

/**
 * Every text of the example files has an entry in the table of its folder —
 * translated under `texts`, or under `same` when it reads the same in both
 * languages; no entry is unused, no table contradicts the shared one (modules
 * refer to shared columns by name), and no two columns of a sheet end up with
 * the same name.
 * @param {string} appDir
 * @param {ReturnType<typeof allExamples>} examples
 * @returns {string[]}
 */
function checkExampleTexts(appDir, examples) {
  const out = [];
  /** @type {Map<string, Map<string, any>>} folder → file → content */
  const folders = new Map();
  const add = (base, file, data) => {
    const folder = file.startsWith('shared/') ? 'examples' : base;
    if (!folders.has(folder)) folders.set(folder, new Map());
    folders.get(folder).set(file, data);
  };
  const read = (base, file) => {
    const path = join(appDir, ...pathOf(base, file).split('/'));
    if (!existsSync(path)) return null; // reported above
    return file.endsWith('.json') ? readJsonFile(path) : parseCsv(readFileSync(path, 'utf8'));
  };
  for (const { entry, base } of examples) {
    if (entry.type === 'generator') add(base, entry.id, { columns: [{ name: entry.generator?.params?.name }] });
    if (!entry.file) continue;
    const data = read(base, entry.file);
    if (data) add(base, entry.file, data);
    const ws = data?.sourceWorksheetFile;
    if (typeof ws === 'string') { const sheet = read(base, ws); if (sheet) add(base, ws, sheet); }
  }

  for (const lang of EXAMPLE_TEXT_LANGUAGES) {
    const tableOf = (folder) => {
      const path = join(appDir, ...folder.split('/'), `texts.${lang}.json`);
      return existsSync(path) ? readJsonFile(path) : {};
    };
    const shared = tableOf('examples').texts ?? {};
    for (const [folder, files] of folders) {
      const where = `examples: ${folder}/texts.${lang}.json`;
      const { texts = {}, same = [] } = tableOf(folder);
      const known = new Set([...Object.keys(texts), ...same]);
      const all = new Set();
      const collect = (/** @type {any} */ v) => {
        if (typeof v === 'string') all.add(v);
        else if (v && typeof v === 'object') Object.values(v).forEach(collect);
      };
      for (const [file, data] of files) {
        collect(data);
        for (const text of new Set(exampleTextsOf(data))) {
          if (!known.has(text)) out.push(`${where}: ${file}: Übersetzung fehlt: ${JSON.stringify(text)}`);
        }
        for (const names of columnNames(data)) {
          const translated = translateTexts(names, texts);
          if (new Set(translated).size < new Set(names).size) out.push(`${where}: ${file}: zwei Spalten heißen übersetzt gleich`);
        }
      }
      for (const text of known) if (!all.has(text)) out.push(`${where}: unbenutzt: ${JSON.stringify(text)}`);
      for (const [text, value] of Object.entries(texts)) {
        if (Object.hasOwn(shared, text) && shared[text] !== value) {
          out.push(`${where}: ${JSON.stringify(text)} ist in examples/texts.${lang}.json anders übersetzt`);
        }
      }
    }
  }
  return out;
}
