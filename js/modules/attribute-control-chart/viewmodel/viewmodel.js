/**
 * D.Mike — Attributive Regelkarte: Viewmodel.
 *
 * Die Ableitung `analysis` des Models rechnet aus Model und Arbeitsblatt;
 * daraus entstehen die Lesefelder (Zahlen) und über Getter Kennzahlen,
 * Marke, Verletzungsliste und die Regelkarte (Widget `control-chart`).
 */
import { createModule } from '../../../core/template-module.js';
import { command, number, text, boolean, date, setFields } from '../../../core/model.js';
import { mergeAnnotation, userNameOf, requireRowKey } from '../../../core/point-annotations.js';
import { todayISO } from '../../../core/local-date.js';
import { requireIndex } from '../../../core/validate.js';
import { getAttributeChartType, ATTRIBUTE_CHART_TYPES, ATTRIBUTE_NELSON_RULES } from '../../../engines/attribute-control-chart-engine.js';
import { columnOptions, columnName } from '../../../core/source-columns.js';
import { pointLabels } from '../../../core/point-labels.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { annotationsOf, storedAnnotationsOf, rowOfPoint, withAnnotation } from '../domain/annotations.js';
import { pointCount, historicalOf, HISTORICAL_FIELD } from '../domain/analyze.js';
import { UiState } from './state.js';
import { kpisOf, badgeOf, violationRowsOf, controlChartOf } from './present.js';

/** Filter eines Spaltenfeldes aus dem Schema (eine Quelle für Picker und Lesefläche). */
const filterOf = (spec) => ({ types: [...spec.types], ...(spec.minCount == null ? {} : { minCount: spec.minCount }) });

/** Name der gelesenen Spalte, `null` ohne Bezug oder Spalte. */
const nameOf = (src, ref) => columnName(src, ref);

/**
 * A refused command: the message in the app language, with the text key.
 * @param {(key: string) => string} t @param {string} param @param {string} hintKey @returns {Error}
 */
const refusal = (t, param, hintKey) => Object.assign(new Error(t(hintKey)), { param, hintKey });

export default createModule({
  descriptor,
  Model: State,
  history: true,
  State: UiState,
  commands: {
    setAnnotation: command({
      params: {
        index: number({ integer: true, min: 0 }),
        row: text({ optional: true }),
        comment: text(),
        date: date({ empty: true, optional: true }),
        user: text({ optional: true }),
      },
      current({ index }) {
        const ann = index == null ? null : annotationsOf(this.model, this.analysis?.rows ?? null)[index];
        return {
          comment: ann?.comment ?? '',
          date: ann ? (ann.date ?? '') : todayISO(),
          user: ann ? (ann.user ?? '') : userNameOf(this._ui?.services?.stateManager),
        };
      },
      run({ index, row, comment, date: day, user }) {
        requireIndex('index', index, pointCount(this.analysis), { existing: true });
        const rows = this.analysis?.rows ?? null;
        // The annotation follows the worksheet row of its point. A named row that is
        // no longer the point's (rows moved while the dialog was open) is rejected.
        const key = row === undefined ? rowOfPoint(this.model, rows, index)
          : requireRowKey(storedAnnotationsOf(this.model), rows, index, row);
        const prev = annotationsOf(this.model, rows)[index];
        const merged = mergeAnnotation(prev, { comment, date: day, user });
        // A new point saved without a comment stores nothing: the prefilled
        // date and user alone never create an entry.
        const keep = !prev && !comment ? null : merged;
        setFields(this.model, withAnnotation(this.model, index, keep, key));
      },
    }),
    freezeLimits: command({
      params: { enabled: boolean() },
      run({ enabled }) {
        const field = HISTORICAL_FIELD[this.model.chartTypeId];
        if (!enabled) {
          if (this.model[field] !== null) setFields(this.model, { [field]: null });
          return;
        }
        const a = this.analysis;
        if (!a?.result) throw refusal(this.t, 'enabled', 'freezeNeedsData');
        if (a.fixed) return;
        setFields(this.model, { [field]: historicalOf(a, this.model.chartTypeId) });
      },
    }),
  },
  /** @type {import('./state.types.js').AttributeControlChartViewFn} */
  view(ctx) {
    /** Globale Texte (Regeln, Punkt- und Regelbeschriftung). */
    const gt = (key, params) => ctx.i18n.t(key, params);
    /** Labels of the plotted points from the label column; null without one or without text. */
    const axisOf = (scope) => pointLabels(ctx.source, scope.model.defectsRef, scope.model.labelRef, ctx.i18n.getLanguage(), scope.analysis?.positions);
    return {
      computed: {
        /** Je Spaltenfeld die wählbaren Spalten `{ key, name }`. */
        pickableColumns() {
          const f = State.schema.fields;
          return Object.fromEntries(['defectsRef', 'sizeRef', 'stageRef', 'labelRef'].map((slot) => [slot, columnOptions(ctx.source, filterOf(f[slot]))]));
        },
      },
      /** Optionen der Kartentyp-Auswahl, eine Quelle mit der Engine. */
      get chartTypes() {
        return ATTRIBUTE_CHART_TYPES.map((c) => ({ value: c.id, label: this.t(`type_${c.id}`), selected: c.id === this.model.chartTypeId }));
      },
      get requiresSampleSize() { return Boolean(getAttributeChartType(this.model.chartTypeId)?.requiresSampleSize); },
      get requiresConstantN() { return Boolean(getAttributeChartType(this.model.chartTypeId)?.requiresConstantN); },
      get typeHint() { return this.t(`typeHint_${this.model.chartTypeId}`); },
      get isC() { return this.model.chartTypeId === 'c'; },
      get isU() { return this.model.chartTypeId === 'u'; },
      get isFraction() { return HISTORICAL_FIELD[this.model.chartTypeId] === 'historicalP'; },
      /** Is a historical value set for the chart type? */
      get frozen() { return this.model[HISTORICAL_FIELD[this.model.chartTypeId]] !== null; },
      /** Argument of the freeze button, as text: Alpine drops an attribute bound to `false`. */
      get freezeTarget() { return this.frozen ? 'false' : 'true'; },
      get freezeText() { return this.t(this.frozen ? 'unfreeze' : 'freeze'); },
      get centerFor() { return this.t(this.kpis?.fixed ? 'statCenterFixed' : `statCenterFor_${this.model.chartTypeId}`); },
      /** Note on the stage column: it wins over typed boundaries, or it cannot be read; empty otherwise. */
      get stageColumnNote() {
        if (!this.model.stageRef || !this.kpis) return '';
        if (!this.analysis.stageColumn) return this.t('stageColumnUnreadable');
        return this.model.stagesText.trim() ? this.t('stageColumnWins') : '';
      },
      /** Note that the label column gives no label; empty otherwise. */
      get labelColumnNote() {
        if (!this.model.labelRef || !this.kpis) return '';
        return axisOf(this) ? '' : this.t('labelColumnUnreadable');
      },
      /** " (Stage n)" or the stage name behind the labels of the center line and the limits, empty without stages. */
      get stageHint() { return this.kpis?.stage ? ` (${this.kpis.stageName || this.t('stageN', { n: this.kpis.stage })})` : ''; },
      get kpis() { return kpisOf(this.analysis, ctx.i18n.getLanguage()); },
      get validText() { return this.t('statOf', { total: this.kpis?.valid ?? 0 }); },
      get violationKpiClass() { return this.kpis?.violationCount === 0 ? 'dmike-kpi--good' : 'dmike-kpi--bad'; },
      get badge() { return badgeOf(this.analysis, this.t); },
      get chartTitle() { return this.t(`subchart_${this.model.chartTypeId}`, { col: nameOf(ctx.source, this.model.defectsRef) ?? '' }); },
      /** Alter Schlüssel, unter dem die Regelkarte früher gespeichert wurde. */
      legacyEditKeys: { control: 'control-chart' },
      get controlChart() { return controlChartOf(this.analysis, this.model, this.t, ctx.i18n.getLanguage(), this.kpis ? axisOf(this) : null); },
      get violationRows() { return violationRowsOf(this.analysis, gt, annotationsOf(this.model, this.analysis?.rows ?? null), ctx.i18n.getLanguage()); },
      get violationsHeader() { return `⚑ ${this.t('violationsTitle', { count: this.violationRows.length })}`; },
      get showViolations() { return Boolean(this.kpis) && this.violationRows.length > 0; },
      get showNoViolations() { return Boolean(this.kpis) && this.violationRows.length === 0; },
      get nelsonRules() { return ATTRIBUTE_NELSON_RULES; },
      get nelsonToggleClass() { return this.state.nelsonCollapsed ? 'attr-cc__collapsible--collapsed' : ''; },
      get nelsonPanelClass() { return this.state.nelsonCollapsed ? 'field-checks--collapsed' : ''; },
      get nelsonChevron() { return this.state.nelsonCollapsed ? 'nav.expand-right' : 'nav.expand-down'; },
      /**
       * Opens the annotation dialog of a point; delete only for an existing annotation.
       * @param {{ index: number }} row
       * @returns {Promise<void>}
       */
      openAnnotation(row) {
        const index = row.index;
        const rows = this.analysis?.rows ?? null;
        const key = rowOfPoint(this.model, rows, index);
        return ctx.openDialog('annForm', {
          args: key === null ? { index } : { index, row: key },
          title: this.t('annotationTitle', { idx: index + 1 }),
          confirmLabel: 'modules.attribute-control-chart.annotationSave',
          delete: Object.hasOwn(annotationsOf(this.model, rows), String(index)) ? 'removeAnnotation' : undefined,
        });
      },
      /**
       * Enter or Space on a row opens the dialog.
       * @param {{ index: number }} row @param {KeyboardEvent} event
       */
      onViolationKey(row, event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        this.openAnnotation(row);
      },
      /** Kurztext einer Regel. */
      ruleShort(rule) { return gt(`common.nelsonAttr.${rule.id}.short`); },
      /** Beschreibung einer Regel. */
      ruleDesc(rule) { return gt(`common.nelsonAttr.${rule.id}.desc`); },
      /** Ist die Regel angehakt? */
      ruleOn(rule) { return this.model.enabledRules.includes(rule.id); },
      /** Klappt die Regelliste; kein Zustand der Rechnung. */
      toggleNelson() { this.state.nelsonCollapsed = !this.state.nelsonCollapsed; },
      /** Kästchen einer Regel; der API-Client nutzt das Kommando toggleRule. */
      ruleChanged(rule, event) { this.model.toggleRule({ ruleId: rule.id, on: event.target.checked }); },
    };
  },
});
