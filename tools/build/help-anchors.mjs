/**
 * Hilfe-Anker der Oberfläche: jeder Hilfeschlüssel, den eine Vorlage, ein
 * Modul-Skript oder ein geteilter Baustein an ein Element hängt.
 *
 * EIN Sammler für zwei Verbraucher: die i18n-Tore in `api-data.test.mjs`
 * (jeder Anker löst in beiden Sprachen auf, kein Strukturjargon) und die
 * Kennzahl „Hilfetexte mit Anker“ in `help-anchor-coverage.mjs`. Zwei
 * Sammler könnten auseinanderlaufen — das Tor prüfte dann andere Anker, als
 * die Kennzahl zählt.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asyncTaskAnchors } from './async-task-gates.mjs';
import { checkListBindings } from './module-gates.mjs';
import { loadModelSchema } from './model-types.mjs';

/**
 * Nur das wörtliche Merkmal: `:data-help-key="col.help"` ist ein
 * Alpine-Ausdruck, kein Schlüssel (msa-typ1, Statistiktabelle) — deren
 * Ziele sind Typedef-Sätze und stehen schon im Typedef-Tor.
 */
const LITERAL_ANCHOR = /(?<![:\w-])data-help-key="([^"]+)"/g;

/**
 * Alle `data-help-key`-Werte aus den Vorlagen eines Moduls, dazu die Anker,
 * die `x-async-task-start` (`modules.<id>.asyncTasks.<n>.help`) und
 * `x-async-task-cancel` (`….cancel.help`) zur Laufzeit an ihren Knopf hängen.
 */
export function helpKeysInTemplates(appDir, moduleId) {
  const dir = join(appDir, 'js', 'modules', moduleId);
  const keys = [];
  const dirs = [['', dir], ['resources/', join(dir, 'resources')]];
  for (const [prefix, d] of dirs) {
    if (!existsSync(d)) continue;
    for (const file of readdirSync(d)) {
      if (!file.endsWith('.html')) continue;
      const html = readFileSync(join(d, file), 'utf8');
      for (const m of html.matchAll(LITERAL_ANCHOR)) keys.push([prefix + file, m[1]]);
      for (const { name, start, cancel } of asyncTaskAnchors(html)) {
        if (start) keys.push([prefix + file, `modules.${moduleId}.asyncTasks.${name}.help`]);
        if (cancel) keys.push([prefix + file, `modules.${moduleId}.asyncTasks.${name}.cancel.help`]);
      }
    }
  }
  return keys;
}

/** Literal `data-help-key` values in the template of a page (`js/pages/<id>/<id>.html`). */
export function helpKeysInPage(appDir, pageId) {
  const html = readFileSync(join(appDir, 'js', 'pages', pageId, `${pageId}.html`), 'utf8');
  return [...html.matchAll(LITERAL_ANCHOR)].map(m => m[1]);
}

/**
 * Wörtliche Hilfeschlüssel, die ein Modul oder ein geteilter Baustein zur
 * Laufzeit an ein Element hängt: DatasetPicker-Slots (`helpKey`,
 * `addHelpKey`), Kacheln und Spalten (`help`). Nur Literale in einfachen
 * Anführungszeichen, die mit `modules.` beginnen — zusammengesetzte
 * Schlüssel erfasst dieser Ausdruck nicht. Ausgenommen sind Handbuchdateien
 * (`*-help.js`, kein Kontexthilfe-Anker) und Kommentare (`helpKeysInScripts`
 * entfernt sie vorher).
 */
export const LITERAL_HELP_KEY = /\b(?:helpKey|addHelpKey|help)\s*:\s*'(modules\.[^']+)'/g;

/** Leistenknopf mit API-Aktion: `workspace.js:describeAction` hängt `modules.<id>.actions.<name>.help` an; `<name>` darf ein Teil-Viewmodel tragen (`draft.addQuestion`). */
const API_ACTION = /\bapiAction\s*:\s*'([\w.]+)'/g;
/** Dateilokale Präfix-Konstante, z. B. `const HELP = 'modules.foo.types.';`. */
const HELP_PREFIX_CONST = /\bconst\s+(\w+)\s*=\s*'(modules\.[^']*)'/g;
/** Zusammengesetzter Schlüssel aus Präfix-Konstante und Rest: `help: \`${HELP}Result.x\``. */
const TEMPLATE_HELP_KEY = /\b(?:helpKey|addHelpKey|help)\s*:\s*`\$\{(\w+)\}([\w.-]+)`/g;

/** Geteilte Bausteine, deren wörtliche Schlüssel für jedes Modul gelten. */
export const SHARED_ANCHOR_SOURCES = ['js/core/stats-panel.js'];

/**
 * Alle Hilfeschlüssel, die die Skripte eines Moduls statisch preisgeben:
 * die Literale (`LITERAL_HELP_KEY`), Leistenknöpfe mit `apiAction` (als
 * `modules.<id>.actions.<name>.help`) und zusammengesetzte Schlüssel
 * `help: \`${HELP}…\``, sofern `HELP` eine dateilokale Konstante
 * `const HELP = 'modules.…'` ist; andere Ausdrücke bleiben unsichtbar.
 * Unterordner (`viewmodel/`) zählen mit.
 */
export function helpKeysInScripts(appDir, moduleId) {
  const dir = join(appDir, 'js', 'modules', moduleId);
  const keys = [];
  for (const file of scriptFiles(dir)) {
    const js = readFileSync(join(dir, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of js.matchAll(LITERAL_HELP_KEY)) keys.push([file, m[1]]);
    for (const m of js.matchAll(API_ACTION)) keys.push([file, `modules.${moduleId}.actions.${m[1]}.help`]);
    const prefixes = new Map([...js.matchAll(HELP_PREFIX_CONST)].map(m => [m[1], m[2]]));
    for (const m of js.matchAll(TEMPLATE_HELP_KEY)) {
      if (prefixes.has(m[1])) keys.push([file, prefixes.get(m[1]) + m[2]]);
    }
  }
  return keys;
}

/**
 * Die Skripte eines Modulordners samt Unterordnern (Teil-Viewmodels unter
 * `viewmodel/`), relativ mit `/`, sortiert; ohne Handbuchdateien.
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {string[]}
 */
function scriptFiles(dir, prefix = '') {
  const out = [];
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...scriptFiles(dir, rel));
    else if (entry.name.endsWith('.js') && !entry.name.endsWith('-help.js')) out.push(rel);
  }
  return out.sort();
}

/** Alle wörtlichen Hilfeschlüssel der geteilten Bausteine. */
export function helpKeysInSharedSources(appDir) {
  const keys = [];
  for (const rel of SHARED_ANCHOR_SOURCES) {
    const js = readFileSync(join(appDir, rel), 'utf8');
    for (const m of js.matchAll(LITERAL_HELP_KEY)) keys.push([rel, m[1]]);
  }
  return keys;
}

/**
 * Hilfeschlüssel, die eine Vorlage erst zur Laufzeit zusammensetzt
 * (`:data-help-key="…"`) — für `helpKeysInTemplates` unsichtbar. Jede Familie
 * zählt ihre Schlüssel aus der Quelle auf, die auch die Oberfläche benutzt.
 *
 * @type {Array<{ moduleId: string, keys: (appDir: string) => Promise<string[]> | string[] }>}
 */
export const BOUND_HELP_KEY_FAMILIES = [
  {
    // Captions of the chart editor's side panel, built in JavaScript
    // (chart-editor-help-anchors.test.js checks that every caption uses one).
    moduleId: 'core/chart-editor',
    keys: async () => {
      const { editorHelpKeys } = await import('../../js/core/chart/editor-help.js');
      return editorHelpKeys();
    },
  },
  {
    moduleId: 'pages/training',
    keys: async () => {
      const { STAT_KEYS, rowHelpKey } = await import('../../js/pages/training/widgets/value-distribution.js');
      return [...STAT_KEYS, 'within1'].map(rowHelpKey);
    },
  },
  {
    moduleId: 'attribute-test',
    keys: async () => {
      const { STAT_ROWS } = await import('../../js/modules/attribute-test/domain/report.js');
      return Object.entries(STAT_ROWS).flatMap(([kind, rows]) =>
        rows.map((key) => `modules.attribute-test.stats.${kind}.${key}`));
    },
  },
  {
    moduleId: 'outlier-test',
    keys: async () => {
      const { METRIC_KEYS, ESD_STEP_KEYS } = await import('../../js/modules/outlier-test/domain/analyze.js');
      return [
        ...METRIC_KEYS.map((k) => `modules.outlier-test.types.MethodMetrics.${k}`),
        ...ESD_STEP_KEYS.map((k) => `modules.outlier-test.types.EsdStep.${k}`),
      ];
    },
  },
  {
    moduleId: 'random-generator',
    keys: async (appDir) => {
      const base = join(appDir, 'js', 'modules', 'random-generator');
      const path = 'resources/view.html';
      const text = readFileSync(join(base, path), 'utf8');
      const { schema } = await loadModelSchema(join(base, 'domain', 'model.js'));
      return checkListBindings([{ path, text }], schema).helpKeys.map((key) => `modules.random-generator.${key}`);
    },
  },
];

/**
 * Collect runtime-bound help anchors belonging to the given module or page.
 * @param {string} appDir
 * @param {string} moduleId
 * @param {typeof BOUND_HELP_KEY_FAMILIES} [families]
 * @returns {Promise<string[]>}
 */
export async function boundHelpKeysOf(appDir, moduleId, families = BOUND_HELP_KEY_FAMILIES) {
  const keys = await Promise.all(families.filter((family) => family.moduleId === moduleId)
    .map((family) => family.keys(appDir)));
  return keys.flat();
}

/**
 * Alle Hilfe-Anker eines Moduls: Vorlage, Modul-Skripte, geteilte Bausteine
 * und die zur Laufzeit gebundenen Familien dieses Moduls.
 *
 * @param {string} appDir  Wurzel von app/dev
 * @param {string} moduleId
 * @param {typeof BOUND_HELP_KEY_FAMILIES} [families]  austauschbar für Tests
 * @returns {Promise<Set<string>>}
 */
export async function anchorKeysOf(appDir, moduleId, families = BOUND_HELP_KEY_FAMILIES) {
  const keys = new Set();
  for (const [, key] of helpKeysInTemplates(appDir, moduleId)) keys.add(key);
  for (const [, key] of helpKeysInScripts(appDir, moduleId)) keys.add(key);
  for (const [, key] of helpKeysInSharedSources(appDir)) keys.add(key);
  for (const key of await boundHelpKeysOf(appDir, moduleId, families)) keys.add(key);
  return keys;
}

/**
 * Die i18n-Suffixe aller erklärten Typedef-Properties eines Registry-Eintrags
 * — Setter-Schlüssel (`actions.<a>.keys`) und Kennzahlen von Lesefeldern
 * (`fields.<f>.keys`) und Läufen (`asyncTasks[].keys`), verschachtelt. Jede Property genau einmal: eine
 * Typedef an zwei Stellen hat EINEN Satz (`types.<Typedef>.<property>`).
 *
 * @param {{ actions?: Record<string, object>, fields?: Record<string, object>, asyncTasks?: object[] }} entry
 * @returns {string[]} sortiert, z. B. `types.Result.Cg`
 */
export function typedefHelpSuffixes(entry) {
  const out = new Set();
  const walk = (node) => {
    if (!node?.keys || !node.keysOf) return;
    // Wie `describeKeys` (api-catalog.js): `keysHelp` (Schema-Kommandos)
    // nennt den Hilfepfad ausdrücklich, sonst `types.<Typedef>`.
    const prefix = node.keysHelp ?? `types.${node.keysOf}`;
    const suffix = node.keysHelpSuffix ? `.${node.keysHelpSuffix}` : '';
    for (const [key, child] of Object.entries(node.keys)) {
      out.add(`${prefix}.${key}${suffix}`);
      walk(child);
    }
  };
  for (const action of Object.values(entry.actions ?? {})) walk(action);
  for (const field of Object.values(entry.fields ?? {})) walk(field);
  for (const task of entry.asyncTasks ?? []) walk(task);
  return [...out].sort();
}
