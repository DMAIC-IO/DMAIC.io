/**
 * D.Mike — FMEA: Viewmodel.
 *
 * Inhalt, Kommandos, Invarianten und die Bewertung liegen im Model
 * (domain/model.js); die API entsteht aus dessen Schema. Felder
 * binden `x-model`/`x-field`, Methode und Art `x-set`, Anlegen, Löschen und
 * Zuklappen `x-command`. Hier bleiben die Anzeige (Abzeichen, Kartenklassen,
 * Skalentexte, Titel der Stufen), die Skalenzellen (schreiben nur bei
 * Änderung), der Hinweis nach dem Sortieren und das Burndown-Fenster
 * (Widget im geliehenen Knoten). Export: die Risikotabelle (CSV, XLSX).
 */
import { createModule } from '../../../core/template-module.js';
import { resolveDateOffset } from '../../../core/date-offset.js';
import { asyncTask } from '../../../core/async-task.js';
import { setFields, text } from '../../../core/model.js';
import { requireKnownId } from '../../../core/validate.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import {
  METHODS, FMEA_TYPES, rating, apRating, msrRating, isMsr, rpn, projRpn, projS, projO, projD, projF, projM,
  isHighSeverity, suggestsSpecialChar,
} from '../domain/rating.js';
import { S_BANDS, O_BANDS, D_BANDS, AP_TABLE, AP_CATEGORY, bandLabel } from '../domain/ap.js';
import { MSR_ROWS } from '../domain/ap-msr.js';
import { RPN_ROWS, RPN_SECOND, scaleRow, isDefaultScaleText } from '../domain/scales.js';
import { structureRows, functionList, findFunction, neighbourFunctions, subtreeIds } from '../domain/structure.js';
import { riskTable, riskNumber } from '../domain/tables.js';
import { linkable } from '../../../core/table-link/linkable.js';
import { toRows, functionLabel } from '../io/table.js';
import { STEP_SOURCES, stepsFrom } from '../domain/process-steps.js';
import { processStepsView } from './process-steps.js';
import { moveElementGesture, rowsWithout } from '../interaction/move-element.js';
import { UiState } from './state.js';

/** @typedef {import('../domain/model.types.js').StateFields['risks'][number]} Risk */
/** @typedef {'sev'|'occ'|'det'|'freq'|'mon'} Dim */

/** Languages whose default scale texts old cells may still carry. */
const SCALE_LANGS = ['de', 'en'];
/** Dimensionen der Skalen in Anzeigereihenfolge. */
const DIMS = /** @type {const} */ (['sev', 'occ', 'det']);
/** Dimensions of the FMEA-MSR scales in display order. */
const MSR_DIMS = /** @type {const} */ (['sev', 'freq', 'mon']);
/** Überschrift je Dimension. */
const DIM_TITLE = { sev: 'scaleSeverity', occ: 'scaleOccurrence', det: 'scaleDetection', freq: 'scaleFrequency', mon: 'scaleMonitoring' };
/** Reductions of an action and their column heads, S/O/D and FMEA-MSR. */
const SOD_DELTAS = /** @type {const} */ ([{ field: 'deltaS', label: 'abbrDeltaS' }, { field: 'deltaO', label: 'abbrDeltaO' }, { field: 'deltaD', label: 'abbrDeltaD' }]);
const MSR_DELTAS = /** @type {const} */ ([{ field: 'deltaF', label: 'abbrDeltaF' }, { field: 'deltaM', label: 'abbrDeltaM' }]);
/** Priorities in the column order of the MSR matrix. */
const MSR_LEVELS = /** @type {const} */ (['H', 'M', 'L']);
/** Spaltenköpfe der RPN-Skalen je Dimension (Stufe, Bedeutung, zweite Spalte). */
const RPN_HEADS = {
  sev: ['scaleValue', 'scaleMeaning', 'scaleDescription'],
  occ: ['scaleValue', 'scaleProbability', 'scaleRate'],
  det: ['scaleValue', 'scaleDetect', 'scaleDescription'],
};

/** Eine Linie des Burndowns: Punkte mit Verbindung, Plan gestrichelt; `key` is its role key. */
const LINE = (/** @type {string} */ key, /** @type {string} */ name, /** @type {number[]} */ x, /** @type {number[]} */ y, /** @type {string} */ color, /** @type {'dash'|'solid'} */ dash) => ({
  key, name, x, y, color, symbol: 'circle',
  connectLine: { show: true, dash, width: dash === 'solid' ? 2.5 : 2, color },
});

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  gestures: [moveElementGesture],
  config: {
    actions: [
      { icon: 'action.glossary', title: 'scales', onClick: (/** @type {any} */ d) => d.toggleScale(),
        dynamicText: (/** @type {any} */ d, /** @type {(k: string) => string} */ tf) => tf(d?.state?.scaleVisible ? 'scalesHide' : 'scalesShow') },
      { icon: 'action.branch', title: 'structure', onClick: (/** @type {any} */ d) => d.toggleStructure(),
        dynamicText: (/** @type {any} */ d, /** @type {(k: string) => string} */ tf) => tf(d?.state?.structureVisible ? 'structureHide' : 'structureShow') },
      { icon: 'module.worksheet', title: 'riskTable', onClick: (/** @type {any} */ d) => d.toggleRiskTable(),
        dynamicText: (/** @type {any} */ d, /** @type {(k: string) => string} */ tf) => tf(d?.state?.riskTableVisible ? 'riskTableHide' : 'riskTableShow') },
      { icon: 'chart.run-chart', title: 'burndown', onClick: (/** @type {any} */ d) => d.showBurndown() },
      { icon: 'nav.expand-down', title: 'sortByPriority', command: 'sortByPriority' },
      { icon: 'action.add', title: 'addRisk', variant: 'primary', command: 'addRisk' },
    ],
  },
  /** @type {import('./state.types.js').FmeaExports} */
  exports: {
    fileName: 'fmea',
    table() { return toRows(this.model, this.t); },
  },
  /**
   * Eine neue FMEA beginnt mit Methode und Art aus den Einstellungen der App
   * (unbekannte Werte: Vorgabe des Models).
   * @param {{ stateManager: { get: (key: string) => any } }} ctx
   */
  createDefault(ctx) {
    const m = new State();
    const s = ctx.stateManager.get('settings.fmea');
    /** @type {Record<string, string>} */
    const values = {};
    if (s && typeof s === 'object') {
      if (METHODS.includes(s.defaultMethod)) values.method = s.defaultMethod;
      if (FMEA_TYPES.includes(s.defaultType)) values.fmeaType = s.defaultType;
    }
    setFields(m, values);
    return m;
  },
  /**
   * Relative Zieldaten des Beispiels (`+30d`) werden zum Datum ab heute.
   * @param {any} data @returns {any}
   */
  beforeLoadExample(data) {
    const result = JSON.parse(JSON.stringify(data));
    if (Array.isArray(result.risks)) {
      result.risks.forEach((/** @type {any} */ r) => {
        if (Array.isArray(r.actions)) {
          r.actions.forEach((/** @type {any} */ a) => { a.date = resolveDateOffset(a.date); });
        }
      });
    }
    return result;
  },
  asyncTasks: {
    importProcessSteps: asyncTask({
      params: { instanceId: text({ nonEmpty: true }) },
      /**
       * Takes the process steps of a SIPOC or a process map over as elements,
       * once and all or nothing: what the structure has already stays as it is.
       * @param {{ instanceId: string }} args
       * @returns {Promise<number>} the number of elements added
       */
      async run({ instanceId }, { signal }) {
        const { model } = this;
        const { instances } = this._ui.services;
        const sources = instances.list({ modules: [...STEP_SOURCES] });
        requireKnownId('instanceId', instanceId, sources.map((/** @type {{ instanceId: string }} */ s) => s.instanceId));
        const { moduleId } = sources.find((/** @type {{ instanceId: string }} */ s) => s.instanceId === instanceId);
        const read = await instances.read(instanceId, { fields: [moduleId === 'sipoc' ? 'columns' : 'steps'] });
        signal.throwIfAborted();
        const added = model.addProcessSteps({ steps: stepsFrom(moduleId, read) });
        this.notifySteps(added.length);
        return added.length;
      },
    }),
  },
  view: [processStepsView, /** @type {import('./state.types.js').FmeaViewFn} */ ((ctx) => {
    /** @type {((e: any) => void)|null} */
    let onCommand = null;
    /** @type {{ close: () => void }|null} */
    let dialog = null;
    return {
      /** @returns {boolean} Bewertung nach Aufgabenpriorität */
      get isAp() { return this.model.method === 'ap'; },
      /** @returns {boolean} FMEA-MSR: S/F/M instead of S/O/D */
      get isMsr() { return isMsr(this.model); },
      /** The action priority table of the type; it also applies to the data attributes in RPN mode. */
      get apTable() { return this.isMsr ? msrRating : apRating; },
      /** The rating of the active method and type. */
      get activeRating() { return rating(this.model.method, this.model.fmeaType); },
      /** @returns {boolean} the RPN below the AP badge; FMEA-MSR has none */
      get showSecondaryRpn() { return this.isAp && !this.isMsr; },
      /** @returns {string} four columns in FMEA-MSR (monitoring and system response) */
      get controlsGridClass() { return this.isMsr ? 'field-grid--4' : ''; },
      /** Schlüssel der Burndown-Einstellungen in der Altform. */
      get legacyEditKey() { return 'scatter'; },

      // ─── Methode und Art ─────────────────────────────────
      /** @param {string} m @returns {string} */
      methodClass(m) { return this.model.method === m ? 'btn--active' : ''; },
      /** @param {string} type @returns {string} */
      typeClass(type) { return this.model.fmeaType === type ? 'btn--active' : ''; },

      // ─── Risikokarte ─────────────────────────────────────
      /** @param {number} i @returns {string} „R-001“ */
      riskNum(i) { return riskNumber(i); },
      /** @param {Risk} risk @returns {boolean} */
      isCollapsed(risk) { return this.model.collapsed.includes(risk.id); },
      /** @param {Risk} risk @returns {string} */
      collapseIcon(risk) { return this.isCollapsed(risk) ? 'nav.expand-right' : 'nav.expand-down'; },
      /** DOM-id je Instanz. @param {string} name @returns {string} */
      fieldId(name) { return `fmea-${name}-${ctx.instanceId}`; },
      /** id eines Risikofelds je Instanz. @param {Risk} risk @param {string} name @returns {string} */
      riskFieldId(risk, name) { return this.fieldId(`${name}-${risk.id}`); },
      /** id der Stufenauswahl je Instanz. @param {Risk} risk @param {Dim} dim @returns {string} */
      sodId(risk, dim) { return this.riskFieldId(risk, dim); },
      /** @param {Risk} risk @returns {'true'|'false'} für aria-expanded des Zuklappers */
      expandedAttr(risk) { return this.isCollapsed(risk) ? 'false' : 'true'; },
      /** @param {Risk} risk @returns {number} */
      rpnOf(risk) { return rpn(risk); },
      /** @param {Risk} risk @returns {string} */
      apOf(risk) { return this.apTable.ap(risk) ?? ''; },
      /** @param {Risk} risk @returns {number} */
      projRpnOf(risk) { return projRpn(risk); },
      /** @param {number} v @returns {string} „RPN 504“, ohne Wert „RPN —“ */
      rpnText(v) { return v ? `RPN ${v}` : 'RPN —'; },
      /** @param {Risk} risk @returns {string} */
      riskRpnText(risk) { return this.rpnText(rpn(risk)); },
      /** @param {Risk} risk @returns {string} Farbstufe des Abzeichens */
      badgeClass(risk) { return `fmea__rpn-badge--${this.activeRating.category(risk)}`; },
      /** @param {Risk} risk @returns {string} Farbstufe des Zielabzeichens */
      projBadgeClass(risk) { return `fmea__rpn-badge--${this.activeRating.projCategory(risk)}`; },
      /** @param {Risk} risk @returns {string} „AP H“ bzw. „RPN 504“ */
      badgeText(risk) { return this.isAp ? `AP ${this.apTable.ap(risk) || '—'}` : this.rpnText(rpn(risk)); },
      /** @param {Risk} risk @returns {string} „Ziel AP M“ bzw. „Ziel 120“ */
      projBadgeText(risk) {
        if (this.isAp) return `${this.t('target')} AP ${this.apTable.projAp(risk) || '—'}`;
        const v = projRpn(risk);
        return `${this.t('target')} ${v || '—'}`;
      },
      /** @param {Risk} risk @returns {string} „AP M“ bzw. „RPN 120“ */
      projValueText(risk) { return this.isAp ? `AP ${this.apTable.projAp(risk) || '—'}` : this.rpnText(projRpn(risk)); },
      /** @param {Risk} risk @returns {string} Leuchtstufe, zugeklappt, S ≥ 9 */
      cardClass(risk) {
        const cat = this.activeRating.category(risk);
        return [
          cat === 'none' ? '' : `fmea__risk-card--${cat}`,
          this.isCollapsed(risk) ? 'fmea__risk-card--collapsed' : '',
          this.showSevere(risk) ? 'fmea__risk-card--severe' : '',
        ].filter(Boolean).join(' ');
      },
      /** @param {Risk} risk @returns {boolean} AP H ohne Maßnahme und Begründung */
      showUnjustified(risk) { return this.isAp && this.apTable.needsJustification(risk); },
      /** @param {Risk} risk @returns {boolean} Pflicht bei AP H, sonst sichtbar, sobald gefüllt */
      showJustification(risk) { return this.showUnjustified(risk) || risk.justification.trim() !== ''; },
      /** @param {Risk} risk @returns {string} */
      justificationClass(risk) { return this.showUnjustified(risk) ? 'fmea__justification-input--required' : ''; },
      /** @param {Risk} risk @returns {string} */
      justificationRequired(risk) { return this.showUnjustified(risk) ? 'true' : 'false'; },
      /** @param {Risk} risk @returns {boolean} RPN und S ≥ 9 */
      showSevere(risk) { return !this.isAp && isHighSeverity(risk); },
      /** @param {Risk} risk @returns {boolean} S ≥ 9 ohne besonderes Merkmal */
      showSpecialHint(risk) { return suggestsSpecialChar(risk); },
      /** @param {Risk} risk @returns {string} Abzeichen CC/SC */
      specialCharClass(risk) { return risk.specialChar ? `fmea__badge--${risk.specialChar.toLowerCase()}` : ''; },
      /** Target S; FMEA-MSR has no reduction of S. @param {Risk} risk @returns {string} */
      projSDisp(risk) { return risk.sev ? String(this.isMsr ? risk.sev : projS(risk)) : '—'; },
      /** @param {Risk} risk @returns {string} */
      projODisp(risk) { return risk.occ ? String(projO(risk)) : '—'; },
      /** @param {Risk} risk @returns {string} */
      projDDisp(risk) { return risk.det ? String(projD(risk)) : '—'; },

      /** @param {Risk} risk @returns {string} */
      projFDisp(risk) { return risk.freq ? String(projF(risk)) : '—'; },
      /** @param {Risk} risk @returns {string} */
      projMDisp(risk) { return risk.mon ? String(projM(risk)) : '—'; },

      // ─── Structure and functions ─────────────────────────
      /** Show or hide the structure table. */
      toggleStructure() { this.state.structureVisible = !this.state.structureVisible; },
      /** The elements in display order. */
      get structure() { return structureRows(this.model.elements); },
      /** @returns {boolean} */
      get hasElements() { return this.model.elements.length > 0; },
      /** Indentation by level. @param {{ level: number }} row @returns {string} */
      levelStyle(row) { return `--fmea-level: ${row.level}`; },
      /**
       * While an element is moved: the moved rows, and the line at the target,
       * above the row behind it or below the last one. None at the old place.
       * @param {{ element: { id: string } }} row @returns {string}
       */
      dragClass(row) {
        const drag = this.state.elementDrag;
        if (!drag) return '';
        if (subtreeIds(this.model.elements, drag.id).has(row.element.id)) return 'dmike-table__row--dragging';
        const home = this.structure.findIndex((r) => r.element.id === drag.id);
        if (home === drag.index && this.structure[home].level === drag.level) return '';
        const rest = rowsWithout(this.model.elements, drag.id);
        if (rest[drag.index]?.element.id === row.element.id) return 'fmea__drop-before';
        return drag.index === rest.length && rest.at(-1)?.element.id === row.element.id ? 'fmea__drop-after' : '';
      },
      /** Indentation of the line at the target. @returns {string} */
      get dropStyle() { return `--fmea-drop-level: ${this.state.elementDrag?.level ?? 0}`; },
      /** @param {string} functionId @returns {number} risks linked to the function */
      riskCount(functionId) { return this.functionCoverage.find((c) => c.functionId === functionId)?.risks ?? 0; },
      /** @param {string} functionId @returns {string} a function without a risk stands out */
      riskCountClass(functionId) { return this.riskCount(functionId) === 0 ? 'fmea__risk-count--none' : ''; },
      /** @param {string} functionId @returns {string} */
      riskCountTitle(functionId) { return this.riskCount(functionId) === 0 ? this.t('noRiskYet') : ''; },
      /** Add a risk for a function and put the cursor into its failure mode. @param {string} functionId */
      addRiskFor(functionId) {
        const id = this.model.addRisk({ functionId });
        this.$nextTick(() => {
          /** @type {HTMLElement|null} */ (this.$root.querySelector(`.fmea__risk-card[data-risk-id="${id}"] [name="failureMode"]`))?.focus();
        });
      },
      /** The choices of the card: every function as "element: function". */
      get functionOptions() {
        return functionList(this.model.elements).map((x) => ({ id: x.fn.id, label: functionLabel(x, this.t) }));
      },
      /** @returns {boolean} the card offers a function only once there is one */
      get hasFunctions() { return this.functionOptions.length > 0; },
      /** @param {Risk} risk @param {string} functionId '' for none @returns {boolean} */
      isFunctionOf(risk, functionId) { return (risk.functionId ?? '') === functionId; },
      /** @param {Risk} risk @param {Event} event */
      functionChosen(risk, event) {
        this.model.setRiskValue({ riskId: risk.id, field: 'functionId', value: /** @type {HTMLSelectElement} */ (event.target).value });
      },
      /**
       * The choices for the effect (functions above) or the cause (below). A
       * link that no longer fits stays a choice, so that the card shows it.
       * @param {Risk} risk @param {'effectFunctionId'|'causeFunctionId'} field
       * @returns {Array<{ id: string, label: string }>}
       */
      netOptions(risk, field) {
        const near = neighbourFunctions(this.model.elements, risk.functionId);
        const hits = field === 'effectFunctionId' ? near.above : near.below;
        const linked = findFunction(this.model.elements, risk[field]);
        const all = linked && !hits.some(({ fn }) => fn.id === linked.fn.id) ? [...hits, linked] : hits;
        return all.map((x) => ({ id: x.fn.id, label: functionLabel(x, this.t) }));
      },
      /** @param {Risk} risk @param {'effectFunctionId'|'causeFunctionId'} field @returns {boolean} there is something to choose or a link */
      hasNetOptions(risk, field) { return this.netOptions(risk, field).length > 0; },
      /** @param {Risk} risk @param {'effectFunctionId'|'causeFunctionId'} field @param {string} functionId '' for none @returns {boolean} */
      isNetLink(risk, field, functionId) { return (risk[field] ?? '') === functionId; },
      /** @param {Risk} risk @param {'effectFunctionId'|'causeFunctionId'} field @param {Event} event */
      netLinkChosen(risk, field, event) {
        this.model.setRiskValue({ riskId: risk.id, field, value: /** @type {HTMLSelectElement} */ (event.target).value });
      },
      /** @param {Risk} risk @param {'effectFunctionId'|'causeFunctionId'} field @returns {boolean} the linked function is not on the level it has to be on */
      netMisfit(risk, field) {
        return this.failureNet.find((f) => f.riskId === risk.id)?.[field === 'effectFunctionId' ? 'effectFits' : 'causeFits'] === false;
      },
      /** The requirement of the linked function. @param {Risk} risk @returns {string} */
      requirementOf(risk) { return findFunction(this.model.elements, risk.functionId)?.fn.requirement ?? ''; },
      /**
       * The structure: one row per function with the path of its element,
       * requirement and number of risks; an element without functions has one row.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      structureTableExport() {
        if (!this.hasElements) return null;
        return {
          title: this.t('structureTitle'),
          columns: [
            { label: this.t('element'), type: 'text' },
            { label: this.t('elementFunction'), type: 'text' },
            { label: this.t('requirement'), type: 'text' },
            { label: this.t('colRiskCount'), type: 'numeric' },
          ],
          rows: this.structure.flatMap(({ element, path }) => {
            const name = path.join(' > ');
            return element.functions.length === 0 ? [[name, '', '', null]]
              : element.functions.map((f) => [name, f.text, f.requirement, this.riskCount(f.id)]);
          }),
        };
      },

      // ─── Risk list ───────────────────────────────────────
      /** Show or hide the risk list. */
      toggleRiskTable() { this.state.riskTableVisible = !this.state.riskTableVisible; },
      /** @returns {boolean} */
      get hasRisks() { return this.model.risks.length > 0; },
      /** The rows of the risk list: the ratings of the badges, empty as a dash. */
      get riskTableRows() {
        const ap = (/** @type {'H'|'M'|'L'|null} */ level) => ({ text: level ?? '—', cls: level ? `fmea__ap-cell fmea__ap-cell--${AP_CATEGORY[level]}` : '' });
        return this.model.risks.map((risk, i) => {
          const r = this.riskRatings[i];
          return {
            id: risk.id, number: riskNumber(i), step: risk.step, failureMode: risk.failureMode, effect: risk.effect, cause: risk.cause,
            rpnBefore: r.rpn || '—', apBefore: ap(r.ap), rpnAfter: r.projRpn || '—', apAfter: ap(r.projAp),
          };
        });
      },
      /** The risk list, linkable. */
      riskTableExport() { return linkable(riskTable(this.model, this.riskRatings, this.t), { table: 'risks', params: {} }); },

      // ─── Kennzahlen ──────────────────────────────────────
      /** @returns {string} */
      get statAvg() { const a = this.stats.avg; return a == null ? '—' : String(a); },
      /** @returns {string} */
      get statMax() { const m = this.stats.max; return m ? String(m) : '—'; },
      /** @returns {string} */
      get statRated() { return String(this.stats.rated ?? 0); },
      /** @returns {string} */
      get statHighLabel() { return this.t(this.isAp ? 'statApHigh' : 'statHigh'); },
      /** @returns {string} */
      get statMediumLabel() { return this.t(this.isAp ? 'statApMedium' : 'statMedium'); },
      /** @returns {string} */
      get statLowLabel() { return this.t(this.isAp ? 'statApLow' : 'statLow'); },

      // ─── Skalen ──────────────────────────────────────────
      /** @returns {string} */
      get scaleRefClass() { return this.state.scaleVisible ? 'fmea__scale-ref--visible' : ''; },
      /** Skalen ein- oder ausblenden. */
      toggleScale() { this.state.scaleVisible = !this.state.scaleVisible; },
      /**
       * Eigener Skalentext, sonst der mitgelieferte der aktiven Sprache. Ein
       * gespeicherter Text, der genau dem Vorgabetext dieser Zelle in einer
       * unterstützten Sprache entspricht, gilt als Vorgabe (alte Projekte
       * frieren ihn ein) und folgt der aktiven Sprache; geschrieben wird dabei nichts.
       * @param {string} key @returns {string}
       */
      scaleText(key) {
        const custom = this.model.scales[key];
        if (custom == null) return this.t(key);
        const defaults = SCALE_LANGS.map((lang) => ctx.i18n.tf('modules.fmea', lang)(key));
        return isDefaultScaleText(custom, defaults) ? this.t(key) : custom;
      },
      /**
       * Eine Skalenzelle verlassen: schreibt nur, wenn der Text vom
       * angezeigten abweicht.
       * @param {FocusEvent} event
       */
      scaleEdited(event) {
        const el = /** @type {HTMLElement} */ (event.target);
        const key = el.dataset.scale ?? '';
        const text = (el.textContent || '').trim();
        if (text === this.scaleText(key)) return;
        try {
          this.model.setScaleValue({ key, text });
        } catch (err) {
          console.warn('fmea: Skalentext nicht übernommen', err);
        }
        // A typed default of another language shows as the active one.
        el.textContent = this.scaleText(key);
      },
      /** Die drei RPN-Skalen mit Köpfen und Zeilen. */
      get rpnScales() {
        return DIMS.map((dim) => ({
          dim,
          title: DIM_TITLE[dim],
          heads: RPN_HEADS[dim],
          rows: RPN_ROWS.map((r) => ({ label: r.label, key: r[dim], second: `${r[dim]}${RPN_SECOND[dim]}` })),
        }));
      },
      /** Die Dimensionen der AP-Skalen. @returns {readonly Dim[]} */
      get apDims() { return this.isMsr ? MSR_DIMS : DIMS; },
      /** @param {Dim} dim @returns {string} */
      apDimTitle(dim) { return DIM_TITLE[dim]; },
      /** Zeilen 10 → 1 einer AP-Skala der aktiven Art. @param {Dim} dim */
      apScaleRows(dim) {
        const rows = [];
        for (let v = 10; v >= 1; v--) {
          const base = `ap.${this.model.fmeaType}.${dim}.${v}`;
          rows.push({ key: base, value: String(v), meaningKey: `${base}.meaning`, criterionKey: `${base}.criterion` });
        }
        return rows;
      },
      /** Spaltenköpfe der AP-Matrix („D 7–10“ …). */
      get apDHeads() { return D_BANDS.map((b) => ({ key: bandLabel(b), text: `${this.t('abbrD')} ${bandLabel(b)}` })); },
      /** Die AP-Nachschlagematrix. */
      get apMatrixRows() {
        const rows = [];
        for (const [si, sb] of S_BANDS.entries()) {
          if (sb[0] === 1) {
            rows.push({ key: 's1', s: '1', o: '1–10',
              cells: D_BANDS.map((_, di) => ({ key: `s1-${di}`, ap: 'L', cls: `fmea__ap-cell--${AP_CATEGORY.L}` })) });
            continue;
          }
          for (const [oi, ob] of O_BANDS.entries()) {
            rows.push({ key: `${si}-${oi}`, s: bandLabel(sb), o: bandLabel(ob),
              cells: [...AP_TABLE[si][oi]].map((a, di) => ({ key: `${si}-${oi}-${di}`, ap: a, cls: `fmea__ap-cell--${AP_CATEGORY[/** @type {'H'|'M'|'L'} */ (a)]}` })) });
          }
        }
        return rows;
      },

      /** Column heads of the MSR matrix: per priority the M band that leads to it. */
      get msrMatrixHeads() { return MSR_LEVELS.map((level) => ({ key: level, text: `AP ${level}: ${this.t('abbrM')}` })); },
      /** The MSR lookup matrix: one row per S and F band. */
      get msrMatrixRows() {
        return MSR_ROWS.map((r) => {
          const key = `${bandLabel(r.s)}-${bandLabel(r.f)}`;
          return { key, s: bandLabel(r.s), f: bandLabel(r.f),
            cells: MSR_LEVELS.map((level) => {
              const hit = r.cells.find((c) => c.ap === level);
              return { key: `${key}-${level}`, text: hit ? bandLabel(hit.m) : '—', cls: hit ? `fmea__ap-cell--${AP_CATEGORY[level]}` : '' };
            }) };
        });
      },

      // ─── Tabellenexport (x-table-export) ─────────────────
      /**
       * Eine RPN-Skala: Stufe, Bedeutung und zweite Spalte (eigener Text vor
       * dem mitgelieferten).
       * @param {{ title: string, heads: string[], rows: { label: string, key: string, second: string }[] }} sc
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      rpnScaleTableExport(sc) {
        if (!sc) return null;
        return {
          title: this.t(sc.title),
          columns: sc.heads.map((h) => ({ label: this.t(h), type: /** @type {const} */ ('text') })),
          rows: sc.rows.map((r) => [r.label, this.scaleText(r.key), this.scaleText(r.second)]),
        };
      },
      /**
       * Eine AP-Skala der aktiven Art: Stufe 10 → 1 als Zahl, Bedeutung, Kriterium.
       * @param {Dim} dim
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      apScaleTableExport(dim) {
        if (!this.apDims.includes(dim)) return null;
        return {
          title: this.t(DIM_TITLE[dim]),
          columns: [
            { label: this.t('scaleValue'), type: 'numeric' },
            { label: this.t('scaleMeaning'), type: 'text' },
            { label: this.t('apScaleCriterion'), type: 'text' },
          ],
          rows: this.apScaleRows(dim).map((r) => [Number(r.value), this.scaleText(r.meaningKey), this.scaleText(r.criterionKey)]),
        };
      },
      /**
       * Die AP-Nachschlagematrix: S- und O-Band, je D-Band die Priorität H/M/L.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor}
       */
      apMatrixTableExport() {
        return {
          title: this.t('apMatrixTitle'),
          columns: [this.t('abbrS'), this.t('abbrO'), ...this.apDHeads.map((d) => d.text)].map((label) => ({ label, type: /** @type {const} */ ('text') })),
          rows: this.apMatrixRows.map((r) => [r.s, r.o, ...r.cells.map((c) => c.ap)]),
        };
      },
      /**
       * The MSR matrix: S and F band, per priority the M band (`—` for none).
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor}
       */
      msrMatrixTableExport() {
        return {
          title: this.t('msrMatrixTitle'),
          columns: [this.t('abbrS'), this.t('abbrF'), ...this.msrMatrixHeads.map((h) => h.text)].map((label) => ({ label, type: /** @type {const} */ ('text') })),
          rows: this.msrMatrixRows.map((r) => [r.s, r.f, ...r.cells.map((c) => c.text)]),
        };
      },
      /**
       * Die Maßnahmen eines Risikos: umgesetzt (Wahrheitswert), Text,
       * Verantwortliche, Zieldatum (ISO, leer → null) und die Senkungen mit
       * Vorzeichen wie angezeigt (−3), bei FMEA-MSR ΔF und ΔM; ohne Maßnahmen `null`.
       * @param {Risk} risk
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      riskActionsTableExport(risk) {
        if (!risk || !risk.actions.length) return null;
        const i = this.model.risks.findIndex((r) => r.id === risk.id);
        const delta = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) && v !== 0 ? -v : 0);
        const deltas = this.isMsr ? MSR_DELTAS : SOD_DELTAS;
        return {
          title: `${this.riskNum(Math.max(i, 0))} – ${this.t('actionsSection')}`,
          columns: [
            { label: this.t('done'), type: 'text' },
            { label: this.t('action'), type: 'text' },
            { label: this.t('responsible'), type: 'text' },
            { label: this.t('dueDate'), type: 'text' },
            ...deltas.map((d) => ({ label: this.t(d.label), type: /** @type {const} */ ('numeric') })),
          ],
          rows: risk.actions.map((a) => [!!a.done, a.text, a.resp, a.date || null, ...deltas.map((d) => delta(a[d.field]))]),
        };
      },
      /**
       * Titel einer Stufe in der Auswahl: AP-Skala der Art, sonst die
       * RPN-Zeile der Stufe. Leer für eine Dimension, die die Art nicht
       * bewertet (ihre Auswahl ist ausgeblendet).
       * @param {Dim} dim @param {number} v @returns {string}
       */
      levelTitle(dim, v) {
        if (!this.apDims.includes(dim)) return '';
        if (this.isAp) {
          const base = `ap.${this.model.fmeaType}.${dim}.${v}`;
          return `${this.scaleText(`${base}.meaning`)} – ${this.scaleText(`${base}.criterion`)}`;
        }
        const k = RPN_ROWS[scaleRow(v)][dim];
        const second = this.scaleText(`${k}${RPN_SECOND[dim]}`);
        return dim === 'occ' ? `${this.scaleText(k)} (${second})` : `${this.scaleText(k)} – ${second}`;
      },
      /** @param {number} v @returns {string} */
      sevTitle(v) { return this.levelTitle('sev', v); },
      /** @param {number} v @returns {string} */
      occTitle(v) { return this.levelTitle('occ', v); },
      /** @param {number} v @returns {string} */
      detTitle(v) { return this.levelTitle('det', v); },

      /** @param {number} v @returns {string} */
      freqTitle(v) { return this.levelTitle('freq', v); },
      /** @param {number} v @returns {string} */
      monTitle(v) { return this.levelTitle('mon', v); },

      // ─── Burndown ────────────────────────────────────────
      computed: {
        /** Plan und Ist der aktiven Methode; ohne Daten ohne Reihen. */
        burndownChart() {
          const bd = this.burndown;
          const t = (/** @type {string} */ k) => this.t(k);
          let series = [];
          if (bd?.kind === 'ap') {
            series = [
              LINE('h-plan', t('burndownHPlan'), bd.planX, bd.planH ?? [], 'var(--color-warning)', 'dash'),
              LINE('h-actual', t('burndownHActual'), bd.actX, bd.actH ?? [], 'var(--color-warning)', 'solid'),
              LINE('hm-plan', t('burndownHmPlan'), bd.planX, bd.planHM ?? [], 'var(--color-info)', 'dash'),
              LINE('hm-actual', t('burndownHmActual'), bd.actX, bd.actHM ?? [], 'var(--color-info)', 'solid'),
            ];
          } else if (bd) {
            series = [
              LINE('plan', t('burndownPlan'), bd.planX, bd.planY ?? [], 'var(--color-text-tertiary)', 'dash'),
              LINE('actual', t('burndownActual'), bd.actX, bd.actY ?? [], 'var(--color-accent)', 'solid'),
            ];
          }
          return {
            series,
            title: t('burndownTitle'),
            yLabel: bd?.kind === 'ap' ? t('burndownRiskCount') : 'RPN',
            yMin: 0,
            showLegend: true,
            xAxis: /** @type {'date'} */ ('date'),
            xDateFormat: /** @type {'short'} */ ('short'),
          };
        },
      },
      /**
       * Das Burndown-Fenster öffnen: ohne Daten ein Hinweis; sonst entsteht
       * das Widget im Halter und der Halter geht an den Dialogdienst.
       */
      async showBurndown() {
        if (!this.burndown) {
          ctx.notify(this.t('burndownNoData'));
          return;
        }
        dialog?.close();
        this.state.burndownOpen = true;
        await this.$nextTick();
        const content = this.$refs.burndown;
        if (!content || !this.state.burndownOpen) return;
        const handle = ctx.dialog.show({
          title: this.t('burndownTitle'),
          size: 'wide',
          content,
          onClose: () => {
            if (dialog === handle) dialog = null;
            this.state.burndownOpen = false;
          },
        });
        dialog = handle;
      },

      /**
       * Die Strukturtabelle steht offen, wenn es Elemente gibt. Nach dem
       * Sortieren (Oberfläche oder API-Client) ein Hinweis mit der Methode.
       */
      init() {
        if (!ctx.restored) this.state.structureVisible = this.hasElements;
        onCommand = (e) => {
          if (e?.instanceId === ctx.instanceId && e.command === 'sortByPriority') {
            const key = this.isMsr ? 'sortedByMsr' : 'sortedByAP';
            ctx.notify(this.t(this.isAp ? key : 'sortedByRPN'));
          }
        };
        ctx.eventBus?.on?.('command:executed', onCommand);
      },
      /** Beobachter abmelden, ein offenes Fenster schließen. */
      destroy() {
        if (onCommand) ctx.eventBus?.off?.('command:executed', onCommand);
        onCommand = null;
        dialog?.close();
      },
    };
  })],
});
