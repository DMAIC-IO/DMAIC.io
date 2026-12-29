/**
 * D.Mike — SIPOC-Kachel
 *
 * „Wie ist der Prozess gerahmt?“ — kompaktes Fünf-Spalten-Brett mit der
 * Anzahl und den ersten Einträgen je Spalte; leere Spalten sind als Lücke
 * markiert. Eine Kachel je Instanz; Quelle und Kopien über den Host.
 * Form: createTile (core/template-tile.js); Einstellungen in settings.js,
 * Markup in resources/tile.html.
 */

import { createTile } from '../../../core/template-tile.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { columnSummary } from '../domain/summary.js';
import { Settings } from './settings.js';
import summaryWidget from './summary-widget.js';

const tile = createTile({
  descriptor,
  Model: State,
  Settings,
  size: { defaultW: 6, defaultH: 10, minW: 4, minH: 6 },
  titlePrefix: 'SIPOC',

  /** @type {import('./settings.types.js').SipocTileViewFn} */
  view() {
    return {
      get summary() {
        return {
          empty: !this.model.hasContent(),
          columns: columnSummary(this.model, this.settings.topN),
        };
      },
    };
  },
});

export default { ...tile, widgets: { summary: summaryWidget }, previewWidgetId: 'sipoc.summary' };
