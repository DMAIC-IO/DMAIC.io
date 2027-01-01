/**
 * D.Mike — Hypothesentest: Viewmodel.
 *
 * Die Ableitung `result` (Model) rechnet aus Model und Arbeitsblatt;
 * Getter machen daraus Anzeige, Fehlertext, die vier Residuendiagramme und
 * die Hypothesenvorschau.
 */
import { createModule } from '../../../core/template-module.js';
import { setFields } from '../../../core/model.js';
import { asyncTask } from '../../../core/async-task.js';
import { userError } from '../../../core/user-error.js';
import { createWorkerRunner } from '../../../engines/resampling-runner.js';
import { openResamplingWorker } from '../../../core/resampling-worker.js';
import { linkable } from '../../../core/table-link/linkable.js';
import descriptor from '../module.js';
import { State, permutationInput } from '../domain/model.js';
import { permutationJob, permutationHash, summarizePermutation } from '../domain/permutation.js';
import { resultTable, bayesTable } from '../domain/tables.js';
import {
  presentResult, insufficientText, residualCharts, previewHypotheses, spreadChart,
} from './present.js';
import { presentPermutation } from './present-permutation.js';
import { presentBayes, bayesChart } from './present-bayes.js';
import { presentEquivalence, equivalenceChart } from './present-equivalence.js';

const mod = createModule({
  descriptor,
  Model: State,
  history: true,
  asyncTasks: {
    permute: asyncTask({
      blocked() {
        if (!this.showPermutation) return this.t('permutationMeansOnly');
        if (!this.model.permutationCheck) return this.t('permutationOff');
        return this.display ? null : this.errorText || this.t('placeholderText');
      },
      async run(_args, { signal, progress }) {
        // The state before the first await: the run keeps the settings it started with.
        const input = this.permutationInputs;
        const job = permutationJob(input);
        const hash = permutationHash(input);
        let result;
        try {
          result = await mod.runnerFactory().run(job, {
            signal, onProgress: (done, total) => progress(total ? done / total : 0),
          });
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
          throw userError(this.t(err?.code === 'degenerate-statistic' ? 'permutationDegenerate' : 'permutationFailed'), { cause: err });
        }
        signal.throwIfAborted();
        const summary = summarizePermutation(job, result, hash);
        setFields(this.model, { permutationResult: summary });
        return summary;
      },
    }),
  },
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    /** Anzeigemodell je Ergebnisobjekt, einmal gebaut. */
    const shown = new WeakMap();
    /** Config of the comparison intervals per result object, built once. */
    const spreads = new WeakMap();
    /** Config of the posterior curve per Bayes result, built once. */
    const curves = new WeakMap();
    /** Equivalence display and plot config per result object, built once. */
    const shownEquiv = new WeakMap();
    /**
     * Display and plot config of an equivalence result, cached per result and translator.
     * @param {any} r @param {any} t @param {any} model
     */
    const equivOf = (r, t, model) => {
      const hit = shownEquiv.get(r);
      if (hit && hit.t === t) return hit;
      const entry = { t, display: presentEquivalence(r, t, model, ctx.context.language), chart: equivalenceChart(r, t) };
      shownEquiv.set(r, entry);
      return entry;
    };
    /** @param {any} r @returns {boolean} the result is an equivalence analysis */
    const isEquiv = (r) => r != null && r.status === 'ok' && r.kind === 'equivalence';
    return {
      /** Settings and samples of the permutation check. */
      get permutationInputs() { return permutationInput(this.model, ctx.source); },
      /** The Bayes view is offered: one, two or paired means. */
      get showBayes() { return this.model.category === 'mean' && this.model.testType !== 'k'; },
      /** The settings of the Bayes view. */
      get showBayesSettings() { return this.showBayes && this.model.bayesView; },
      /**
       * The Bayes view as texts; null while there is nothing to show.
       * @returns {import('./present-bayes.js').BayesDisplay|null}
       */
      get bayesDisplay() { return presentBayes(this.bayes, this.model, this.t, ctx.context.language); },
      /** Config of the posterior curve per result object, built once. */
      get bayesChartConfig() {
        const b = this.bayes;
        if (b?.status !== 'ok') return null;
        const hit = curves.get(b);
        if (hit && hit.t === this.t) return hit.value;
        const value = bayesChart(b, this.model, this.t);
        curves.set(b, { t: this.t, value });
        return value;
      },
      /**
       * Export descriptor of the results per prior, raw values; null unless shown.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      bayesTableExport() {
        return linkable(bayesTable(this.bayes, this.t), { table: 'bayes', params: {} });
      },
      /** The permutation check is offered (means only). */
      get showPermutation() { return this.model.category === 'mean'; },
      /** The settings and the run button of the permutation check. */
      get showPermutationRun() { return this.showPermutation && this.model.permutationCheck; },
      /**
       * The permutation check as texts; null without a result.
       * @returns {import('./present-permutation.js').PermutationDisplay|null}
       */
      get permutationDisplay() {
        const main = this.display?.route.name;
        return main ? presentPermutation(this.permutation, this.model, main, this.t, ctx.context.language) : null;
      },
      /** Anzeigemodell (Texte, Klassen, Tooltips) oder null; null auch beim Äquivalenztest (siehe equivDisplay). */
      get display() {
        const r = this.result;
        if (!r || r.status !== 'ok' || r.kind === 'equivalence') return null;
        const hit = shown.get(r);
        if (hit && hit.t === this.t) return hit.value;
        const value = presentResult(r, this.t, this.model, ctx.context.language);
        shown.set(r, { t: this.t, value });
        return value;
      },
      /**
       * Export descriptor of the normality tables (all sample cards in one
       * table), raw values; null without a result.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      normalityTableExport() {
        return linkable(resultTable('normality', this.result, this.model, this.t), { table: 'normality', params: {} });
      },
      /**
       * Export descriptor of the ANOVA table, raw values; null unless shown.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      anovaTableExport() {
        return linkable(resultTable('anova', this.result, this.model, this.t), { table: 'anova', params: {} });
      },
      /**
       * Export descriptor of the group summary table, raw values; null unless shown.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      groupTableExport() {
        return linkable(resultTable('groups', this.result, this.model, this.t), { table: 'groups', params: {} });
      },
      /**
       * Export descriptor of the pairwise comparison matrix, raw values; null unless shown.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      pairwiseTableExport() {
        return linkable(resultTable('pairwise', this.result, this.model, this.t), { table: 'pairwise', params: {} });
      },
      /**
       * Display model of the equivalence test (decision, metrics, normality cards, notes); null unless the result is one.
       * @returns {import('./present-equivalence.js').EquivDisplay|null}
       */
      get equivDisplay() {
        const r = this.result;
        return isEquiv(r) ? equivOf(r, this.t, this.model).display : null;
      },
      /** Config of the equivalence plot (interval-stack); null without an equivalence result. */
      get equivChartConfig() {
        const r = this.result;
        return isEquiv(r) ? equivOf(r, this.t, this.model).chart : null;
      },
      /** Config of the comparison intervals for σ (k variances, not normal); null without them. */
      get spreadChartConfig() {
        const r = this.result;
        if (!r || r.status !== 'ok') return null;
        const hit = spreads.get(r);
        if (hit && hit.t === this.t) return hit.value;
        const value = spreadChart(r, this.t);
        spreads.set(r, { t: this.t, value });
        return value;
      },
      /**
       * Export descriptor of the equivalence test, raw values; null unless shown.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      equivalenceTableExport() {
        return linkable(resultTable('equivalence', this.result, this.model, this.t), { table: 'equivalence', params: {} });
      },
      /** No result to show yet: the placeholder is visible. */
      get showPlaceholder() { return !this.display && !this.equivDisplay; },
      /** Category equivalence is chosen. */
      get showEquivalence() { return this.model.category === 'equivalence'; },
      /** The bounds section (equivalence only). */
      get showBounds() { return this.showEquivalence; },
      /** Symmetric/separate switch: only for the interval hypothesis. */
      get showBoundsMode() { return this.showEquivalence && this.model.equivHypothesis === 'interval'; },
      /** Input δ: interval hypothesis with symmetric bounds. */
      get showDelta() { return this.showBoundsMode && this.model.equivSymmetric; },
      /** Input L: separate bounds or hypothesis „greater“. */
      get showLower() {
        const m = this.model;
        return this.showEquivalence && (m.equivHypothesis === 'greater' || (m.equivHypothesis === 'interval' && !m.equivSymmetric));
      },
      /** Input U: separate bounds or hypothesis „less“. */
      get showUpper() {
        const m = this.model;
        return this.showEquivalence && (m.equivHypothesis === 'less' || (m.equivHypothesis === 'interval' && !m.equivSymmetric));
      },
      /** Direction select and power goal: not for k samples and not in equivalence (the hypothesis replaces it). */
      get showDirection() { return this.model.testType !== 'k' && !this.showEquivalence; },
      /** The k button: hidden in equivalence (at most two samples). */
      get showKButton() { return !this.showEquivalence; },
      /** The paired button: means and equivalence. */
      get showPairedButton() { return this.model.category !== 'variance'; },
      /** Target input for μ₀ (one sample: means and equivalence). */
      get showMeanTarget() { return this.model.category !== 'variance'; },
      /** Hinweis zu unvollständigen Eingaben oder zur gescheiterten Analyse; sonst leer. */
      get errorText() {
        const r = this.result;
        if (!r) return '';
        if (r.error != null) return this.t('analysisFailed', { message: r.error });
        return r.status === 'ok' ? '' : insufficientText(r, this.t, this.model);
      },
      /** Alter Schlüssel je Residuendiagramm, unter dem früher gespeichert wurde. */
      legacyEditKeys: {
        fitted: 'hyptest:chart-resid-fits', prob: 'hyptest:chart-resid-normal',
        hist: 'hyptest:chart-resid-hist', order: 'hyptest:chart-resid-order',
      },
      get residFitted() { return residualCharts(this.result, this.t)?.fitted ?? null; },
      get residProb() { return residualCharts(this.result, this.t)?.prob ?? null; },
      get residHist() { return residualCharts(this.result, this.t)?.hist ?? null; },
      get residOrder() { return residualCharts(this.result, this.t)?.order ?? null; },
      get previewH0() { return previewHypotheses(this.model, this.t).h0; },
      get previewH1() { return previewHypotheses(this.model, this.t).h1; },
      /** Segment-Klasse: `btn--active`, wenn das Modelfeld `field` den Wert `value` hat. */
      activeClass(field, value) { return this.model[field] === value ? 'btn--active' : ''; },
      /** Rasterklasse der Testart-Reihe (Mittelwert hat vier Schaltflächen). */
      get testTypeRowClass() { return this.model.category === 'mean' ? 'hyptest__toggle-row--grid' : ''; },
      /** Beschriftung der ersten Stichprobenspalte. */
      get sample1Label() {
        if (this.showEquivalence && this.model.testType === 'two') return this.t('equivTestColumn');
        return this.t(this.model.testType === 'paired' ? 'pairedColumn1' : 'sample1Column');
      },
      /** Beschriftung der zweiten Stichprobenspalte. */
      get sample2Label() {
        if (this.showEquivalence && this.model.testType === 'two') return this.t('equivReferenceColumn');
        return this.t(this.model.testType === 'paired' ? 'pairedColumn2' : 'sample2Column');
      },
      /** Zwei Stichproben (ungepaart oder gepaart): zweite Spalte nötig. */
      get needsSecondColumn() { return this.model.testType === 'two' || this.model.testType === 'paired'; },
      /** Überschrift des Zielwerts beim Einstichprobentest. */
      get targetTitle() {
        const c = this.model.category;
        return this.t(c === 'mean' ? 'targetMean' : c === 'equivalence' ? 'targetReference' : 'targetVariance');
      },
      /** Annahme gleicher Varianzen ist wählbar (Mittelwerte, zwei oder k Stichproben). */
      get showEqualVariances() {
        const m = this.model;
        return (m.category === 'mean' && (m.testType === 'two' || m.testType === 'k'))
          || (m.category === 'equivalence' && m.testType === 'two');
      },
      /** Beschriftung der Varianzannahme. */
      get equalVariancesLabel() { return this.t(this.model.testType === 'k' ? 'assumeEqualVariancesK' : 'assumeEqualVariances'); },
      /** Hinweis, wie viele Paare wegen fehlender Werte entfielen; sonst leer. */
      /** A result is shown: the μ/σ² display or the equivalence display. */
      get hasResult() { return Boolean(this.display || this.equivDisplay); },
      /** Normality cards of whichever result is shown (one shared block in the view). */
      get normCards() { return (this.display ?? this.equivDisplay)?.normCards ?? []; },
      get pairedNote() {
        const info = (this.display ?? this.equivDisplay)?.pairInfo;
        if (!info || !(info.dropped > 0)) return '';
        return this.t('pairedDropped', { count: info.dropped, n: info.n, k: info.dropped });
      },
      /** Layout der Normalitätskarten: Raster bei k Stichproben. */
      get normLayoutClass() { return this.display?.isK ? 'hyptest__norm-grid' : 'hyptest__contents'; },
      /** Weg-Punkt „normalverteilt“. */
      get normalDotClass() { return this.display?.allNormal ? 'hyptest__trail-dot--pass' : 'hyptest__trail-dot--fail'; },
      /** Antwort „normalverteilt“ als Text. */
      get normalAnswer() { return this.t(this.display?.allNormal ? 'yes' : 'no'); },
      /** Weg-Punkt der Varianzfrage. */
      get varTrailDotClass() { return this.display?.varEquality?.trailYes ? 'hyptest__trail-dot--pass' : 'hyptest__trail-dot--fail'; },
      /** Antwort der Varianzfrage als Text. */
      get varTrailAnswer() { return this.t(this.display?.varEquality?.trailYes ? 'yes' : 'no'); },
      /** Frage der Varianzstufe im Weg. */
      get varTrailLabel() { return this.t(this.display?.varEquality?.trailLabelKey ?? 'varEqual'); },
      /** Entscheidungsklasse der Varianzgleichheit. */
      get varDecisionClass() { return this.display?.varEquality?.varsEqual ? 'hyptest__decision--accept' : 'hyptest__decision--reject'; },
      /** Entscheidungstext der Varianzgleichheit. */
      get varDecisionText() { return this.t(this.display?.varEquality?.varsEqual ? 'varEqual' : 'varUnequal'); },
    };
  },
});

/** Replaceable (tests). Computes in a web worker, inline where none starts. */
mod.runnerFactory = () => createWorkerRunner({ openWorker: openResamplingWorker });

export default mod;
