/**
 * D.Mike — FMEA: Model.
 *
 * Risiken mit Fehlerkette, Bewertung S/O/D (ganze Zahl 1–10 oder `null` für
 * unbewertet; bei FMEA-MSR S/F/M), besonderem Merkmal, Begründung und Maßnahmen; jede Maßnahme mit
 * Zieldatum, Status und den erwarteten Senkungen (0–9). Bewertet wird nach
 * Aufgabenpriorität (AIAG-VDA) oder Risikoprioritätszahl; die Art der FMEA wählt
 * die AP-Skalentexte. Eigene Skalentexte stehen unter den Schlüsseln aus
 * scales.js. Inhalt sind auch die Editor-Einstellungen des Burndowns. Ansicht:
 * die zugeklappten Risiken. Kennzahlen, Bewertung je Risiko und Burndown-Reihen
 * sind abgeleitet (rating.js). Ohne DOM, ohne i18n.
 *
 * Optional steps before the failure analysis: `elements` is the structure tree
 * (structure.js) with the functions of each element; a risk refers to one
 * function by `functionId`. The failure net links its effect to a function of
 * the element above (`effectFunctionId`) and its cause to one of an element
 * below (`causeFunctionId`). None of them influences a rating.
 *
 * Gespeichert: `{ _schema, method, fmeaType, risks, elements, scales, collapsed, burndownEdits }`.
 */
import {
  defineModel, command, list, object, map, text, number, boolean, oneOf, idOf, unchecked,
} from '../../../core/model.js';
import {
  requireEnum, requireBoolean, requireNumber, requireText, requireForm, requireKnownId,
} from '../../../core/validate.js';
import { isIsoDate } from '../../../core/local-date.js';
import { uid } from '../../../core/uid.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';
import { from0, from1_0 } from './migrations.js';
import { SCALE_KEYS } from './scales.js';
import { withSteps } from './process-steps.js';
import { functionList, functionIds, findFunction, neighbourFunctions, subtreeIds, reachesTop, withElementAt } from './structure.js';
import {
  rating, rpn, projRpn, apRating, msrRating, isMsr, SPECIAL_CHARS,
} from './rating.js';

/** Die Felder eines Risikos, die `setRiskValue` schreibt. */
export const RISK_FIELDS = Object.freeze(['step', 'failureMode', 'effect', 'cause', 'prevention',
  'control', 'monitoring', 'systemResponse', 'specialChar', 'justification', 'sev', 'occ', 'det', 'freq', 'mon', 'functionId',
  'effectFunctionId', 'causeFunctionId']);
/** Die Felder einer Maßnahme, die `setActionValue` schreibt. */
export const ACTION_FIELDS = Object.freeze(['text', 'resp', 'date', 'done', 'deltaS', 'deltaO', 'deltaD', 'deltaF', 'deltaM']);

/** Risk fields that hold a rating 1–10 or `null`. */
const RATING_FIELDS = ['sev', 'occ', 'det', 'freq', 'mon'];
/** Risk fields that name a function: the failure itself, its effect and its cause. */
const LINK_FIELDS = /** @type {const} */ (['functionId', 'effectFunctionId', 'causeFunctionId']);
/** Action fields that hold a reduction 0–9. */
const DELTA_FIELDS = ['deltaS', 'deltaO', 'deltaD', 'deltaF', 'deltaM'];

const SOD_RANGE = { min: 1, max: 10, integer: true };
const DELTA_RANGE = { min: 0, max: 9, integer: true };

/**
 * True, wenn jede id nicht leer ist und nur einmal vorkommt.
 * @param {ReadonlyArray<{ id: string }>} items @returns {boolean}
 */
function validIds(items) {
  const ids = items.map((x) => x.id);
  return ids.every((id) => id !== '') && new Set(ids).size === ids.length;
}

/**
 * Leere und doppelte ids bekommen eine neue; verworfen wird nichts.
 * @param {Array<{ id: string }>} items @param {string} prefix
 * @returns {void}
 */
function repairIds(items, prefix) {
  const taken = new Set(items.map((x) => x.id));
  const seen = new Set();
  for (const x of items) {
    if (x.id === '' || seen.has(x.id)) {
      let id = `${prefix}${uid()}`;
      while (taken.has(id)) id = `${prefix}${uid()}`;
      taken.add(id);
      x.id = id;
    }
    seen.add(x.id);
  }
}

/**
 * Das Risiko zu `riskId` (die id ist über `idOf` geprüft).
 * @param {any} m @param {string} riskId
 */
const riskOf = (m, riskId) => m.risks.find((/** @type {{ id: string }} */ r) => r.id === riskId);

/**
 * Die Maßnahme `actionId` eines Risikos; eine unbekannte id wirft.
 * @param {any} risk @param {string} actionId
 */
function actionOf(risk, actionId) {
  const ids = risk.actions.map((/** @type {{ id: string }} */ a) => a.id);
  requireKnownId('actionId', actionId, ids);
  return risk.actions.find((/** @type {{ id: string }} */ a) => a.id === actionId);
}

/**
 * The function with this id; an unknown id throws.
 * @param {any} m @param {string} functionId @param {string} [param] name of the parameter in the error
 */
function functionOf(m, functionId, param = 'functionId') {
  requireKnownId(param, functionId, functionIds(m.elements));
  return /** @type {NonNullable<ReturnType<typeof findFunction>>} */ (findFunction(m.elements, functionId));
}

/**
 * Rejects a link of the failure net to another level. The value a risk has
 * already is accepted: it may stem from before its element was moved.
 * @param {any} m @param {any} risk
 * @param {'effectFunctionId'|'causeFunctionId'} field @param {string} functionId
 * @returns {void}
 */
function requireLevel(m, risk, field, functionId) {
  const level = field === 'effectFunctionId' ? 'above' : 'below';
  const fits = neighbourFunctions(m.elements, risk.functionId)[level].some(({ fn }) => fn.id === functionId);
  requireForm('value', functionId, fits || risk[field] === functionId,
    `"" or the id of a function of an element directly ${level} the element of the risk's own function (functionId)`);
}

/** A free element id. @param {ReadonlyArray<any>} elements @returns {string} */
function newElementId(elements) {
  let id = `e${uid()}`;
  while (elements.some((e) => e.id === id)) id = `e${uid()}`;
  return id;
}

/**
 * Clears every link of a risk whose function no longer exists.
 * @param {ReadonlyArray<any>} risks @param {ReadonlyArray<any>} elements
 * @returns {void}
 */
function clearDeadLinks(risks, elements) {
  const known = new Set(functionIds(elements));
  for (const r of risks) for (const key of LINK_FIELDS) if (r[key] && !known.has(r[key])) r[key] = '';
}

/**
 * How many risks a function has.
 *
 * @typedef {object} FunctionCoverage
 * @property {string} functionId  id of the function
 * @property {string} elementId  id of its element
 * @property {number} risks  number of risks linked to the function
 */

/**
 * Whether the links of a risk's effect and cause fit the structure.
 *
 * @typedef {object} FailureLinks
 * @property {string} riskId  id of the risk
 * @property {boolean|null} effectFits  the function of the effect belongs to the element directly above; null without a link
 * @property {boolean|null} causeFits  the function of the cause belongs to an element directly below; null without a link
 */

/**
 * Die Kennzahlen der aktiven Bewertungsmethode, wie `read().stats` sie
 * liefert. Bei `rpn` fehlen `rated` und `unjustified`, bei `ap` fehlen
 * `critical`, `highSeverity`, `avg` und `max`.
 *
 * @typedef {object} FmeaStats
 * @property {'ap'|'rpn'} kind  aktive Bewertungsmethode
 * @property {number} total  Zahl der Risiken
 * @property {number} [rated]  bewertete Risiken (nur ap)
 * @property {number} [critical]  RPN über 200 (nur rpn)
 * @property {number} high  ap: Stufe H; rpn: RPN 125–200
 * @property {number} medium  ap: Stufe M; rpn: RPN 50–124
 * @property {number} low  ap: Stufe L; rpn: RPN unter 50
 * @property {number} [unjustified]  Stufe H ohne Maßnahme und ohne Begründung (nur ap)
 * @property {number} [highSeverity]  S 9 oder 10 (nur rpn)
 * @property {number|null} [avg]  gerundeter Mittelwert der RPN bewerteter Risiken, ohne solche leer (nur rpn)
 * @property {number} [max]  größte RPN, 0 ohne bewertetes Risiko (nur rpn)
 */

/**
 * Die Bewertung eines Risikos, wie Karte und Abzeichen sie zeigen.
 *
 * @typedef {object} RiskRating
 * @property {string} riskId  Kennung des Risikos
 * @property {number} rpn  S × O × D, 0 solange eine Stufe fehlt
 * @property {'H'|'M'|'L'|null} ap  Aufgabenpriorität, leer solange eine Stufe fehlt
 * @property {number} projRpn  RPN nach allen Senkungen der Maßnahmen, 0 ohne RPN
 * @property {'H'|'M'|'L'|null} projAp  Aufgabenpriorität nach allen Senkungen
 * @property {boolean} needsJustification  Stufe H ohne Maßnahme und ohne Begründung
 */

/**
 * Die Reihen des Burndowns der aktiven Methode. Zeitpunkte in Millisekunden
 * seit 1970; der erste liegt einen Tag vor der frühesten Maßnahme.
 *
 * @typedef {object} Burndown
 * @property {'ap'|'rpn'} kind  aktive Bewertungsmethode
 * @property {number[]} planX  Zeitpunkte des Plans (alle datierten Maßnahmen)
 * @property {number[]} actX  Zeitpunkte des Ist (nur erledigte Maßnahmen)
 * @property {number[]} [planY]  RPN-Summe im Plan (nur rpn)
 * @property {number[]} [actY]  RPN-Summe im Ist (nur rpn)
 * @property {number} [totalRPN]  RPN-Summe vor allen Maßnahmen (nur rpn)
 * @property {number[]} [planH]  Zahl der H-Risiken im Plan (nur ap)
 * @property {number[]} [planHM]  Zahl der H- und M-Risiken im Plan (nur ap)
 * @property {number[]} [actH]  Zahl der H-Risiken im Ist (nur ap)
 * @property {number[]} [actHM]  Zahl der H- und M-Risiken im Ist (nur ap)
 */

export const State = defineModel({
  version: '1.1',
  migrations: { '0→1.0': from0, '1.0→1.1': from1_0 },
  fields: {
    /** die Bewertungsmethode: `ap` nach Aufgabenpriorität (AIAG-VDA), `rpn` nach Risikoprioritätszahl */
    method: oneOf(['ap', 'rpn'], { default: 'ap' }),
    /** die Art der FMEA; sie wählt die Skalentexte der Aufgabenpriorität */
    fmeaType: oneOf(['process', 'design', 'msr'], { default: 'process' }),
    /** die Risiken in Bearbeitungsreihenfolge */
    risks: list(object({
      id: text(),
      step: text(),
      failureMode: text(),
      effect: text(),
      cause: text(),
      prevention: text(),
      control: text(),
      // Optional, like all fields of FMEA-MSR (1.1): an agent may still set
      // `risks` in the form of 1.0. The commands and the migration write them.
      monitoring: text({ optional: true }),
      systemResponse: text({ optional: true }),
      specialChar: oneOf(['', 'CC', 'SC'], { default: '' }),
      justification: text(),
      sev: number({ integer: true, min: 1, max: 10, nullable: true }),
      occ: number({ integer: true, min: 1, max: 10, nullable: true }),
      det: number({ integer: true, min: 1, max: 10, nullable: true }),
      freq: number({ integer: true, min: 1, max: 10, nullable: true, optional: true }),
      mon: number({ integer: true, min: 1, max: 10, nullable: true, optional: true }),
      // Text instead of `idOf`: loading drops a list entry with an invalid
      // `idOf`, and a lost link must not cost a risk (invariant riskFunctions).
      functionId: text({ optional: true }),
      effectFunctionId: text({ optional: true }),
      causeFunctionId: text({ optional: true }),
      actions: list(object({
        id: text(),
        text: text(),
        resp: text(),
        date: text(),
        done: boolean(),
        deltaS: number({ integer: true, min: 0, max: 9, default: 0 }),
        deltaO: number({ integer: true, min: 0, max: 9, default: 0 }),
        deltaD: number({ integer: true, min: 0, max: 9, default: 0 }),
        deltaF: number({ integer: true, min: 0, max: 9, default: 0, optional: true }),
        deltaM: number({ integer: true, min: 0, max: 9, default: 0, optional: true }),
      })),
    }), { bulk: true }),
    /** the elements of the examined system or process, each with its functions; `parentId` is the element above, empty at the top level */
    elements: list(object({
      id: text(),
      name: text(),
      parentId: text(),
      functions: list(object({
        id: text(),
        text: text(),
        requirement: text(),
      })),
    })),
    /** die eigenen Skalentexte, je Schlüssel einer Skalenzelle ein Text */
    scales: map(text(), text()),
    /** Editor-Einstellungen des Burndown-Diagramms */
    burndownEdits: scatterChart.edits(),
  },
  view: {
    /** die ids der zugeklappten Risikokarten */
    collapsed: list(text()),
  },
  invariants: {
    riskIds: {
      fields: ['risks'],
      test(m) { return validIds(m.risks); },
      repair(m) { repairIds(m._v.risks, 'f'); },
    },
    actionIds: {
      fields: ['risks'],
      test(m) { return m.risks.every((/** @type {any} */ r) => validIds(r.actions)); },
      repair(m) { for (const r of m._v.risks) repairIds(r.actions, ''); },
    },
    structureIds: {
      fields: ['elements'],
      test(m) {
        return validIds(m.elements) && validIds(m.elements.flatMap((/** @type {any} */ e) => e.functions));
      },
      repair(m) {
        repairIds(m._v.elements, 'e');
        repairIds(m._v.elements.flatMap((/** @type {any} */ e) => e.functions), 'n');
      },
    },
    elementTree: {
      fields: ['elements'],
      test(m) { return m.elements.every((/** @type {any} */ e) => reachesTop(m.elements, e)); },
      repair(m) {
        for (const e of m._v.elements) if (!reachesTop(m._v.elements, e)) e.parentId = '';
      },
    },
    riskFunctions: {
      fields: ['risks', 'elements'],
      test(m) {
        const known = new Set(functionIds(m.elements));
        return m.risks.every((/** @type {any} */ r) => LINK_FIELDS.every((key) => !r[key] || known.has(r[key])));
      },
      repair(m) { clearDeadLinks(m._v.risks, m._v.elements); },
    },
    knownCollapsed: {
      fields: ['collapsed'],
      test(m) {
        const ids = new Set(m.risks.map((/** @type {{ id: string }} */ r) => r.id));
        return m.collapsed.every((/** @type {string} */ id) => ids.has(id));
      },
      repair(m) {
        const ids = new Set(m._v.risks.map((/** @type {{ id: string }} */ r) => r.id));
        m._v.collapsed = m._v.collapsed.filter((/** @type {string} */ id) => ids.has(id));
      },
    },
    knownScaleKeys: {
      fields: ['scales'],
      test(m) { return Object.keys(m.scales).every((k) => SCALE_KEYS.includes(k)); },
      repair(m) {
        m._v.scales = Object.fromEntries(Object.entries(m._v.scales).filter(([k]) => SCALE_KEYS.includes(k)));
      },
    },
  },
  commands: {
    addRisk: command({
      params: { functionId: text({ optional: true }) },
      returns: text(),
      run({ functionId }) {
        const source = functionId ? functionOf(this, functionId) : null;
        let id = `f${uid()}`;
        while (riskOf(this, id)) id = `f${uid()}`;
        this.risks.push({
          id, step: source ? source.element.name : '', failureMode: '', effect: '', cause: '', prevention: '', control: '',
          monitoring: '', systemResponse: '', specialChar: '', justification: '',
          sev: null, occ: null, det: null, freq: null, mon: null, actions: [],
          ...(source ? { functionId: source.fn.id } : {}),
        });
        return id;
      },
    }),
    removeRisk: command({
      params: { id: idOf('risks') },
      run({ id }) {
        this.risks = this.risks.filter((/** @type {{ id: string }} */ r) => r.id !== id);
        if (this.collapsed.includes(id)) this.collapsed = this.collapsed.filter((/** @type {string} */ c) => c !== id);
      },
    }),
    setRiskValue: command({
      params: {
        riskId: idOf('risks'),
        field: oneOf(['step', 'failureMode', 'effect', 'cause', 'prevention', 'control', 'monitoring', 'systemResponse', 'specialChar', 'justification', 'sev', 'occ', 'det', 'freq', 'mon', 'functionId', 'effectFunctionId', 'causeFunctionId']),
        value: unchecked({ type: 'string|number|null' }),
      },
      run({ riskId, field, value }) {
        let clean = value;
        if (field === 'specialChar') requireEnum('value', value, SPECIAL_CHARS);
        else if (RATING_FIELDS.includes(field)) {
          clean = value === '' || value === null ? null : requireNumber('value', value, SOD_RANGE);
        } else {
          requireText('value', value);
          if (/** @type {readonly string[]} */ (LINK_FIELDS).includes(field) && value !== '') {
            functionOf(this, value, 'value');
            if (field !== 'functionId') requireLevel(this, riskOf(this, riskId), field, value);
          }
        }
        riskOf(this, riskId)[field] = clean;
      },
    }),
    addElement: command({
      params: { parentId: text({ optional: true }) },
      returns: text(),
      run({ parentId = '' }) {
        if (parentId !== '') requireKnownId('parentId', parentId, this.elements.map((/** @type {{ id: string }} */ e) => e.id));
        const id = newElementId(this.elements);
        this.elements.push({ id, name: '', parentId, functions: [] });
        return id;
      },
    }),
    addProcessSteps: command({
      params: {
        steps: list(object({
          name: text({ trim: true, nonEmpty: true }),
          substeps: list(text({ trim: true, nonEmpty: true }), { optional: true }),
        })),
      },
      returns: list(text()),
      run({ steps }) {
        const { elements, added } = withSteps(this.elements, steps, newElementId);
        if (added.length > 0) this.elements = elements;
        return added;
      },
    }),
    setElementName: command({
      params: { elementId: idOf('elements'), name: text() },
      run({ elementId, name }) {
        this.elements.find((/** @type {{ id: string }} */ e) => e.id === elementId).name = name;
      },
    }),
    moveElement: command({
      params: { elementId: idOf('elements'), direction: oneOf(['up', 'down']) },
      run({ elementId, direction }) {
        const from = this.elements.findIndex((/** @type {{ id: string }} */ e) => e.id === elementId);
        const { parentId } = this.elements[from];
        const step = direction === 'up' ? -1 : 1;
        let to = from + step;
        while (this.elements[to] && this.elements[to].parentId !== parentId) to += step;
        if (!this.elements[to]) return;
        const next = [...this.elements];
        [next[from], next[to]] = [next[to], next[from]];
        this.elements = next;
      },
    }),
    placeElement: command({
      params: { elementId: idOf('elements'), parentId: text(), beforeId: text({ optional: true }) },
      run({ elementId, parentId, beforeId = '' }) {
        const inside = subtreeIds(this.elements, elementId);
        const parents = this.elements.map((/** @type {{ id: string }} */ e) => e.id).filter((/** @type {string} */ id) => !inside.has(id));
        if (parentId !== '') requireKnownId('parentId', parentId, parents);
        if (beforeId !== '') {
          requireKnownId('beforeId', beforeId, this.elements
            .filter((/** @type {any} */ e) => e.parentId === parentId && e.id !== elementId).map((/** @type {{ id: string }} */ e) => e.id));
        }
        const next = withElementAt(this.elements, elementId, parentId, beforeId);
        if (next !== this.elements) this.elements = next;
      },
    }),
    removeElement: command({
      params: { elementId: idOf('elements') },
      confirm({ elementId }) {
        const element = this.elements.find((/** @type {{ id: string }} */ e) => e.id === elementId);
        if (!element) return null;
        return element.functions.length > 0 || subtreeIds(this.elements, elementId).size > 1
          ? { key: 'confirm.removeElement' } : null;
      },
      run({ elementId }) {
        const gone = subtreeIds(this.elements, elementId);
        this.elements = this.elements.filter((/** @type {{ id: string }} */ e) => !gone.has(e.id));
        clearDeadLinks(this.risks, this.elements);
      },
    }),
    addFunction: command({
      params: { elementId: idOf('elements') },
      returns: text(),
      run({ elementId }) {
        const taken = functionIds(this.elements);
        let id = `n${uid()}`;
        while (taken.includes(id)) id = `n${uid()}`;
        this.elements.find((/** @type {{ id: string }} */ e) => e.id === elementId).functions.push({ id, text: '', requirement: '' });
        return id;
      },
    }),
    setFunctionValue: command({
      params: { functionId: text(), field: oneOf(['text', 'requirement']), value: text() },
      run({ functionId, field, value }) { functionOf(this, functionId).fn[/** @type {'text'|'requirement'} */ (field)] = value; },
    }),
    removeFunction: command({
      params: { functionId: text() },
      run({ functionId }) {
        const { element } = functionOf(this, functionId);
        element.functions = element.functions.filter((f) => f.id !== functionId);
        clearDeadLinks(this.risks, this.elements);
      },
    }),
    addRiskAction: command({
      params: { riskId: idOf('risks') },
      returns: text(),
      run({ riskId }) {
        const risk = riskOf(this, riskId);
        let id = uid();
        while (risk.actions.some((/** @type {{ id: string }} */ a) => a.id === id)) id = uid();
        risk.actions.push({ id, text: '', resp: '', date: '', done: false, deltaS: 0, deltaO: 0, deltaD: 0, deltaF: 0, deltaM: 0 });
        return id;
      },
    }),
    removeRiskAction: command({
      params: { riskId: idOf('risks'), actionId: text() },
      run({ riskId, actionId }) {
        const risk = riskOf(this, riskId);
        actionOf(risk, actionId);
        risk.actions = risk.actions.filter((/** @type {{ id: string }} */ a) => a.id !== actionId);
      },
    }),
    setActionValue: command({
      params: {
        riskId: idOf('risks'),
        actionId: text(),
        field: oneOf(['text', 'resp', 'date', 'done', 'deltaS', 'deltaO', 'deltaD', 'deltaF', 'deltaM']),
        value: unchecked({ type: 'string|number|boolean' }),
      },
      run({ riskId, actionId, field, value }) {
        const act = actionOf(riskOf(this, riskId), actionId);
        let clean = value;
        if (field === 'done') requireBoolean('value', value);
        else if (field === 'date') {
          requireText('value', value);
          requireForm('value', value, value === '' || isIsoDate(value), 'YYYY-MM-DD or ""');
        } else if (DELTA_FIELDS.includes(field)) {
          clean = requireNumber('value', value, DELTA_RANGE);
        } else requireText('value', value);
        act[field] = clean;
      },
    }),
    setScaleValue: command({
      params: { key: text(), text: text() },
      run({ key, text: value }) {
        requireForm('key', key, SCALE_KEYS.includes(key),
          'a scale cell key — sevNone, sevNoneDesc, sevLow … detVLowDesc, occUnlikelyRate … occVHighRate, '
          + 'ap.<process|design>.<sev|occ|det>.<1..10>.<meaning|criterion> '
          + 'or ap.msr.<sev|freq|mon>.<1..10>.<meaning|criterion>');
        this.scales = { ...this.scales, [key]: value };
      },
    }),
    resetScales: command({
      run() { this.scales = {}; },
    }),
    sortByPriority: command({
      run() {
        this.risks = [...this.risks].sort(rating(this.method, this.fmeaType).compare);
      },
    }),
    toggleRiskCollapsed: command({
      api: false,
      params: { riskId: idOf('risks') },
      run({ riskId }) {
        this.collapsed = this.collapsed.includes(riskId)
          ? this.collapsed.filter((/** @type {string} */ c) => c !== riskId)
          : [...this.collapsed, riskId];
      },
    }),
  },
  derived: {
    /**
     * Die Kennzahlen der aktiven Bewertungsmethode.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {FmeaStats}
     */
    stats() {
      return rating(this.method, this.fmeaType).stats(this.risks);
    },
    /**
     * Je Risiko in Listenreihenfolge RPN, Aufgabenpriorität, deren Zielwerte
     * nach allen Maßnahmen und ob eine Begründung fehlt.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {RiskRating[]}
     */
    riskRatings() {
      const table = isMsr(this) ? msrRating : apRating;
      return this.risks.map((r) => ({
        riskId: r.id,
        rpn: rpn(r),
        ap: table.ap(r),
        projRpn: projRpn(r),
        projAp: table.projAp(r),
        needsJustification: table.needsJustification(r),
      }));
    },
    /**
     * Per function, in the order of the structure table, the number of risks
     * linked to it; 0 means the function has not been examined yet.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {FunctionCoverage[]}
     */
    functionCoverage() {
      /** @type {Map<string, number>} */
      const counts = new Map();
      for (const r of this.risks) if (r.functionId) counts.set(r.functionId, (counts.get(r.functionId) ?? 0) + 1);
      return functionList(this.elements).map(({ element, fn }) => ({ functionId: fn.id, elementId: element.id, risks: counts.get(fn.id) ?? 0 }));
    },
    /**
     * Per risk whose effect or cause is linked to a function, whether the link
     * still fits the structure; moving an element can break it.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {FailureLinks[]}
     */
    failureNet() {
      return this.risks.filter((r) => r.effectFunctionId || r.causeFunctionId).map((r) => {
        const { above, below } = neighbourFunctions(this.elements, r.functionId);
        return {
          riskId: r.id,
          effectFits: r.effectFunctionId ? above.some(({ fn }) => fn.id === r.effectFunctionId) : null,
          causeFits: r.causeFunctionId ? below.some(({ fn }) => fn.id === r.causeFunctionId) : null,
        };
      });
    },
    /**
     * Die Burndown-Reihen der aktiven Methode; `null`, solange kein
     * bewertetes Risiko eine datierte Maßnahme mit Wirkung hat.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {Burndown|null}
     */
    burndown() {
      return rating(this.method, this.fmeaType).burndownSeries(this.risks);
    },
  },
});
