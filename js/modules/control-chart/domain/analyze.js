/**
 * D.Mike — Regelkarte für Variablen (I-MR, X̄-R, X̄-S): die Rechnung als
 * Zahlen (domain/analyze.js).
 *
 * Die Werte der gewählten Spalte gehen roh an die unveränderte Engine
 * (`engines/control-chart-engine.js`); diese Datei wählt nur die wirksamen
 * Eingaben (Stufen, Phase I, Ausschlüsse, eingefrorene Grenzen) und prüft
 * das Ergebnis auf Zeichenbares. Rein: keine Übersetzung, keine
 * Formatierung; Fehler sind Gründe (i18n-Schlüssel), keine Texte. Die
 * Altform rechnete jede Eingabe synchron, darum `derived`; `analyze` merkt
 * sich die letzte Eingabe, damit alle Ableitungen und die Ansicht zusammen
 * die Engine einmal je wirksamer Änderung rufen.
 */
import {
  getChartType, evaluateNelsonRules, secondaryChartRules, computeCapability, capabilitySigma, applyGiven,
  DEFAULT_ENABLED_RULES,
} from '../../../engines/control-chart-engine.js';
import { finiteOrNull, zipPoints } from '../../../core/api/api-results.js';
import { parseStages, activeStages, stagesOfCells } from '../../../engines/stage-boundaries.js';
import { annotationsOf, sameColumn } from './annotations.js';

export { sameColumn, parseStages, activeStages };

/** Unter zwei Werten rechnet das Modul nicht. */
export const MIN_VALUES = 2;

/**
 * Das gerechnete Ergebnis, wie `read().result` es liefert. Die Teilkarten
 * heißen je Kartentyp i/mr, xbar/r oder xbar/s.
 *
 * @typedef {object} Result
 * @property {'i-mr'|'xbar-r'|'xbar-s'} chartType  Kartentyp
 * @property {number} subgroupSize  Werte je Untergruppe
 * @property {number} n  Punkte der ersten Teilkarte
 * @property {number} baselineEnd  Einzelwerte der Basis
 * @property {number[]} stages  Stufengrenzen
 * @property {string[]} stageNames  names of the drawn stages from the stage column, empty without one
 * @property {boolean} frozen  eingefrorene Grenzen gelten
 * @property {boolean} meanFixed  historischer Mittelwert gilt
 * @property {boolean} sigmaFixed  historisches σ gilt
 * @property {Object<string, SubchartLimits>} subcharts  Grenzen je Teilkarte
 * @property {Capability|null} capability  Prozessfähigkeit
 * @property {Violation[]} violations  Regelverletzungen beider Teilkarten
 * @property {number[]} signals  verletzende Punkte beider Teilkarten ohne Doppelte
 */

/**
 * @typedef {object} SubchartLimits
 * @property {number|null} cl  Mittellinie
 * @property {number|null} ucl  obere Eingriffsgrenze
 * @property {number|null} lcl  untere Eingriffsgrenze
 * @property {number|null} sigma  Streuung der Punkte
 */

/**
 * @typedef {object} Capability
 * @property {number|null} [cp]  Cp, nur mit beiden Grenzen
 * @property {number|null} [cpu]  Cpu, nur mit oberer Grenze
 * @property {number|null} [cpl]  Cpl, nur mit unterer Grenze
 * @property {number|null} cpk  Cpk
 */

/**
 * @typedef {object} Violation
 * @property {number} index  Punkt, ab 0
 * @property {number} ruleId  Nelson-Regel
 * @property {string} subchart  Teilkarte: i, mr, xbar, r oder s
 */

/**
 * @typedef {object} Annotation
 * @property {string} comment  Kommentar zum Punkt
 * @property {boolean} excluded  Punkt aus den Grenzen ausgeschlossen
 * @property {string} date  Datum der Anmerkung (ISO)
 * @property {string} user  Verfasser der Anmerkung
 */

/**
 * Die für Phase II eingefrorenen Grenzen, Werte aus der Rechnung beim
 * Einfrieren.
 *
 * @typedef {object} FrozenLimits
 * @property {'i-mr'|'xbar-r'|'xbar-s'} chartTypeId  Kartentyp beim Einfrieren
 * @property {number} subgroupSize  Untergruppengröße beim Einfrieren
 * @property {object|null} columnRef  Spalte beim Einfrieren
 * @property {number|null} baselineEnd  Einzelwerte der Basis
 * @property {SubchartLimits} primary  Grenzen der ersten Teilkarte
 * @property {SubchartLimits} secondary  Grenzen der zweiten Teilkarte
 * @property {number[]} excludedIndices  ausgeschlossene Punkte
 */

/**
 * Grund, warum nicht gerechnet wurde (i18n-Schlüssel des Moduls).
 * @typedef {'errCompute'} Reason
 */

/**
 * Grenzen einer Teilkarte für die Rechnung: Zahl oder eine je Punkt.
 * @typedef {number|null|Array<number|null>} LimitValue
 */

/**
 * Eine Teilkarte, wie gezeichnet: Punkte und Grenzen; Grenzlisten haben
 * genau einen Eintrag je Punkt.
 * @typedef {object} Subchart
 * @property {Array<number|null>} values  Punkte; die MR-Reihe hat `null` an Index 0 und an Stufenbeginnen
 * @property {LimitValue} cl  Mittellinie
 * @property {LimitValue} ucl  obere Eingriffsgrenze
 * @property {LimitValue} lcl  untere Eingriffsgrenze
 * @property {LimitValue} sigma  Streuung der Punkte
 */

/**
 * Eine Stufe in Punkten der Teilkarten (Ende ausschließlich).
 * @typedef {{ start: number, end: number }} Segment
 */

/**
 * Das Rohergebnis, auf die gezeichneten Punkte gekürzt.
 * @typedef {object} Fit
 * @property {Object<string, Subchart>} subcharts  je Teilkarten-Id
 * @property {Segment[]|undefined} segments  Stufen, nur mit Stufen
 */

/**
 * Grenzen einer Teilkarte beim Einfrieren (`null` für eine nicht endliche).
 * @typedef {{ cl: number|null, ucl: number|null, lcl: number|null, sigma: number|null }} Limits
 */

/**
 * Was an die Engine geht: die wirksamen Eingaben.
 * @typedef {object} Inputs
 * @property {number[]} values  Werte der Spalte (nur echte Zahlen)
 * @property {'i-mr'|'xbar-r'|'xbar-s'} chartTypeId  Kartentyp
 * @property {number} n  Untergruppengröße
 * @property {number|null} baselineCount  Werte der Phase I, `null` für alle
 * @property {number[]} stages  wirksame Stufengrenzen, innerhalb `(0, N)`
 * @property {string[]|null} stageNames  one name per stage from the stage column, `null` when no column is in use
 * @property {number[]} enabledRules  angehakte Nelson-Regeln
 * @property {number[]} excluded  ausgeschlossene Punkte als Index ihres ersten Einzelwerts, sortiert
 * @property {{ primary: Limits, secondary: Limits }|null} frozen  eingefrorene Grenzen, nur wenn sie gelten
 * @property {{ mean: number|null, sigma: number|null }} given  historische Werte, leer mit eingefrorenen Grenzen
 * @property {number|null} usl  obere Spezifikationsgrenze
 * @property {number|null} lsl  untere Spezifikationsgrenze
 * @property {string[]|null} rows  worksheet row id per value, `null` when the sheet has no row ids
 */

/**
 * Was `analyze` liefert: Ergebnis oder Fehlergrund. `ct` ist die
 * Kartendefinition der Engine (Teilkarten-Ids und Achsentexte).
 * @typedef {{ index: number, ruleId: number }} RuleHit  a point violating a rule, within one subchart
 * @typedef {{ status: 'ok', ct: any, fit: Fit, primaryViolations: RuleHit[],
 *   secondaryViolations: RuleHit[], capability: object|null, baselineEnd: number,
 *   n: number, stages: number[], stageNames: string[], stageColumn: boolean, frozen: boolean, meanFixed: boolean, sigmaFixed: boolean, misaligned: number[], rows: string[]|null }
 *   | { status: 'error', reason: Reason }} Analysis
 */

/**
 * Points of the first subchart checked against the specification limits.
 * @typedef {object} SpecCheck
 * @property {number} outOfSpec  points outside the limits
 * @property {number} total  points checked
 */

/**
 * Die Rechenfunktion: Kartentyp, Werte, Untergruppe, Ende der Basis, Stufen,
 * Ausschlüsse → Rohergebnis der Engine.
 * @typedef {(chartTypeId: string, values: number[], n: number, baselineEnd: number,
 *   stages: number[]|undefined, excluded: number[]) => any} Engine
 */

/**
 * Stufengrenzen, die in eine Untergruppe fallen (kein Vielfaches von n); die
 * Engine zählt eine solche Untergruppe zur früheren Stufe.
 * @param {number[]} stages letzte Punkte je Stufe (ab 1)
 * @param {number} n Untergruppengröße
 * @returns {number[]}
 */
export function misalignedStages(stages, n) {
  if (!(n > 1)) return [];
  return stages.filter((b) => b % n !== 0);
}

/**
 * Die Indizes der Anmerkungen mit Ausschluss, sortiert. Ein Kommentar ohne
 * Ausschluss zählt nicht.
 * @param {Object<string, Annotation|null|undefined>|null|undefined} annotations
 * @returns {number[]}
 */
export function excludedOf(annotations) {
  if (!annotations || typeof annotations !== 'object') return [];
  return Object.keys(annotations)
    .filter((k) => annotations[k]?.excluded)
    .map(Number)
    .sort((a, b) => a - b);
}

/**
 * Ob die eingefrorenen Grenzen gelten: gleicher Kartentyp, gleiche
 * Untergruppe, gleiche Spalte und keine Stufen. Grenzen ohne Spalte gelten
 * weiter.
 * @param {FrozenLimits|null|undefined} frozen
 * @param {{ chartTypeId: string, subgroupSize: number, columnRef: any }} model
 * @param {boolean} usingStages
 * @returns {boolean}
 */
export function frozenApplies(frozen, model, usingStages) {
  if (!frozen || usingStages) return false;
  if (frozen.chartTypeId !== model.chartTypeId || frozen.subgroupSize !== model.subgroupSize) return false;
  return !frozen.columnRef || sameColumn(frozen.columnRef, model.columnRef);
}

/** @param {any} l @returns {Limits} */
const limitsOf = (l) => ({ cl: l?.cl ?? null, ucl: l?.ucl ?? null, lcl: l?.lcl ?? null, sigma: l?.sigma ?? null });

/**
 * Was an die Engine geht. Ohne Bezug, bei nicht lesbarer Spalte (gelöscht),
 * bei unbekanntem Kartentyp oder unter zwei Werten `null` (leere Ausgabe
 * ohne Meldung). Es zählen nur echte Zahlen (kein `NaN`, kein Text wie
 * „2,5“, kein `null`); die Stufen sind die wirksamen.
 * @param {any} model Stand des Models
 * @param {{ values: (ref: object) => any[]|null, rowIds?: (ref: object) => string[]|null }} read Spaltenleser (`sourceColumns`)
 * @returns {Inputs|null}
 */
export function inputsOf(model, read) {
  if (!model?.columnRef || !getChartType(model.chartTypeId)) return null;
  const raw = read.values(model.columnRef);
  if (!Array.isArray(raw)) return null;
  const isValue = (/** @type {any} */ v) => typeof v === 'number' && !Number.isNaN(v);
  const values = raw.filter(isValue);
  if (values.length < MIN_VALUES) return null;
  // The row behind each value: annotations with a row key follow it.
  const ids = read.rowIds?.(model.columnRef) ?? null;
  const rows = ids && ids.length === raw.length ? ids.filter((_, i) => isValue(raw[i])) : null;
  // The stage column wins over the typed boundaries while it can be read.
  const cells = model.stageRef ? read.values(model.stageRef) : null;
  const named = Array.isArray(cells) ? stagesOfCells(raw.map((_, i) => cells[i]).filter((_, i) => isValue(raw[i])), values.length) : null;
  const stages = named ? named.boundaries : activeStages(model.stagesText, values.length);
  const frozen = frozenApplies(model.frozenLimits, model, stages.length > 0)
    ? { primary: limitsOf(model.frozenLimits.primary), secondary: limitsOf(model.frozenLimits.secondary) }
    : null;
  return {
    values,
    chartTypeId: model.chartTypeId,
    n: model.subgroupSize,
    baselineCount: model.baselineCount ?? null,
    stages,
    stageNames: named ? named.names : null,
    enabledRules: Array.isArray(model.enabledRules) ? [...model.enabledRules] : [...DEFAULT_ENABLED_RULES],
    // The engine reads raw-value indices; a subgroup drops out with any of its values.
    excluded: excludedOf(annotationsOf(model, rows)).map((i) => i * model.subgroupSize),
    frozen,
    // Frozen limits win: they already hold the values they were frozen with.
    given: frozen ? { mean: null, sigma: null } : { mean: model.historicalMean ?? null, sigma: model.historicalSigma ?? null },
    usl: model.usl ?? null,
    lsl: model.lsl ?? null,
    rows,
  };
}

/** @param {readonly unknown[]} a @param {readonly unknown[]} b @returns {boolean} */
function sameList(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

const LIMIT_KEYS = /** @type {const} */ (['cl', 'ucl', 'lcl', 'sigma']);

/** @param {Limits} a @param {Limits} b @returns {boolean} */
const sameLimits = (a, b) => LIMIT_KEYS.every((k) => Object.is(a[k], b[k]));

/** @param {Inputs['frozen']} a @param {Inputs['frozen']} b @returns {boolean} */
function sameFrozen(a, b) {
  if (a === null || b === null) return a === b;
  return sameLimits(a.primary, b.primary) && sameLimits(a.secondary, b.secondary);
}

/** @param {string[]|null} a @param {string[]|null} b @returns {boolean} */
const sameRows = (a, b) => (a === null || b === null ? a === b : sameList(a, b));

/** @param {Inputs|null} a @param {Inputs|null} b @returns {boolean} */
function sameInputs(a, b) {
  if (a === null || b === null) return a === b;
  return a.chartTypeId === b.chartTypeId
    && Object.is(a.n, b.n) && Object.is(a.baselineCount, b.baselineCount)
    && Object.is(a.usl, b.usl) && Object.is(a.lsl, b.lsl)
    && sameList(a.values, b.values) && sameList(a.stages, b.stages)
    && sameList(a.enabledRules, b.enabledRules) && sameList(a.excluded, b.excluded)
    && sameFrozen(a.frozen, b.frozen)
    && Object.is(a.given.mean, b.given.mean) && Object.is(a.given.sigma, b.given.sigma)
    && sameRows(a.rows ?? null, b.rows ?? null)
    && sameRows(a.stageNames ?? null, b.stageNames ?? null);
}

/** @param {Inputs} i @returns {Inputs} */
function copyInputs(i) {
  return {
    ...i,
    values: [...i.values],
    stages: [...i.stages],
    stageNames: i.stageNames ? [...i.stageNames] : null,
    enabledRules: [...i.enabledRules],
    excluded: [...i.excluded],
    rows: i.rows ? [...i.rows] : null,
    given: { ...i.given },
    frozen: i.frozen && { primary: { ...i.frozen.primary }, secondary: { ...i.frozen.secondary } },
  };
}

/**
 * Die letzte Eingabe und ihr Ergebnis.
 * @type {{ inputs: Inputs|null, analysis: Analysis|null }|null}
 */
let last = null;

/** Wie oft die Engine für das Modul gerechnet hat (Zählung für Tests). */
let runs = 0;

/**
 * Wie oft `analyzeWith` die Engine bisher gerufen hat. Nur zum Zählen in
 * Tests; der Wert steigt nur, wenn wirklich gerechnet wird.
 * @returns {number}
 */
export function engineRuns() { return runs; }

/**
 * Die Engine: die Rechenfunktion des Kartentyps.
 * @type {Engine}
 */
export const computeChart = (chartTypeId, values, n, baselineEnd, stages, excluded) =>
  /** @type {any} */ (getChartType(chartTypeId)).compute(values, n, baselineEnd, stages, excluded);

/**
 * Rechnet die Regelkarte. `inputs` `null` → `null`: keine Ausgabe, kein
 * Fehler. Bei gleicher Eingabe wie beim letzten Aufruf (Werte und Listen
 * flach, übrige Eingaben einzeln verglichen) kommt dasselbe Objekt zurück,
 * auch für Fehler und `null`; es wird nicht verändert.
 * @param {Inputs|null} inputs
 * @returns {Analysis|null}
 */
export function analyze(inputs) {
  if (last && sameInputs(last.inputs, inputs)) return last.analysis;
  const analysis = analyzeWith(computeChart, inputs);
  last = { inputs: inputs && copyInputs(inputs), analysis };
  return analysis;
}

/**
 * Das Ende der Phase I in Einzelwerten. Mit Stufen gilt es nicht (alle
 * Werte). Sonst höchstens so viele Werte, wie Punkte daraus entstehen: bei
 * I-MR alle N, bei X̄ die Werte der vollen Untergruppen (der Rest am Ende
 * bildet keinen Punkt). Phase I darüber oder leer heißt „alle“.
 * @param {number|null} baselineCount
 * @param {number} N Zahl der Werte
 * @param {string} chartTypeId
 * @param {number} n Untergruppengröße
 * @param {boolean} usingStages
 * @returns {number}
 */
export function baselineEndOf(baselineCount, N, chartTypeId, n, usingStages) {
  if (usingStages) return N;
  const cap = chartTypeId === 'i-mr' ? N : Math.floor(N / n) * n;
  return baselineCount ? Math.min(baselineCount, cap) : cap;
}

/** @param {unknown} v @returns {boolean} */
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** @param {LimitValue} v @returns {boolean} */
const finiteLimit = (v) => (Array.isArray(v) ? v.every(finite) : finite(v));

/**
 * Eine Grenzliste auf die Zahl der Punkte gekürzt (die Engine legt bei
 * Stufen mit einem Rest am Ende einen Eintrag hinter den letzten Punkt).
 * @param {any} v @param {number} len
 * @returns {LimitValue}
 */
const trim = (v, len) => (Array.isArray(v) ? v.slice(0, len) : v);

/**
 * Das Rohergebnis auf die gezeichneten Punkte gekürzt: Grenzlisten mit genau
 * einem Eintrag je Punkt, Stufen innerhalb der Punkte, leere Stufen
 * entfallen.
 * @param {any} raw
 * @param {string[]} ids Teilkarten-Ids
 * @param {Inputs['frozen']} frozen eingefrorene Grenzen statt der gerechneten
 * @returns {Fit}
 */
function fitOf(raw, ids, frozen) {
  /** @type {Object<string, Subchart>} */
  const subcharts = {};
  ids.forEach((id, k) => {
    const sc = raw.subcharts[id];
    const values = [...sc.values];
    const lim = frozen ? (k === 0 ? frozen.primary : frozen.secondary) : sc;
    subcharts[id] = {
      values,
      cl: trim(lim.cl, values.length),
      ucl: trim(lim.ucl, values.length),
      lcl: trim(lim.lcl, values.length),
      sigma: trim(lim.sigma, values.length),
    };
  });
  const K = subcharts[ids[0]].values.length;
  const segments = !frozen && Array.isArray(raw.segments)
    ? raw.segments
      .map((/** @type {Segment} */ s) => ({ start: s.start, end: Math.min(s.end, K) }))
      .filter((/** @type {Segment} */ s) => s.end > s.start)
    : undefined;
  return { subcharts, segments };
}

/**
 * Ob alle gezeichneten Zahlen endlich sind: jeder Punkt beider Teilkarten
 * (außer `null` der MR-Reihe an Index 0 und an Stufenbeginnen), jede Grenze
 * und jedes σ, auch eingefrorene; die erste Teilkarte hat mindestens einen
 * Punkt.
 * @param {Fit} fit @param {string} chartTypeId @param {string[]} ids
 * @returns {boolean}
 */
function plottable(fit, chartTypeId, ids) {
  if (fit.subcharts[ids[0]].values.length === 0) return false;
  const gaps = new Set([0, ...(fit.segments || []).map((s) => s.start)]);
  return ids.every((id, k) => {
    const sc = fit.subcharts[id];
    const mayGap = chartTypeId === 'i-mr' && k === 1;
    return sc.values.every((v, i) => (mayGap && gaps.has(i) ? v === null : finite(v)))
      && LIMIT_KEYS.every((key) => finiteLimit(sc[key]));
  });
}

/**
 * The points the key figures describe: the last stage, or all without stages.
 * @param {Fit} fit @param {string} id subchart id
 * @returns {number[]}
 */
function currentPoints(fit, id) {
  const { values } = fit.subcharts[id];
  const seg = fit.segments?.at(-1);
  return /** @type {number[]} */ ((seg ? values.slice(seg.start, seg.end) : values).filter((v) => v !== null));
}

/**
 * The names of the drawn stages. A stage that lies inside one subgroup draws no
 * segment; its name drops out, the others keep theirs.
 * @param {Segment[]|undefined} segments
 * @param {Inputs} inputs
 * @returns {string[]} one per segment, `[]` without a stage column or stages
 */
function stageNamesOf(segments, { stageNames, stages, n, values }) {
  if (!stageNames || !segments || stages.length === 0) return [];
  const ends = [...stages, values.length].map((b) => Math.ceil(b / n));
  return segments.map((s) => stageNames[ends.findIndex((end) => end >= s.end)] ?? '');
}

/** @param {LimitValue} v @returns {number|null} */
const lastOf = (v) => (Array.isArray(v) ? v[v.length - 1] : v);

/**
 * Die Rechnung selbst, ohne Merker, mit wählbarer Engine (Tests stubben sie,
 * um Würfe und nicht endliche Werte zu prüfen). Wie die Altform: mit
 * geltenden eingefrorenen Grenzen rechnet die Engine nur die Punkte, die
 * Grenzen kommen aus Phase II; sonst rechnet sie mit Phase I, Stufen und
 * Ausschlüssen. Nelson-Regeln je Stufe an der ersten Teilkarte, an der
 * zweiten nur die dort erlaubten; die Fähigkeit aus der letzten Stufe. Ein
 * Wurf der Engine und ein nicht endlicher gezeichneter Wert werden zum Grund
 * `errCompute` (Ursache per `console.warn`); eine nicht endliche Fähigkeit
 * ist kein Fehler.
 * @param {Engine} engine
 * @param {Inputs|null} inputs
 * @returns {Analysis|null}
 */
export function analyzeWith(engine, inputs) {
  if (inputs === null) return null;
  const { values, chartTypeId, n, stages, enabledRules, excluded, frozen, given, usl, lsl } = inputs;
  const ct = getChartType(chartTypeId);
  const ids = ct.subcharts.map((/** @type {{ id: string }} */ s) => s.id);
  const usingStages = stages.length > 0;
  const baselineEnd = baselineEndOf(inputs.baselineCount, values.length, chartTypeId, n, usingStages);
  runs += 1;
  /** @type {Fit} */
  let fit;
  /** @type {RuleHit[]} */
  let primaryViolations;
  /** @type {RuleHit[]} */
  let secondaryViolations;
  try {
    const raw = engine(chartTypeId, values, n, baselineEnd, usingStages ? stages : undefined, excluded);
    fit = fitOf(applyGiven(chartTypeId, raw, n, given), ids, frozen);
    if (!plottable(fit, chartTypeId, ids)) {
      console.warn('control-chart: nicht endliche Werte', ids.map((id) => {
        const sc = fit.subcharts[id];
        return { id, cl: lastOf(sc.cl), ucl: lastOf(sc.ucl), lcl: lastOf(sc.lcl), sigma: lastOf(sc.sigma) };
      }));
      return { status: 'error', reason: 'errCompute' };
    }
    const p = fit.subcharts[ids[0]];
    const s = fit.subcharts[ids[1]];
    primaryViolations = evaluateNelsonRules(p.values, p.cl, p.sigma, enabledRules, fit.segments);
    secondaryViolations = evaluateNelsonRules(s.values, s.cl, s.sigma, secondaryChartRules(enabledRules), fit.segments);
  } catch (e) {
    console.warn('control-chart: Rechnung fehlgeschlagen', e);
    return { status: 'error', reason: 'errCompute' };
  }
  const p = fit.subcharts[ids[0]];
  const capability = computeCapability(
    currentPoints(fit, ids[0]),
    /** @type {number} */ (lastOf(p.cl)),
    /** @type {number} */ (capabilitySigma(chartTypeId, /** @type {number} */ (lastOf(p.sigma)), n)),
    usl, lsl,
  );
  return {
    status: 'ok',
    ct,
    fit,
    primaryViolations,
    secondaryViolations,
    capability,
    baselineEnd,
    n,
    stages: [...stages],
    stageNames: stageNamesOf(fit.segments, inputs),
    stageColumn: Boolean(inputs.stageNames),
    frozen: Boolean(frozen),
    meanFixed: given.mean !== null,
    sigmaFixed: given.sigma !== null,
    misaligned: chartTypeId === 'i-mr' ? [] : misalignedStages(stages, n),
    rows: inputs.rows ?? null,
  };
}

/**
 * Je Paar aus Punkt und Regel ein Eintrag, nach Punkt sortiert (gleiche
 * Punkte in Reihenfolge der Prüfung).
 * @param {RuleHit[]} violations
 * @returns {RuleHit[]}
 */
export function uniqueViolations(violations) {
  /** @type {RuleHit[]} */
  const unique = [];
  const seen = new Set();
  for (const v of violations) {
    const k = `${v.index}-${v.ruleId}`;
    if (!seen.has(k)) { seen.add(k); unique.push({ index: v.index, ruleId: v.ruleId }); }
  }
  return unique.sort((a, b) => a.index - b.index);
}

/**
 * The rule violations of both subcharts: one entry per point, rule and
 * subchart, sorted by point, at the same point the first subchart first. Both
 * subcharts count their points alike, so an index means the same sample.
 * @param {Extract<Analysis, { status: 'ok' }>} analysis
 * @returns {Violation[]}
 */
export function allViolations(analysis) {
  const [first, second] = analysis.ct.subcharts.map((/** @type {{ id: string }} */ s) => s.id);
  return [
    ...uniqueViolations(analysis.primaryViolations).map((v) => ({ ...v, subchart: first })),
    ...uniqueViolations(analysis.secondaryViolations).map((v) => ({ ...v, subchart: second })),
  ].sort((a, b) => a.index - b.index);
}

/**
 * Number of plotted points of the first subchart; 0 without an ok analysis.
 * @param {any} analysis
 * @returns {number}
 */
export function pointCount(analysis) {
  return analysis?.status === 'ok' ? analysis.fit.subcharts[analysis.ct.subcharts[0].id].values.length : 0;
}

/**
 * The points violating a rule on at least one subchart, each once, ascending.
 * @param {Extract<Analysis, { status: 'ok' }>} analysis
 * @returns {number[]}
 */
export function signalsOf(analysis) {
  return [...new Set(allViolations(analysis).map((v) => v.index))];
}

/**
 * Das Ergebnis in der Form von `read().result` der Altform; keine
 * Funktionen, Zahlen über `finiteOrNull`, Grenzen bei Stufen die der letzten
 * Stufe.
 * @param {Analysis|null} analysis
 * @returns {Result|null} null ohne Ergebnis oder bei Fehler
 */
export function resultOf(analysis) {
  if (analysis?.status !== 'ok') return null;
  const { ct, fit } = analysis;
  const ids = ct.subcharts.map((/** @type {{ id: string }} */ s) => s.id);
  /** @type {Object<string, SubchartLimits>} */
  const subcharts = {};
  for (const id of ids) {
    const sc = fit.subcharts[id];
    subcharts[id] = {
      cl: finiteOrNull(lastOf(sc.cl)), ucl: finiteOrNull(lastOf(sc.ucl)),
      lcl: finiteOrNull(lastOf(sc.lcl)), sigma: finiteOrNull(lastOf(sc.sigma)),
    };
  }
  const cap = analysis.capability;
  return {
    chartType: ct.id,
    subgroupSize: analysis.n,
    n: fit.subcharts[ids[0]].values.length,
    baselineEnd: analysis.baselineEnd,
    stages: [...analysis.stages],
    stageNames: [...analysis.stageNames],
    frozen: analysis.frozen,
    meanFixed: analysis.meanFixed,
    sigmaFixed: analysis.sigmaFixed,
    subcharts,
    capability: cap ? /** @type {Capability} */ (Object.fromEntries(Object.entries(cap).map(([k, v]) => [k, finiteOrNull(v)]))) : null,
    violations: allViolations(analysis),
    signals: signalsOf(analysis),
  };
}

/**
 * Je Punkt der ersten Teilkarte eine Zeile: je Teilkarte der Punkt und seine
 * Grenzen (`i`, `iCl`, `iUcl`, `iLcl`, `mr`, … bzw. `xbar…`, `r…`/`s…`),
 * dazu `signal` (Verletzung auf einer der beiden Teilkarten). Genau so viele Zeilen wie Punkte.
 * @param {Analysis|null} analysis
 * @returns {Array<Object<string, number|boolean|null>>} leer ohne Ergebnis oder bei Fehler
 */
export function pointsOf(analysis) {
  if (analysis?.status !== 'ok') return [];
  const { ct, fit } = analysis;
  /** @type {Record<string, any>} */
  const cols = {};
  for (const { id } of ct.subcharts) {
    const sc = fit.subcharts[id];
    cols[id] = sc.values;
    cols[`${id}Cl`] = sc.cl;
    cols[`${id}Ucl`] = sc.ucl;
    cols[`${id}Lcl`] = sc.lcl;
  }
  return zipPoints(cols, { signal: signalsOf(analysis) }).rows;
}

/**
 * Die Grenzen für Phase II aus einer Rechnung ohne Stufen (skalare Grenzen),
 * wie die Altform sie speicherte: Kartentyp, Untergruppe und Spalte des
 * Models, Ende der Basis, Grenzen beider Teilkarten, Ausschlüsse.
 * @param {any} model
 * @param {Analysis|null} analysis
 * @returns {FrozenLimits|null} null ohne Ergebnis, bei Fehler oder mit Stufen
 */
export function freezeLimitsOf(model, analysis) {
  if (analysis?.status !== 'ok' || analysis.stages.length > 0) return null;
  const ids = analysis.ct.subcharts.map((/** @type {{ id: string }} */ s) => s.id);
  /** @param {Subchart} sc @returns {SubchartLimits} */
  const grab = (sc) => ({
    cl: finiteOrNull(sc.cl), ucl: finiteOrNull(sc.ucl), lcl: finiteOrNull(sc.lcl), sigma: finiteOrNull(sc.sigma),
  });
  const ref = model.columnRef;
  return {
    chartTypeId: model.chartTypeId,
    subgroupSize: model.subgroupSize,
    columnRef: ref ? { instanceId: ref.instanceId, sheetId: ref.sheetId, columnId: ref.columnId } : null,
    baselineEnd: analysis.baselineEnd,
    primary: grab(analysis.fit.subcharts[ids[0]]),
    secondary: grab(analysis.fit.subcharts[ids[1]]),
    excludedIndices: excludedOf(annotationsOf(model, analysis.rows)),
  };
}

/**
 * The points of the first subchart outside the specification. With stages
 * only the last stage counts, as for the capability.
 * @param {Analysis|null} analysis
 * @param {{ usl?: number|null, lsl?: number|null }} model
 * @returns {SpecCheck|null} null without a specification limit, without a result or on error
 */
export function specCheckOf(analysis, model) {
  const { usl = null, lsl = null } = model;
  if (analysis?.status !== 'ok' || (usl === null && lsl === null)) return null;
  const points = currentPoints(analysis.fit, analysis.ct.subcharts[0].id);
  return {
    outOfSpec: points.filter((v) => (usl !== null && v > usl) || (lsl !== null && v < lsl)).length,
    total: points.length,
  };
}

/**
 * Whether frozen limits are in use: what the computation did, or without a
 * result whether the stored limits fit the settings.
 * @param {any} model
 * @param {Analysis|{ error: unknown }|null} analysis
 * @returns {boolean}
 */
export function frozenInUse(model, analysis) {
  if (analysis && 'status' in analysis && analysis.status === 'ok') return analysis.frozen;
  return frozenApplies(model.frozenLimits, model, parseStages(model.stagesText).length > 0);
}

/**
 * Der Grund, warum nicht gerechnet wurde. Ein Fehlerobjekt eines `computed`
 * (`{ error }`, Wurf außerhalb der Engine) zählt als `errCompute`.
 * @param {Analysis|{ error: unknown }|null} analysis
 * @returns {Reason|null} null mit Ergebnis oder ohne Ausgabe
 */
export function errorOf(analysis) {
  if (!analysis) return null;
  if ('status' in analysis) return analysis.status === 'error' ? analysis.reason : null;
  return 'error' in analysis ? 'errCompute' : null;
}
