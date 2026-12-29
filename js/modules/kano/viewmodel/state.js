/**
 * D.Mike — Kano: UI-State.
 *
 * Die VoC→CTx-Bäume des Projekts aus dem letzten Lesen (über
 * `ctx.instances`; je Baum die Instanz, ein Anzeigename und die Kundenstimmen
 * in der Leseform des Baum-Moduls), ob die Verknüpfung eben bewusst gelöst
 * wurde (sperrt die Heilung auf den einzigen Baum) und das Umbenennen eines
 * Reiters. Dazu, was der Dialog „Antworten importieren“ zeigt (`import*`).
 * Je Komponente, nie gespeichert.
 */
import { defineState, list, object, text, boolean, number, oneOf, unchecked } from '../../../core/model.js';

export const UiState = defineState({
  trees: list(object({ instanceId: text(), name: text(), vocs: list(unchecked()) })),
  /** the trees have been read since the view was built */
  treesRead: boolean(),
  unlinked: boolean(),
  renamingRespondentId: text({ nullable: true }),
  renameDraft: text(),
  /** name of the file and of its sheets, the shown sheet */
  importFile: text(),
  importSheets: list(text()),
  importSheet: number(),
  /** columns of the shown sheet, on offer in every select */
  importColumns: list(object({ index: number(), name: text() })),
  /** column that names the respondents; `null` numbers them */
  importRespondent: number({ nullable: true }),
  /** the features with the column of each question */
  importFeatures: list(object({
    key: text(), itemId: text({ nullable: true }), label: text(),
    f: number({ nullable: true }), d: number({ nullable: true }), w: number({ nullable: true }),
  })),
  /** columns were paired by their order alone */
  importGuessed: boolean(),
  /** the answer texts with their level */
  importTexts: list(object({ key: text(), text: text(), count: number(), level: number({ nullable: true }) })),
  importExisting: oneOf(['skip', 'replace', 'add']),
  /** counts the computations of the plan; 0 without a dialog */
  importRev: number(),
}, {
  keep: ['unlinked'],
  drop: [
    'trees', 'treesRead', 'renamingRespondentId', 'renameDraft', 'importFile', 'importSheets', 'importSheet',
    'importColumns', 'importRespondent', 'importFeatures', 'importGuessed', 'importTexts', 'importExisting',
    'importRev',
  ],
});
