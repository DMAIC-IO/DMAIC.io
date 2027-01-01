/**
 * D.Mike — DoE Planner: view part "evaluation" (viewmodel/evaluation.js)
 *
 * The design summary above the tabs (planned runs, resolution, the
 * generated design or why there is none yet) and the evaluation of the
 * design on the tab "design": D-, A- and G-efficiency, condition number,
 * leverage, VIF, alias structure and power. Everything is read from the
 * derivations `summary`, `valid`, `pending` and `evaluation`; while the
 * design does not belong to the configuration a note stands instead of
 * numbers, and an evaluation that cannot be computed says so. Numbers are
 * shown in the app language.
 */
import { formatNumber } from '../../../core/number-format.js';
import { powerDisplay } from '../domain/analysis.js';
import { shownAliases } from '../domain/designs/frac.js';
import { hardFactors, DEFAULT_VARIANCE_RATIO } from '../domain/split-plot.js';

/**
 * One efficiency card.
 * @typedef {object} EffCard
 * @property {string} key which efficiency: dEff, aEff or gEff
 * @property {string} label
 * @property {string} value percent, rounded
 * @property {string} cls rating class
 * @property {number} barWidth
 */

/**
 * One power in the table.
 * @typedef {object} PowerCell
 * @property {string} text percent or a dash
 * @property {string} rating class
 * @property {number} width bar width in percent
 */

/**
 * The power against one error.
 * @typedef {object} PowerTable
 * @property {string} key
 * @property {string} title '' for the only table
 * @property {string} desc
 * @property {string} missing why there is no power; '' with one
 * @property {string} caution that the power is a rough value only; '' otherwise
 * @property {string} cls wider with several power columns
 * @property {string[]} columns headers of the power columns, one per group of kinds
 * @property {Array<{ effectSize: string, cells: PowerCell[] }>} rows
 */

/**
 * The evaluation as the design tab shows it.
 * @typedef {object} Assessment
 * @property {EffCard[]} cards
 * @property {string} condNum
 * @property {string} maxLeverage
 * @property {Array<{ term: string, vif: string, rating: string }>} vifMain
 * @property {Array<{ term: string, vif: string, rating: string }>} vifInter
 * @property {boolean} hasAlias
 * @property {string[]} aliasGenerators
 * @property {Array<{ term: string, aliasedWith: string, more: number }>} aliasRows
 * @property {PowerTable[]} powerTables one, or two in a split-plot design
 * @property {string} powerNote what the columns of the tables mean; '' while every table has a single one
 */

/** @param {number} v @returns {string} rating class of an efficiency in percent */
const effClass = (v) => {
  if (v >= 80) return 'dmike-kpi--good';
  return v >= 50 ? 'dmike-kpi--warn' : 'dmike-kpi--bad';
};

/** @param {number} v @returns {string} rating class of a VIF */
const vifClass = (v) => {
  if (v <= 1.01) return 'doe__vif-perfect';
  if (v <= 5) return 'doe__vif-ok';
  return v <= 10 ? 'doe__vif-warn' : 'doe__vif-bad';
};

/** @type {import('./state.types.js').DoePlannerViewFn} */
export const evaluationView = (ctx) => ({
  // ── Summary (above the tabs) ──────────────────────────────────

  /** @returns {number|string} planned runs, '?' while unknown */
  get summaryRuns() { return this.summary.runs === null ? '?' : this.summary.runs; },

  /** @returns {string} */
  get summaryRes() { return this.summary.resolution; },

  /** @returns {boolean} a design exists (also while a new one is pending, as before) */
  get hasDesign() { return Boolean(this.model.design); },

  /** @returns {string} */
  get generatedText() { return this.t('generated', { runs: this.model.design ? this.model.design.actualMatrix.length : 0 }); },

  /** @returns {string} */
  get configStateText() { return this.valid ? this.t('configReady') : this.t('configIncomplete'); },

  /** @returns {string} */
  get factorsLabel() { return `${this.t('factors')}: `; },

  /** @returns {string} */
  get runsLabel() { return `${this.t('runs')}: `; },

  /** @returns {string} */
  get resolutionLabel() { return `${this.t('resolution')}: `; },

  /** @returns {string} */
  get responsesLabel() { return `${this.t('responses')}: `; },

  // ── Evaluation ────────────────────────────────────────────

  /** @returns {boolean} the design waits for its regeneration */
  get evaluationPending() { return Boolean(this.model.design) && this.pending; },

  /** @returns {boolean} the evaluation could not be computed */
  get evaluationFailed() { return !this.evaluationPending && Boolean(this.assessment?.error); },

  /** @returns {Assessment|null} the evaluation to show; null while pending or failed */
  get shownAssessment() {
    if (this.evaluationPending) return null;
    const a = this.assessment;
    return a && !a.error ? a : null;
  },

  /** @returns {boolean} */
  get hasVif() { return Boolean(this.shownAssessment && (this.shownAssessment.vifMain.length || this.shownAssessment.vifInter.length)); },

  /** @returns {boolean} */
  get hasPower() { return Boolean(this.shownAssessment && this.shownAssessment.powerTables.length); },

  /** @returns {boolean} the power depends on the assumed variance between whole plots */
  get showVarianceRatio() { return hardFactors(this.model).length > 0; },

  /** @returns {string} the assumption that holds while the field is empty */
  get varianceRatioDefault() { return formatNumber(DEFAULT_VARIANCE_RATIO, ctx.context.language); },

  /** @returns {string} */
  get generatorsLabel() { return `${this.t('generators')}:`; },

  /** @param {EffCard} c @param {string} key @returns {boolean} the card shows this efficiency */
  isCard(c, key) { return c.key === key; },

  /** @param {number} w @returns {string} inline width of a bar */
  barStyle(w) { return `width:${w}%`; },

  computed: {
    /**
     * The evaluation of the current design in display form; null without one.
     * @returns {Assessment|null}
     */
    assessment() {
      const ev = this.evaluation;
      if (!ev) return null;
      const lang = ctx.context.language;
      const num = (/** @type {number} */ v, /** @type {number} */ d) => formatNumber(v, lang, { decimals: d });
      const eff = ev.efficiency;
      const card = (/** @type {string} */ key, /** @type {number} */ v) => ({
        key, label: this.t(key), value: `${num(Math.round(v), 0)}%`, cls: effClass(v), barWidth: Math.min(100, v),
      });
      const vifRow = (/** @type {{ term: string, vif: number }} */ v) => ({ term: v.term, vif: num(v.vif, 2), rating: vifClass(v.vif) });
      const al = ev.alias;
      const runs = this.model.design ? this.model.design.runOrder.length : '?';
      const termName = (/** @type {string} */ w) => (w.endsWith('²') ? `${this.interactionName(w[0])}²` : this.interactionName(w));
      /** @type {any[]} */
      const groups = ev.powerGroups ?? (ev.power.length ? [{ error: 'run', kinds: ['main'], terms: [], rows: ev.power }] : []);
      const split = groups.some((g) => g.error === 'wholePlot');
      const table = (/** @type {'run'|'wholePlot'} */ error, /** @type {string} */ title, /** @type {string} */ desc, /** @type {string} */ missing) => {
        const own = groups.filter((g) => g.error === error);
        if (!own.length) return [];
        const several = own.length > 1;
        const { rows } = own[0];
        return [{
          key: error,
          title: split ? this.t(title) : '',
          desc: this.t(desc, { n: runs, dfError: rows[0].dfError ?? '?', alpha: formatNumber(0.05, lang), terms: own.flatMap((g) => g.terms).map(termName).join(', ') }),
          missing: rows[0].power === null ? this.t(missing) : '',
          caution: own.some((g) => g.approximate) ? this.t('powerApproximate') : '',
          cls: several ? 'doe__power-table--kinds' : '',
          columns: several ? own.map((g) => g.kinds.map((/** @type {string} */ k) => this.t(`powerKind_${k}`)).join(', ')) : [this.t('power')],
          rows: rows.map((/** @type {any} */ row, /** @type {number} */ i) => ({
            effectSize: formatNumber(row.effectSize, lang),
            cells: own.map((g) => powerDisplay(g.rows[i].power)),
          })),
        }];
      };
      const quadratic = groups.some((g) => g.kinds.includes('quadratic'));
      const reason = quadratic ? 'powerKindsQuadratic' : this.blocking?.partial?.length ? 'powerKindsBlocks' : 'powerKinds';
      const powerTables = [
        ...table('wholePlot', 'powerHardTitle', 'powerHardDesc', 'powerNoPlotError'),
        ...table('run', 'powerOtherTitle', 'powerDesc', 'powerSaturated'),
      ];
      return {
        cards: eff ? [card('dEff', eff.dEfficiency), card('aEff', eff.aEfficiency), card('gEff', eff.gEfficiency)] : [],
        condNum: eff ? num(eff.conditionNumber, 1) : '',
        maxLeverage: eff ? num(eff.maxLeverage, 3) : '',
        vifMain: ev.vif.filter((v) => !v.term.includes('*')).map(vifRow),
        vifInter: ev.vif.filter((v) => v.term.includes('*')).map(vifRow),
        hasAlias: Boolean(al && (al.aliases.length > 0 || al.generators.length > 0)),
        aliasGenerators: al ? [...al.generators] : [],
        aliasRows: al ? al.aliases.map((a) => ({ term: a.term, ...shownAliases(a, (w) => w) })) : [],
        powerTables,
        powerNote: powerTables.some((p) => p.columns.length > 1) ? this.t(reason) : '',
      };
    },
  },
});
