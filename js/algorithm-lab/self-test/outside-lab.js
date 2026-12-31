/**
 * Algorithm Lab — self-test: what the run does not cover, so that the record
 * can say so. The build test tools/build/self-test-lists.test.mjs keeps both
 * lists in step with tests/reference/procedures.mjs and the fixtures.
 */

/**
 * Procedures of the app without a Lab entry: their checks run in development
 * only. `id` as in tests/reference/procedures.mjs.
 * @type {Array<{ id: string, name: { de: string, en: string } }>}
 */
export const OUTSIDE_LAB = [
  { id: 'mean-and-standard-deviation', name: { de: 'Mittelwert und Standardabweichung', en: 'Mean and standard deviation' } },
  { id: 'model-from-specification', name: { de: 'Regression mit frei gewählten Modelltermen', en: 'Regression with freely chosen model terms' } },
  { id: 'regression-centered-tests', name: { de: 'Regression: Tests mit zentrierten Einflussgrößen', en: 'Regression: tests with centered predictors' } },
  { id: 'regression-standardized-residuals', name: { de: 'Regression: standardisierte Residuen', en: 'Regression: standardized residuals' } },
  { id: 'cross-correlation', name: { de: 'Kreuzkorrelation', en: 'Cross-correlation' } },
  { id: 'least-squares-line', name: { de: 'Ausgleichsgerade', en: 'Least-squares line' } },
  { id: 'area-between-edges', name: { de: 'Fläche zwischen zwei Kurven', en: 'Area between two curves' } },
  { id: 'split-plot', name: { de: 'Split-Plot-Auswertung', en: 'Split-plot analysis' } },
  { id: 'split-plot-reml', name: { de: 'Split-Plot-Auswertung mit REML', en: 'Split-plot analysis with REML' } },
  { id: 'split-plot-power', name: { de: 'Power von Split-Plot-Plänen', en: 'Power of split-plot designs' } },
  { id: 'block-confounding', name: { de: 'Vermengung mit Blöcken', en: 'Confounding with blocks' } },
  { id: 'response-surface-blocks', name: { de: 'CCD und Box-Behnken in orthogonalen Blöcken', en: 'Central composite and Box-Behnken designs in orthogonal blocks' } },
  { id: 'grouped-optimal', name: { de: 'Optimale Pläne in Blöcken und Whole Plots', en: 'Optimal designs in blocks and whole plots' } },
  { id: 'fraction-aliases', name: { de: 'Vermengungen teilfaktorieller Pläne', en: 'Aliases of fractional factorial designs' } },
  { id: 'fraction-catalogue', name: { de: 'Katalog der teilfaktoriellen Pläne', en: 'Catalogue of fractional factorial designs' } },
  { id: 'nested-reml', name: { de: 'Geschachtelte Varianzkomponenten mit REML', en: 'Nested variance components with REML' } },
  { id: 'evop-effects', name: { de: 'Effekte bei EVOP', en: 'EVOP effects' } },
  { id: 'lenth-limit', name: { de: 'Grenze nach Lenth', en: 'Lenth limit' } },
  { id: 'one-way-model-summary', name: { de: 'Einfaktorielle ANOVA: Modellgüte', en: 'One-way ANOVA: model summary' } },
  { id: 'studentized-range', name: { de: 'Verteilung der studentisierten Spannweite', en: 'Studentized range distribution' } },
  { id: 'sample-size-t-test', name: { de: 'Stichprobenumfang: t-Test', en: 'Sample size: t-test' } },
  { id: 'sample-size-variance', name: { de: 'Stichprobenumfang: Varianzen', en: 'Sample size: variances' } },
  { id: 'sample-size-designs', name: { de: 'Stichprobenumfang: Versuchspläne', en: 'Sample size: experimental designs' } },
  { id: 'sample-size-attribute', name: { de: 'Stichprobenumfang: Anteile und Raten', en: 'Sample size: proportions and rates' } },
  { id: 'power-of-a-finished-test', name: { de: 'Power eines durchgeführten Tests', en: 'Power of a finished test' } },
  { id: 'power-of-bonett-tests', name: { de: 'Power der Bonett-Tests', en: 'Power of the Bonett tests' } },
  { id: 'normal-distribution-precise', name: { de: 'Normalverteilung in den äußersten Rändern', en: 'Normal distribution in the far tails' } },
  { id: 'distribution-fit', name: { de: 'Verteilungsanpassung', en: 'Distribution fit' } },
  { id: 'box-cox', name: { de: 'Box-Cox-Transformation', en: 'Box-Cox transformation' } },
  { id: 'johnson-fit', name: { de: 'Johnson-Transformation', en: 'Johnson transformation' } },
  { id: 'nonnormal-capability', name: { de: 'Prozessfähigkeit bei nicht normalverteilten Daten', en: 'Process capability for non-normal data' } },
  { id: 'sigma-within', name: { de: 'σ innerhalb', en: 'σ within' } },
  { id: 'unbiasing-constants', name: { de: 'Konstanten für Regelkarten (d2, c4 …)', en: 'Control chart constants (d2, c4 …)' } },
  { id: 'gauge-rr-without-operator', name: { de: 'Gage R&R ohne Prüfereinfluss', en: 'Gage R&R without operator' } },
  { id: 'gage-linearity-line', name: { de: 'Linearität des Messsystems: Gerade', en: 'Gage linearity: line' } },
  { id: 'bootstrap-intervals', name: { de: 'Bootstrap-Konfidenzintervalle', en: 'Bootstrap confidence intervals' } },
  { id: 'resampling-statistics', name: { de: 'Kennzahlen für Resampling', en: 'Resampling statistics' } },
  { id: 'permutation-tests', name: { de: 'Permutationstests', en: 'Permutation tests' } },
  { id: 'bayes-conjugate', name: { de: 'Bayes-Auswertung mit konjugierten Verteilungen', en: 'Bayesian analysis with conjugate distributions' } },
  { id: 'kano-classification', name: { de: 'Kano: Einordnung der Antworten', en: 'Kano: classification of answers' } },
  { id: 'kano-aggregation', name: { de: 'Kano: Zusammenfassung', en: 'Kano: aggregation' } },
  { id: 'survey-comparison', name: { de: 'Fragebogen: Gruppenvergleich', en: 'Survey: comparison of groups' } },
];

/**
 * Lab entries without an independent reference case of their own whose
 * calculation is compared with one elsewhere: `cp` in the entry Cp of the same
 * run, `development` only in tests during development.
 * @type {Record<string, 'cp'|'development'>}
 */
export const REFERENCE_ELSEWHERE = {
  cpk: 'cp',
  'random-variates': 'development',
  'short-run-chart': 'development',
};
