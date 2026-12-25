/**
 * D.Mike — Kachel der Prozessfähigkeit
 *
 * „Ist der Prozess fähig?“ — Cpk-Ampel, Ppk, PPM, n und ein kompaktes
 * Histogramm; mit einer anderen Verteilung steht Ppk an erster Stelle
 * (Widget `histogram-chart`). Eine Zeile nennt Punkte außerhalb der
 * Eingriffsgrenzen. Form: createTile
 * (core/template-tile.js); Einstellungen in settings.js, Markup in
 * resources/tile.html. Die Analyse ist das derived `analysis` des Models;
 * die Werte fürs Histogramm kommen über `ctx.source`.
 */
import { createTile } from '../../../core/template-tile.js';
import { sourceColumns } from '../../../core/source-columns.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { inputValues, specRefLines } from '../domain/analyze.js';
import { isDistribution } from '../domain/evaluate.js';
import { densityCurve } from '../domain/charts.js';
import { fmt as fixed } from '../domain/format.js';
import { Settings } from './settings.js';

/** ppmBasis-Einstellung → Feld des Ergebnisses. */
const PPM_FIELD = { overall: 'ppmTotal', within: 'ppmWithinTotal', observed: 'ppmObservedTotal' };

/** Urteil → Zusatzklasse der SPC-Kennzahl. */
const VERDICT_MODIFIER = { pass: 'ok', warn: 'warn', fail: 'bad' };

/**
 * Feste Nachkommastellen in der App-Sprache, `—` ohne endlichen Wert.
 * @param {any} v @param {number} d @param {string} lang @returns {string}
 */
const fmt = (v, d, lang) => (Number.isFinite(v) ? fixed(v, d, lang) : '—');

export default createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 3, defaultH: 10, minW: 2, minH: 6 },
  titlePrefix: (state) => (isDistribution(state?.params?.evaluation) ? 'Ppk' : 'Cpk'),
  refreshOn: ['state:saved', 'resize', 'worksheet:dataChanged'],

  /** @type {import('./settings.types.js').ProcessCapabilityTileViewFn} */
  view(ctx) {
    // `this.analysis` ist der Getter des Kerns für das derived `analysis`; ein Wurf kommt als `{ error }` an
    // und zählt wie „keine Analyse“ (etwa wenn die Messspalte gelöscht wurde).
    /** @param {any} scope @returns {any} die Analyse oder null */
    const analysisOf = (scope) => { const a = scope.analysis; return a && !a.error ? a : null; };
    return {
      /** Leertext, sonst null. */
      get empty() {
        const a = analysisOf(this);
        if (!a || a.empty) return ctx.i18n.t(a ? 'dashboard.capabilityEmpty' : 'dashboard.capabilityNoData');
        return a.result ? null : ctx.i18n.t('dashboard.capabilityNoData');
      },
      /** Warnung zur Verteilung und Hinweis der Analyse (Grund für ein fehlendes Ergebnis, Schätzer, Konfidenz), sonst null. */
      get hint() {
        const a = analysisOf(this);
        return a && !a.empty ? [a.warning, a.hint].filter(Boolean).join(' ') || null : null;
      },
      /** What the control charts say; null without a result and for a process without a signal. */
      get stability() {
        const s = analysisOf(this)?.stability;
        if (!s || s.status === 'stable') return null;
        if (s.status === 'signals') {
          return {
            modifier: 'dashboard-capability__stability--warn',
            text: this.t('tileStabilitySignals', { count: s.signals.length + s.signalsDispersion.length }),
          };
        }
        return { modifier: '', text: this.t(s.chartType ? 'stabilitySingleGroup' : 'stabilityTooLarge') };
      },
      get metrics() {
        const r = analysisOf(this)?.result;
        if (!r) return [];
        const lang = ctx.i18n.getLanguage();
        const modifier = `dashboard-spc__metric--${VERDICT_MODIFIER[r.overall] || 'warn'}`;
        const method = r.evaluation === 'normal' ? null : this.t(`evaluationNames.${r.evaluation}`);
        /** @param {string} name @param {number|null} v @returns {string|null} Potenzial und Methode, soweit vorhanden */
        const sub = (name, v) => [v != null ? `${name} = ${fmt(v, 2, lang)}` : null, method].filter(Boolean).join(' · ') || null;
        if (r.basis === 'ppk') return [{ modifier, value: fmt(r.Ppk, 2, lang), label: 'Ppk', sub: sub('Pp', r.Pp) }];
        return [
          { modifier, value: fmt(r.Cpk, 2, lang), label: 'Cpk', sub: sub('Cp', r.Cp) },
          { modifier: '', value: fmt(r.Ppk, 2, lang), label: 'Ppk', sub: null },
        ];
      },
      get stats() {
        const r = analysisOf(this)?.result;
        if (!r) return [];
        const ppm = r[PPM_FIELD[this.settings.ppmBasis]];
        const lang = ctx.i18n.getLanguage();
        return [
          { label: ctx.i18n.t('dashboard.capabilityPpm'), value: fmt(ppm, 0, lang) },
          { label: 'n', value: fmt(r.n, 0, lang) },
        ];
      },
      /** Die Histogramm-Konfiguration; null ohne Ergebnis oder ausgeblendet. */
      get chart() {
        const r = analysisOf(this)?.result;
        if (!r || !this.settings.showChart) return null;
        const density = densityCurve(r, '');
        return {
          data: inputValues(this.model, sourceColumns(ctx.source)),
          allowLogX: true,
          showNormalCurve: r.evaluation === 'normal',
          densityCurves: density ? [density] : [], // always set: chart updates merge, a missing key would keep the last curve
          barColor: 'var(--color-accent)',
          normalCurveColor: 'var(--color-info)',
          moduleRefLines: specRefLines(r, (key) => ctx.i18n.t(key)),
          xLabel: this.t('histogramXLabel'),
          yLabel: this.t('histogramYLabel'),
          showTitle: false, showXLabel: false, showYLabel: false,
          showXTicks: false, showYTicks: false, showLegend: false,
        };
      },
    };
  },
});
