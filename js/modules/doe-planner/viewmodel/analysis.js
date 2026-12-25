/**
 * D.Mike — DoE Planner: view part "analysis" (viewmodel/analysis.js)
 *
 * The dispersion analysis of a replicated design: once every response cell
 * of the bound datasheet holds a number (derivations `progress` and
 * `dispersion`, read through `ctx.source`), the points with mean and
 * variance, the models of the mean and of ln(s²) and the factors that
 * affect the spread. Numbers are shown in the app language.
 */
import { formatNumber } from '../../../core/number-format.js';

/**
 * One fitted model of the dispersion analysis.
 * @typedef {object} DispersionModelView
 * @property {string} title
 * @property {boolean} fitted
 * @property {string} r2Text empty when judged by Lenth's method
 * @property {string} lenthText the method and its limit, when it judges the whole model; empty otherwise
 * @property {boolean} hasP the terms have p-values; otherwise the last column says whether they are beyond the limit
 * @property {string} aliasedText terms the design cannot separate; empty without any
 * @property {string} saturatedText terms left out for the error, with their verdict by Lenth's method; empty without any
 * @property {Array<{ term: string, coefficient: string, effect: string, p: string, beyond: string, cls: string }>} rows
 */

/**
 * The dispersion analysis as the runs tab shows it.
 * @typedef {object} DispersionView
 * @property {string} lead
 * @property {Array<{ point: string, n: string, mean: string, sd: string, variance: string, lnVariance: string }>} groups
 * @property {string} zeroVarText empty without points of zero variance
 * @property {DispersionModelView[]} models
 * @property {{ none: boolean, items: string[], cls: string }|null} conclusion
 */

/**
 * Aliased terms with their partners, shortened: Plackett-Burman designs
 * alias dozens of interactions with most main effects.
 * @param {Array<{ term: string, with: string[] }>} aliased
 * @returns {string} 'B×C (A×D), B×D (A×C)'
 */
export function aliasList(aliased) {
  /** @type {(list: string[], max: number) => string} */
  const cut = (list, max) => (list.length > max ? [...list.slice(0, max), '…'] : list).join(', ');
  return cut(aliased.map((a) => `${a.term} (${cut(a.with, 3)})`), 12);
}

/** @type {import('./state.types.js').DoePlannerViewFn} */
export const analysisView = (ctx) => ({
  /** @returns {boolean} the dispersion section shows */
  get showDispersion() { return Boolean(this.dispersion); },

  /** @returns {boolean} the design has replicates, but too few per point */
  get dispersionNoReplicates() { return Boolean(this.dispersion && this.dispersion.noReplicates); },

  /** @returns {DispersionView|null} the analysis to show; null without one */
  get shownDispersion() {
    const v = this.dispersionView;
    return v && !(/** @type {any} */ (v).error) ? v : null;
  },

  /** @returns {string} */
  get conclusionLabel() { return `${this.t('dispersionConclusion')}:`; },

  /** @returns {string} */
  get conclusionNoneText() {
    const r = /** @type {any} */ (this.dispersion);
    const untested = r?.lenth?.effects.length ? [] : r?.dispersionModel?.saturatedTerms ?? [];
    return ` ${untested.length
      ? this.t('dispersionConclusionNoneTested', { terms: untested.join(', ') })
      : this.t('dispersionConclusionNone')}`;
  },

  computed: {
    /**
     * The dispersion analysis in display form; null without a result.
     * @returns {DispersionView|null}
     */
    dispersionView() {
      const r = /** @type {any} */ (this.dispersion);
      if (!r || r.noReplicates) return null;
      const lang = ctx.context.language;
      const num = (/** @type {number} */ v, /** @type {number} */ d) => formatNumber(v, lang, { decimals: d });
      /** The terms without a p-value: judged by Lenth's method, else named with the reason. */
      const untestedText = (/** @type {any} */ fit, /** @type {any} */ lenth) => {
        if (!fit.saturatedTerms.length) return '';
        if (lenth?.effects.length) {
          return lenth.effects.map((/** @type {any} */ e) => this.t(e.significant ? 'dispersionLenthSignificant' : 'dispersionLenthNone',
            { term: e.term, effect: num(e.effect, 4), limit: num(lenth.limit, 4) })).join(' ');
        }
        const named = this.t('dispersionSaturated', { terms: fit.saturatedTerms.join(', ') });
        return lenth ? `${named} ${this.t(`dispersionLenthReason_${lenth.reason}`)}` : named;
      };
      const model = (/** @type {any} */ fit, /** @type {string} */ titleKey, /** @type {any} */ lenth = null) => {
        if (!fit || !fit.coefficients) return { title: this.t(titleKey), fitted: false, r2Text: '', lenthText: '', hasP: true, aliasedText: '', saturatedText: '', rows: [] };
        const byLenth = fit.rSquared === null;
        return {
          title: this.t(titleKey),
          fitted: true,
          hasP: !byLenth,
          lenthText: byLenth ? this.t('dispersionLenthModel', { limit: num(lenth.limit, 4) }) : '',
          r2Text: byLenth ? '' : `R² = ${num(fit.rSquared * 100, 1)}%, R²adj = ${num(fit.rSquaredAdj * 100, 1)}%`,
          aliasedText: fit.aliasedTerms.length
            ? this.t('dispersionAliased', { terms: aliasList(fit.aliasedTerms) }) : '',
          saturatedText: untestedText(fit, lenth),
          rows: fit.coefficients
            .filter((/** @type {any} */ c) => c.term !== 'Intercept')
            .map((/** @type {any} */ c) => ({
              term: c.term,
              coefficient: num(c.coefficient, 4),
              effect: num(c.effect, 4),
              p: byLenth ? '' : num(c.p, 4),
              beyond: this.t(c.significant ? 'dispersionBeyondYes' : 'dispersionBeyondNo'),
              cls: c.significant ? 'doe__dispersion-sig' : '',
            })),
        };
      };
      /** @type {DispersionView['conclusion']} */
      let conclusion = null;
      if (r.dispersionModel) {
        conclusion = r.significantDispersion.length === 0
          ? { none: true, items: [], cls: 'doe__dispersion-conclusion--none' }
          : {
            none: false,
            cls: '',
            items: r.significantDispersion.map((/** @type {any} */ d) => {
              const prefer = d.kind === 'main'
                ? this.t(`dispersionPrefer_${d.prefer}`)
                : this.t(d.kind === 'quad' ? 'dispersionPreferQuadratic' : 'dispersionPreferInteraction');
              const evidence = d.p === null ? this.t('dispersionByLenth') : `p = ${num(d.p, 4)}`;
              return `${d.term}: ${prefer} (β = ${num(d.coefficient, 3)}, ${evidence})`;
            }),
          };
      }
      return {
        lead: this.t('dispersionLead', {
          response: r.responseName, min: r.minReplicates, max: r.maxReplicates, points: r.groups.length,
        }),
        groups: r.groups.map((/** @type {any} */ g) => ({
          point: formatNumber(g.point, lang),
          n: formatNumber(g.n, lang),
          mean: num(g.mean, 4),
          sd: num(g.sd, 4),
          variance: num(g.variance, 6),
          lnVariance: g.lnVariance === null || g.lnVariance === undefined ? '—' : num(g.lnVariance, 4),
        })),
        zeroVarText: r.zeroVarPoints > 0 ? this.t('dispersionZeroVar', { n: r.zeroVarPoints }) : '',
        models: [model(r.meanModel, 'dispersionMeanModel'), model(r.dispersionModel, 'dispersionLogVarModel', r.lenth)],
        conclusion,
      };
    },
  },
});
