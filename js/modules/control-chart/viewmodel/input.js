/**
 * D.Mike — Regelkarte für Variablen: view-Teil Eingabe.
 *
 * Kartentyp (über das Model-Kommando `setChartType`, das die Untergruppe
 * klemmt), Sichtbarkeit der Untergruppengröße, Stufenwarnung,
 * Phase-II-Abzeichen und -Knopf, Regelliste mit Klappzustand. Die Felder
 * selbst binden `x-field`/`x-model` im Template.
 */
import { CHART_TYPES, NELSON_RULES } from '../../../engines/control-chart-engine.js';
import { pointLabels } from '../../../core/point-labels.js';
import { frozenInUse } from '../domain/analyze.js';
import { otherAnnotatedSizes, hasOtherColumnAnnotations } from '../domain/annotations.js';

/** @typedef {import('../domain/analyze.js').Analysis} Analysis */
/** @typedef {{ id: number }} Rule */

/** @type {import('./state.types.js').ControlChartViewFn} */
export function inputView(ctx) {
  /** Globale Texte (Regeln). */
  const gt = (/** @type {string} */ key, /** @type {object} */ params) => ctx.i18n.t(key, params);
  return {
    /** Optionen der Kartentyp-Auswahl, in der Reihenfolge der Engine. */
    get chartTypes() {
      return CHART_TYPES.map((c) => ({ value: c.id, label: this.t(`type_${c.id}`), selected: c.id === this.model.chartTypeId }));
    },
    /**
     * Wechselt den Kartentyp über das Kommando des Models (klemmt die Untergruppe).
     * @param {Event} event
     */
    chartTypeChanged(event) {
      this.model.setChartType({ chartTypeId: /** @type {any} */ (event.target).value });
    },
    /** Die Untergruppengröße wirkt (X̄-R, X̄-S). */
    get showSubgroup() {
      return /** @type {string[]} */ (this.activeParams).includes('subgroupSize');
    },
    /** Warnung bei Stufengrenzen mitten in einer Untergruppe; sonst leer. */
    get stagesWarning() {
      /** @type {Analysis|null} */
      const a = this.analysis;
      if (a?.status !== 'ok' || a.misaligned.length === 0) return '';
      return this.t('stagesSplitSubgroup', { stages: a.misaligned.join(', '), n: a.n });
    },
    /** Note on the stage column: it wins over typed boundaries, or it cannot be read; empty otherwise. */
    get stageColumnNote() {
      /** @type {Analysis|null} */
      const a = this.analysis;
      if (!this.model.stageRef || a?.status !== 'ok') return '';
      if (!a.stageColumn) return this.t('stageColumnUnreadable');
      return this.model.stagesText.trim() ? this.t('stageColumnWins') : '';
    },
    /** Note that the label column gives no label; empty otherwise. */
    get labelColumnNote() {
      if (!this.model.labelRef || this.analysis?.status !== 'ok') return '';
      return pointLabels(ctx.source, this.model.columnRef, this.model.labelRef, ctx.i18n.getLanguage()) ? '' : this.t('labelColumnUnreadable');
    },
    /** Frozen limits are in use right now (not just stored). */
    get frozenInUse() { return frozenInUse(this.model, this.analysis); },
    /** Phase I/II badge; names what the computation uses. */
    get phase2Badge() {
      return this.frozenInUse
        ? { text: this.t('phase2_frozen'), cls: 'control-chart__phase2-badge--frozen', icon: 'action.lock' }
        : { text: this.t('phase2_live'), cls: '', icon: 'action.unlock' };
    },
    /** Note on stored limits that do not apply now; empty otherwise. */
    get phase2Inactive() {
      const fl = this.model.frozenLimits;
      if (!fl || this.frozenInUse) return '';
      return this.t('phase2_inactive', { type: this.t(`tile.typeLabel_${fl.chartTypeId}`), n: fl.subgroupSize });
    },
    /** Note that frozen limits win over the historical values; empty otherwise. */
    get historicalInactive() {
      const set = this.model.historicalMean !== null || this.model.historicalSigma !== null;
      return set && this.frozenInUse ? this.t('historicalInactive') : '';
    },
    /** Text und Klasse des Phase-II-Knopfs. */
    get phase2Button() {
      if (!this.model.frozenLimits) return { text: this.t('phase2_freeze'), cls: 'btn--primary' };
      return { text: this.t(this.frozenInUse ? 'phase2_unfreeze' : 'phase2_discard'), cls: 'btn--secondary' };
    },
    /** Argument des Phase-II-Knopfs: freigeben mit gespeicherten Grenzen, sonst einfrieren. */
    get phase2Target() {
      return this.model.frozenLimits ? 'false' : 'true';
    },
    /** Note on annotations of other subgroup sizes and columns; empty without any. */
    get otherAnnotations() {
      const sizes = otherAnnotatedSizes(this.model).map((n) => (n === 1 ? `1 (${this.t('tile.typeLabel_i-mr')})` : String(n)));
      return [
        sizes.length > 0 ? this.t('annotationsOtherSize', { sizes: sizes.join(', ') }) : '',
        hasOtherColumnAnnotations(this.model) ? this.t('annotationsOtherColumn') : '',
      ].filter(Boolean).join(' ');
    },
    /** Die Nelson-Regeln der Engine. */
    get nelsonRules() { return NELSON_RULES; },
    /** @param {Rule} rule @returns {string} Kurztext einer Regel */
    ruleShort(rule) { return gt(`common.nelson.${rule.id}.short`); },
    /** @param {Rule} rule @returns {string} Beschreibung einer Regel */
    ruleDesc(rule) { return gt(`common.nelson.${rule.id}.desc`); },
    /** @param {Rule} rule @returns {boolean} die Regel ist angehakt */
    ruleOn(rule) { return /** @type {number[]} */ (this.model.enabledRules).includes(rule.id); },
    /**
     * Kästchen einer Regel; schreibt über das Kommando `toggleRule`.
     * @param {Rule} rule @param {Event} event
     */
    ruleChanged(rule, event) {
      this.model.toggleRule({ ruleId: /** @type {any} */ (rule.id), on: /** @type {HTMLInputElement} */ (event.target).checked });
    },
    /** Klappt die Regelliste; kein Zustand der Rechnung. */
    toggleNelson() { this.state.nelsonCollapsed = !this.state.nelsonCollapsed; },
    get nelsonToggleClass() { return this.state.nelsonCollapsed ? 'control-chart__collapsible--collapsed' : ''; },
    get nelsonPanelClass() { return this.state.nelsonCollapsed ? 'field-checks--collapsed' : ''; },
    get nelsonChevron() { return this.state.nelsonCollapsed ? 'nav.expand-right' : 'nav.expand-down'; },
  };
}
