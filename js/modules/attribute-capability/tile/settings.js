/**
 * D.Mike — Tile of the attribute capability: settings.
 */
import { defineSettings, boolean } from '../../../core/model.js';

export const Settings = defineSettings({
  showChart: boolean({ default: true }),
});
