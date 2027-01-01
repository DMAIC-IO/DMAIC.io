/**
 * D.Mike — Arbeitsblatt: UI-State (viewmodel/state.js)
 *
 * Flüchtiger Zustand der Oberfläche, nicht gespeichert: Inline-Umbenennen
 * eines Reiters, Kontextmenü der Reiter, Exportmenü der Werkzeugleiste,
 * Entwurf des Formel-Editors samt offenem Funktionsmenü, die Zeilen der
 * Rollenbestätigung vor dem Diagrammvorschlag und die Spalten der Rückfrage
 * vor einem Import oder Einfügen, bei dem Texte wegfallen, sowie die Blätter
 * einer Datei, aus denen der Import wählen lässt.
 */
import { defineState, text, number, boolean, oneOf, object, list } from '../../../core/model.js';

const cellTarget = object({
  sheetId: text(), columnId: text(), row: number({ integer: true, min: 0 }),
}, { nullable: true });

const point = () => number({ default: 0 });

export const UiState = defineState({
  /** Reiter, dessen Name gerade inline bearbeitet wird. */
  renamingSheetId: text({ nullable: true }),
  /** Entwurf des Namens beim Inline-Umbenennen. */
  renameDraft: text(),
  /** Offenes Kontextmenü eines Reiters (Blatt und Mausposition). */
  tabMenu: object({ sheetId: text(), x: point(), y: point() }, { nullable: true }),
  /** Exportmenü der Werkzeugleiste offen. */
  exportOpen: boolean(),
  importStage: oneOf(['idle', 'preparing', 'committing'], { default: 'idle' }),
  importProgress: number({ min: 0, max: 100, nullable: true }),
  importCancelled: boolean(),
  /** Zielzelle des offenen Formel-Editors. */
  formulaTarget: cellTarget,
  /** Text im Formel-Editor. */
  formulaText: text(),
  /** Offenes Funktionsmenü im Formel-Editor (id des Eintrags) und seine Lage. */
  formulaMenu: text({ nullable: true }),
  formulaMenuTop: point(),
  formulaMenuLeft: point(),
  /**
   * Auswahl, die das Raster gerade zeigt (Ereignis `datagrid-selection`), und
   * ihr Blatt: die Statuszeile folgt ihr sofort; das Model (`gridView`)
   * bekommt sie entprellt.
   */
  liveSelectionSheetId: text({ nullable: true }),
  liveSelection: object({
    startCol: number(), startRow: number(), endCol: number(), endRow: number(),
    activeCol: number(), activeRow: number(),
  }, { nullable: true }),
  /** Projekt abgeschlossen (Nur-Lesen), geführt über `project:status-changed`. */
  projectCompleted: boolean(),
  /** Zeilen der Rollenbestätigung vor dem Diagrammvorschlag. */
  roleDraft: list(object({
    columnId: text(), name: text(), type: text(), role: text(),
    options: list(object({ value: text(), label: text() })),
  })),
  /** Columns of an import or a paste whose type drops or changes texts, for the question before it. */
  lossDraft: list(object({
    column: number(), name: text(), typeLabel: text(), lost: text(), changed: text(), asText: boolean(),
  })),
  /** What the file holds and the sheet does not, a sentence each, for the same question. */
  skippedDraft: list(text()),
  /** Sheets of a file with more than one, for the question which to import. */
  sheetDraft: list(object({ value: text(), label: text() })),
  /** The sheet picked in that question (`value` of its entry). */
  sheetPicked: text(),
}, {
  drop: [
    'renamingSheetId', 'renameDraft', 'tabMenu', 'exportOpen', 'formulaTarget', 'formulaText',
    'formulaMenu', 'formulaMenuTop', 'formulaMenuLeft', 'liveSelectionSheetId', 'liveSelection',
    'projectCompleted', 'roleDraft', 'lossDraft', 'skippedDraft', 'sheetDraft', 'sheetPicked',
    'importStage', 'importProgress', 'importCancelled',
  ],
});
