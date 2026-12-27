/**
 * D.Mike — Regression: Übernahme aus dem Versuchsplaner (domain/design-preset.js). Rein.
 *
 * `experimentOptions` bildet aus den Versuchen der Planer-Instanzen die
 * Übernahme-Optionen (je Planer × Antwort × Variante, wie die Altform
 * `listExperimentImports`). `designPreset` rechnet aus den geplanten Termen
 * und den Daten die Polynom-Vorgabe (wie die Altform `applyDesignTerms`):
 * Grad = höchste Termordnung; ausgeschlossen sind erzeugte Terme außerhalb
 * des Plans und Terme, die die Daten nicht schätzen können (vermengt).
 * Lässt das Modell keinen Restfreiheitsgrad, bleibt es ganz, wenn Lenth es
 * beurteilen kann; sonst fallen die letzten Terme in hierarchischer Folge weg. `importArgsOf` macht aus einer Option die Angaben des
 * Kommandos `importExperiment`; `pendingPresetFields` rechnet die offene
 * Vorgabe, die das Kommando hinterlässt, sobald die Daten lesbar sind.
 */
import { generatePolynomialTerms, compileModelSpec, estimableTerms } from '../../../engines/regression-engine.js';
import { defaultActiveTerms, quadTermId, parseTermId, compareTermIds } from '../../../engines/doe-terms.js';
import { readInputs, inputReader, polyData, wholePlotsOf } from './analyze.js';
import { lenthApplies } from './effects.js';
import { noticeBasis, readCol } from './columns.js';

/**
 * Der Versuch einer Planer-Instanz; `experiment` ist `null`, solange der
 * Planer kein Arbeitsblatt hat.
 * @typedef {{ plannerId: string, experiment: any }} PlannerExperiment
 */

/**
 * Eine Übernahme-Option.
 * @typedef {object} ImportOption
 * @property {string} key  `<planner>|raw|mean|lnvar|<Antwort>`
 * @property {string} label  Versuchsname — Antwort (Variante)
 * @property {Array<{ instanceId: string, sheetId: string, columnId: string }>} factorRefs  Faktorspalten
 * @property {{ instanceId: string, sheetId: string, columnId: string }} yRef  Antwortspalte
 * @property {{ instanceId: string, sheetId: string, columnId: string }} [wholePlotRef]  whole plot column of a split-plot design
 * @property {{ instanceId: string, sheetId: string, columnId: string }} [blockRef]  block column of a plan in blocks
 * @property {string[]} designTerms  geplante Terme (kanonisch)
 * @property {string} experimentId  Planer-Instanz
 * @property {string} sourceColumn  Spalten-id der Antwort
 * @property {'identity'|'mean'|'lnvar'} transform  Variante
 */

/**
 * @param {PlannerExperiment[]} experiments
 * @returns {ImportOption[]}
 */
export function experimentOptions(experiments) {
  /** @type {ImportOption[]} */
  const out = [];
  for (const { plannerId: expId, experiment: exp } of experiments ?? []) {
    if (!exp) continue;
    const wsRef = exp?.runMatrix?.worksheetRef;
    const tags = exp?.runMatrix?.columnTags;
    if (!wsRef || !tags) continue;
    const at = (/** @type {string} */ columnId) => ({ instanceId: wsRef.instanceId, sheetId: wsRef.sheetId, columnId });
    const factorRefs = tags.factors.map(at);
    const k = tags.factors.length;
    const designTerms = Array.isArray(exp.plannedTerms?.terms)
      ? [...exp.plannedTerms.terms]
      : [...defaultActiveTerms(k),
        ...Array.from({ length: k }, (_, i) => (exp.factors?.[i]?.kind === 'categorical' ? null : quadTermId(i))).filter(Boolean)]
        .sort(compareTermIds);
    const expLabel = exp.name || `DoE ${expId.slice(0, 6)}`;
    (exp.responseColumns || []).forEach((/** @type {any} */ resp, /** @type {number} */ i) => {
      const base = { factorRefs, designTerms, experimentId: expId, ...(tags.wholePlot ? { wholePlotRef: at(tags.wholePlot) } : {}), ...(tags.block ? { blockRef: at(tags.block) } : {}) };
      out.push({ ...base, key: `${expId}|raw|${i}`, label: `${expLabel} — ${resp.name}`, yRef: at(resp.columnId), sourceColumn: resp.columnId, transform: 'identity' });
      if (resp.meanColumnId) {
        out.push({ ...base, key: `${expId}|mean|${i}`, label: `${expLabel} — ${resp.name} (Mean)`, yRef: at(resp.meanColumnId), sourceColumn: resp.meanColumnId, transform: 'mean' });
      }
      if (resp.lnVarColumnId) {
        out.push({ ...base, key: `${expId}|lnvar|${i}`, label: `${expLabel} — ${resp.name} (lnVar)`, yRef: at(resp.lnVarColumnId), sourceColumn: resp.lnVarColumnId, transform: 'lnvar' });
      }
    });
  }
  return out;
}

/**
 * Die Vorgabe aus dem Versuch.
 * @typedef {object} Preset
 * @property {1|2|3} polyDegree  Grad
 * @property {string[]} excludedTerms  ausgeschlossene Terme
 * @property {{ aliased: Array<{ term: string, with: string[] }>, saturated: string[] }} notice  Hinweis
 * @property {boolean} fullModel  saturated and kept, because Lenth's method judges it
 */

/**
 * Degree of a term: X → 1, X² or X·Y → 2, X·Y·Z → 3 (canonical ids never give X³ or X²·Y).
 * @param {string} id @returns {number}
 */
const orderOf = (id) => {
  const parts = id.split('·').length;
  if (parts >= 3) return 3;
  return (parts === 2 || id.endsWith('²')) ? 2 : 1;
};

/**
 * @param {string[]} designTerms  kanonische Term-ids des Plans
 * @param {any[]} predictors  in der Folge der X
 * @param {{ columns: Record<string, any[]>, y: number[] }} data  gefilterte Zeilen
 * @param {Array<string|number|null>|null} [wholePlots]  whole plot of each row, split-plot only
 * @param {Array<string|number|null>|null} [blocks]  block of each row, random blocks only
 * @returns {Preset}
 */
export function designPreset(designTerms, predictors, data, wholePlots = null, blocks = null) {
  const names = predictors.map((p) => p.id);
  /** @type {string[]} */
  const wanted = [];
  for (const canon of [...designTerms].sort(compareTermIds)) {
    const t = parseTermId(canon);
    if (!t || t.factors.some((/** @type {number} */ f) => f >= names.length)) continue;
    if (t.kind === 'main') wanted.push(names[t.factors[0]]);
    else if (t.kind === 'quad') {
      if (predictors[t.factors[0]].kind === 'categorical') continue;
      wanted.push(`${names[t.factors[0]]}²`);
    } else wanted.push(t.factors.map((/** @type {number} */ f) => names[f]).join('·'));
  }
  const n = data.y.length;
  const planned = estimate(wanted, predictors, data);
  const full = saturatedModel(planned, wanted, predictors, data, wholePlots, blocks);
  const { degree, generated, terms, aliased, width, used } = full ?? planned;
  const kept = [...terms];
  let columns = used;
  /** @type {string[]} */
  const saturated = [];
  while (!full && n - columns < 1 && kept.length > 0) {
    const dropped = /** @type {string} */ (kept.pop());
    columns -= /** @type {number} */ (width.get(dropped));
    saturated.unshift(dropped);
  }
  const keepSet = new Set(kept);
  return {
    polyDegree: degree,
    excludedTerms: generated.map((/** @type {any} */ term) => term.id).filter((/** @type {string} */ id) => !keepSet.has(id)),
    notice: { aliased: aliased.map((/** @type {any} */ a) => ({ term: a.id, with: [...a.with] })), saturated },
    fullModel: full !== null,
  };
}

/**
 * The terms of a model that the data can estimate.
 * @typedef {object} Estimate
 * @property {1|2|3} degree
 * @property {any[]} generated  all terms of the degree
 * @property {string[]} terms  estimable, without the intercept
 * @property {Array<{ id: string, with: string[] }>} aliased
 * @property {Map<string, number>} width  columns per term
 * @property {number} used  columns of the model with the intercept
 */

/**
 * @param {string[]} wanted term ids in hierarchical order
 * @param {any[]} predictors @param {{ columns: Record<string, any[]>, y: number[] }} data
 * @returns {Estimate}
 */
function estimate(wanted, predictors, data) {
  // With several X the interactions stay in reach: a plan of main effects only
  // opens with them left out, so that one can be added by hand.
  const lowest = predictors.length > 1 ? 2 : 1;
  const degree = /** @type {1|2|3} */ (Math.min(3, Math.max(lowest, ...wanted.map(orderOf))));
  const generated = generatePolynomialTerms(predictors, degree);
  const byId = new Map(generated.map((/** @type {any} */ term) => [term.id, term]));
  const terms = wanted.filter((id) => byId.has(id)).map((id) => byId.get(id));
  const compiled = compileModelSpec({ predictors, terms }, data);
  const blocks = compiled.blockMap.map((/** @type {any} */ b) => ({
    id: b.id, columns: b.columnIndices.map((/** @type {number} */ ci) => compiled.X.map((/** @type {number[]} */ row) => row[ci])),
  }));
  const { kept, aliased } = estimableTerms(blocks, data.y.length);
  const width = new Map(compiled.blockMap.map((/** @type {any} */ b) => [b.id, b.columnIndices.length]));
  return {
    degree, generated, aliased, width,
    terms: kept.filter((/** @type {string} */ id) => id !== 'Intercept'),
    used: kept.reduce((/** @type {number} */ sum, /** @type {string} */ id) => sum + width.get(id), 0),
  };
}

/**
 * The full model of a design without error degrees of freedom, when Lenth's
 * method can judge it. Plans hold two-factor interactions at most; a single
 * degree of freedom left over is that of a three-factor interaction in an
 * unreplicated 2^3, which then completes the model. In a design split into blocks
 * that interaction stands for the blocks and stays out.
 * @param {Estimate} planned @param {string[]} wanted
 * @param {any[]} predictors @param {{ columns: Record<string, any[]>, y: number[] }} data
 * @param {Array<string|number|null>|null} wholePlots @param {Array<string|number|null>|null} blocks
 * @returns {Estimate|null} `null` when the planned model has to do
 */
function saturatedModel(planned, wanted, predictors, data, wholePlots, blocks) {
  const n = data.y.length;
  const judged = (/** @type {Estimate} */ e, used = n) => {
    const terms = e.generated.filter((/** @type {any} */ g) => e.terms.includes(g.id));
    return e.used === used && lenthApplies({ predictors, terms }, e.generated, data, wholePlots, blocks);
  };
  if (planned.used === n) return judged(planned) ? planned : null;
  // Nothing is left within the blocks: the free degrees of freedom are those of the differences between them.
  if (blocks && !wholePlots && judged(planned, planned.used)) return planned;
  if (planned.used !== n - 1) return null;
  for (const { id } of generatePolynomialTerms(predictors, 3)) {
    if (id.split('·').length !== 3 || wanted.includes(id)) continue;
    const more = estimate([...wanted, id], predictors, data);
    if (judged(more)) return more;
  }
  return null;
}

/**
 * Die Vorgabe aus den Spalten des Arbeitsblatts; `null`, wenn eine Spalte
 * nicht lesbar ist oder unter drei Zeilen gelten (dann rechnete die Altform
 * die Vorgabe nicht, sie blieb offen).
 * @param {string[]} designTerms
 * @param {import('../../../core/source-reader.js').Source} src
 * @param {{ colRefs: readonly any[], yRef: any, wholePlotRef?: any, blockRef?: any, includeTotals: boolean }} refs
 * @returns {Preset|null}
 */
export function presetFromColumns(designTerms, src, refs) {
  if (!Array.isArray(designTerms) || designTerms.length === 0 || refs.colRefs.length === 0 || !refs.yRef) return null;
  const cols = readInputs(refs, src);
  if (!cols) return null;
  const { predictors, data, rows } = polyData(cols.xs, cols.y);
  if (data.y.length < 3) return null;
  const reader = inputReader(refs, src);
  const wpCol = refs.wholePlotRef ? readCol(reader, refs.wholePlotRef) : null;
  if (refs.wholePlotRef && !wpCol) return null;
  const blockCol = refs.blockRef ? readCol(reader, refs.blockRef) : null;
  if (refs.blockRef && !blockCol) return null;
  return designPreset(designTerms, predictors, data, wpCol ? wholePlotsOf(wpCol, rows) : null, blockCol ? wholePlotsOf(blockCol, rows) : null);
}

/**
 * Die Angaben des Kommandos `importExperiment` zu einer Option.
 * @param {ImportOption} o
 * @returns {import('./model.js').ImportArgs}
 */
export function importArgsOf(o) {
  return {
    colRefs: o.factorRefs.map((r) => ({ ...r })),
    yRef: { ...o.yRef },
    ...(o.wholePlotRef ? { wholePlotRef: { ...o.wholePlotRef } } : {}),
    ...(o.blockRef ? { blockRef: { ...o.blockRef } } : {}),
    designTerms: [...o.designTerms],
    source: { experimentId: o.experimentId, sourceColumn: o.sourceColumn, transform: o.transform },
  };
}

/**
 * Die Felder, mit denen eine offene Vorgabe aufgeht: Grad, ausgeschlossene
 * Terme, Hinweis (mit `basis` zum neuen Grad) und die geleerte Vorgabe, dazu
 * `fullModel` (gesättigt, nach Lenth beurteilt);
 * `null`, solange keine offen ist, die Form kein Polynom ist oder die Daten
 * sie nicht tragen (Spalte fehlt, unter drei Zeilen) — dann bleibt sie offen.
 * @param {{ pendingDesignTerms: readonly string[], regType: string, colRefs: readonly any[], yRef: any, wholePlotRef?: any, blockRef?: any, includeTotals: boolean }} model
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {{ fullModel: boolean, fields: { polyDegree: 1|2|3, excludedTerms: string[], designNotice: { aliased: Array<{ term: string, with: string[] }>, saturated: string[], basis: string }, pendingDesignTerms: string[] } }|null}
 */
export function pendingPresetFields(model, src) {
  const terms = model.pendingDesignTerms;
  if (!terms || terms.length === 0 || model.regType !== 'polynomial') return null;
  const p = presetFromColumns([...terms], src, { colRefs: model.colRefs, yRef: model.yRef, wholePlotRef: model.wholePlotRef, blockRef: model.blockRef, includeTotals: model.includeTotals });
  if (!p) return null;
  return {
    fullModel: p.fullModel,
    fields: {
      polyDegree: p.polyDegree,
      excludedTerms: p.excludedTerms,
      designNotice: { ...p.notice, basis: noticeBasis(model.colRefs, model.yRef, p.polyDegree) },
      pendingDesignTerms: [],
    },
  };
}
