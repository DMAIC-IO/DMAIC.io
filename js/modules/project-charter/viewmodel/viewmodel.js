/**
 * D.Mike — Project charter: Viewmodel.
 *
 * Projektdaten, Eignung, Problembeschreibung (Widget `rich-text`), Ziele, Nutzen,
 * Freigabe und Organigramm. Daten und
 * Kommandos liegen im Model (domain/model.js), die API entsteht aus
 * dessen Schema. Die Oberfläche setzt sich aus view-Teilen zusammen (Ziele,
 * Organigramm, Stil-Panel); Umsortieren und Umhängen laufen über die Gesten
 * in interaction/. Rückgängig und Wiederholen übernimmt der Verlauf des Kerns.
 */
import { createModule } from '../../../core/template-module.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { goalRowGesture } from '../interaction/goals.js';
import { orgNodeGesture } from '../interaction/org-node.js';
import { orgExportConfig } from '../io/export.js';
import { UiState } from './state.js';
import { approvalView } from './approval.js';
import { resolveExampleDates } from './example.js';
import { goalsView } from './goals.js';
import { headerView } from './header.js';
import { orgView } from './org.js';
import { styleView } from './style.js';
import { tableExportsView } from './table-exports.js';

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  gestures: [
    orgNodeGesture({ handle: '.pc__org-node' }),
    goalRowGesture({ handle: '.pc__goal-grip' }),
  ],

  beforeLoadExample: resolveExampleDates,

  view: [headerView, approvalView, goalsView, orgView, styleView, tableExportsView],

  /** @type {import('./state.types.js').ProjectCharterExports} */
  exports: {
    fileName() { return this.t('exportFileName'); },
    image() {
      // Ohne Knoten gibt es nichts zu zeichnen: keine Datei (wie im alten Modul).
      if (!this.model.orgChart.length) return null;
      return this.chartSVG('node-diagram', orgExportConfig(this.model, {
        heights: this.state.heights,
        collapsed: this.state.collapsed,
        cssVars: (vars) => this.cssVars(vars),
      }));
    },
  },
});
