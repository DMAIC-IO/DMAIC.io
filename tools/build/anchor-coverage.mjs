/**
 * Abdeckungszahl „Beschriftungen mit Anker“.
 *
 * Zählt in den Vorlagen der freigegebenen Module (`*.html` im Modulordner und unter `resources/`) jede sichtbare Beschriftung
 * — `<label>`, `.dmike-kpi-label`, `.dmike-kpi-sub`, `.dmike-infobox__label`, `<th>` — und prüft, ob sie ein
 * Fragezeichen bekommt (`data-help-key` bzw. `:data-help-key` am Element
 * oder darin; bei `<th>` nur darin). A KPI sub line counts on its own: it
 * either names a figure with its own sentence (anchor) or only qualifies the
 * card's figure (exemption with reason) — context-help rule R6 (KPI sub lines).
 * An infobox label (verdict or warning headline of an infobox) counts the same
 * way: anchored on the sentence of what it names, or exempt with reason.
 * `agent:report` gibt die Zeile aus; hart prüft sie der
 * Test im echten Baum in `anchor-coverage.test.mjs` (keine Lücke, keine
 * Ausnahme ohne oder mit falscher Trefferzahl).
 *
 * Statisch, also blind für Beschriftungen, die erst ein Baustein zur
 * Laufzeit erzeugt (`DatasetPicker`-Slots); die prüft der generische
 * Geometrietest in `context-help.spec.js`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANCHOR_EXEMPTIONS } from './anchor-exemptions.mjs';

const HELP_ATTR = /(?:^|[\s:])data-help-key=/;
const PAIRED = [
  ['label', /<label\b([^>]*)>([\s\S]*?)<\/label>/g],
  ['th', /<th\b([^>]*)>([\s\S]*?)<\/th>/g],
];
/**
 * KPI caption, KPI sub line or infobox label up to its closing tag (same tag
 * name, not nested); group 3 is the class token, matched exactly.
 */
const KPI = /<([a-z][\w-]*)\b([^>]*\bclass="(?:[^"]*\s)?(dmike-kpi-(?:label|sub)|dmike-infobox__label)(?=[\s"])[^"]*"[^>]*)>([\s\S]*?)<\/\1>/g;
/** Kind per class token. */
const KIND_OF_CLASS = { 'dmike-kpi-label': 'kpi', 'dmike-kpi-sub': 'kpi-sub', 'dmike-infobox__label': 'infobox-label' };
const SNIPPET_MAX = 120;

/** Hat das Element sichtbaren Text — wörtlich oder per `x-text`? */
function hasCaption(attrs, inner) {
  if (/\bx-text=/.test(attrs) || /\bx-text=/.test(inner)) return true;
  return inner.replace(/<[^>]*>/g, '').trim() !== '';
}

/**
 * Das ganze Element samt Inhalt, Leerraum zusammengezogen, höchstens
 * `SNIPPET_MAX` Zeichen — so unterscheiden sich `<th>n</th>` und `<th>MW</th>`.
 */
function snippetOf(tag, attrs, inner) {
  const flat = `<${tag}${attrs}>${inner.trim()}</${tag}>`.replace(/\s+/g, ' ');
  return flat.length > SNIPPET_MAX ? `${flat.slice(0, SNIPPET_MAX - 1)}…` : flat;
}

/** 1-basierte Zeile eines Zeichenversatzes. */
function lineAt(html, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (html.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Alle zählbaren Beschriftungen einer Vorlage, in der Reihenfolge Label, Kopfzelle, KPI
 * (caption, sub line and infobox label in document order).
 * @param {string} html
 * @returns {Array<{ kind: 'label'|'kpi'|'kpi-sub'|'infobox-label'|'th', snippet: string, line: number, anchored: boolean }>}
 *   `snippet` ist das Element mit Inhalt (zusammengezogen, gekappt), `line` die Zeile seines öffnenden Tags.
 */
export function scanCaptions(html) {
  const out = [];
  for (const [kind, re] of PAIRED) {
    for (const m of html.matchAll(re)) {
      const [, attrs, inner] = m;
      if (!hasCaption(attrs, inner)) continue;
      out.push({
        kind, snippet: snippetOf(kind, attrs, inner), line: lineAt(html, m.index),
        // A header cell counts only with the key INSIDE it (a span around the
        // text): on the cell itself the badge lands at the cell's right edge,
        // far from the caption and in front of the next column.
        anchored: (kind !== 'th' && HELP_ATTR.test(attrs)) || HELP_ATTR.test(inner),
      });
    }
  }
  for (const m of html.matchAll(KPI)) {
    const [, tag, attrs, cls, inner] = m;
    const kind = KIND_OF_CLASS[cls];
    if (kind !== 'kpi' && !hasCaption(attrs, inner)) continue;
    out.push({
      kind, snippet: snippetOf(tag, attrs, inner), line: lineAt(html, m.index),
      anchored: HELP_ATTR.test(attrs) || HELP_ATTR.test(inner),
    });
  }
  return out;
}

/** Coverage result before the first file. */
function emptyCoverage() {
  return { total: 0, covered: 0, exempt: 0, missing: [], staleExemptions: [], exemptionCountMismatches: [] };
}

/** Add the captions of `files` in `dir` to `out`, reported under `id`. */
function countFiles(out, id, dir, files, own) {
  for (const e of own) {
    if (!e.reason?.trim()) throw new Error(`anchor-exemptions: ${id} „${e.match}“ ohne Grund`);
  }
  const hits = new Map(own.map(e => [e, 0]));
  for (const file of files) {
    for (const c of scanCaptions(readFileSync(join(dir, file), 'utf8'))) {
      out.total++;
      if (c.anchored) { out.covered++; continue; }
      const hit = own.find(e => c.snippet.includes(e.match));
      if (hit) { out.covered++; out.exempt++; hits.set(hit, hits.get(hit) + 1); continue; }
      out.missing.push(`${id}: ${file}:${c.line}: ${c.snippet}`);
    }
  }
  for (const [e, n] of hits) {
    if (n === 0) out.staleExemptions.push(`${id}: ${e.match}`);
    else if (e.count !== undefined && e.count !== n) {
      out.exemptionCountMismatches.push(`${id}: ${e.match}: erwartet ${e.count}, gefunden ${n}`);
    }
  }
}

/** Pages (`js/pages/<id>/<id>.html`) whose captions need an anchor like those of modules. */
export const ANCHORED_PAGES = ['training', 'settings'];

/**
 * Captions with an anchor on the checked pages. Exemptions live under `pages/<id>`.
 * @param {string} appDir  root of app/dev
 * @param {string[]} [pages]
 * @param {Record<string, Array<{ match: string, reason: string, count?: number }>>} [exemptions]
 * @returns {ReturnType<typeof countAnchorCoverage>}
 */
export function countPageAnchorCoverage(appDir, pages = ANCHORED_PAGES, exemptions = ANCHOR_EXEMPTIONS) {
  const out = emptyCoverage();
  for (const id of pages) {
    countFiles(out, `pages/${id}`, join(appDir, 'js', 'pages', id), [`${id}.html`], exemptions[`pages/${id}`] ?? []);
  }
  return out;
}

/**
 * Beschriftungen mit Anker über alle freigegebenen Module.
 * @param {string} appDir  Wurzel von app/dev
 * @param {Record<string, { available?: boolean }>} modules  Registry-Einträge
 * @param {Record<string, Array<{ match: string, reason: string, count?: number }>>} [exemptions]
 * @returns {{ total: number, covered: number, exempt: number, missing: string[],
 *   staleExemptions: string[], exemptionCountMismatches: string[] }}
 *   `covered` enthält die begründet ausgenommenen (`exempt`); `missing` je Lücke
 *   `<id>: <datei>:<zeile>: <element>`; `staleExemptions` je Ausnahme ohne Treffer
 *   `<id>: <match>`; `exemptionCountMismatches` je Ausnahme, deren `count` nicht
 *   zur Trefferzahl passt, `<id>: <match>: erwartet N, gefunden M`.
 *   Ein freigegebenes Modul ohne Ordner `js/modules/<id>` wird übersprungen.
 * @throws {Error} wenn eine Ausnahme keinen Grund nennt
 */
export function countAnchorCoverage(appDir, modules, exemptions = ANCHOR_EXEMPTIONS) {
  const out = emptyCoverage();
  for (const [id, entry] of Object.entries(modules)) {
    if (entry.available !== true) continue;
    const dir = join(appDir, 'js', 'modules', id);
    if (!existsSync(dir)) continue;
    const resDir = join(dir, 'resources');
    const files = [
      ...readdirSync(dir).filter(f => f.endsWith('.html')).sort(),
      ...(existsSync(resDir) ? readdirSync(resDir).filter(f => f.endsWith('.html')).sort().map(f => `resources/${f}`) : []),
    ];
    countFiles(out, id, dir, files, exemptions[id] ?? []);
  }
  return out;
}
