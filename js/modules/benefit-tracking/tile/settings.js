/**
 * D.Mike — Benefit tracking tile: settings.
 */
import { defineSettings, boolean } from '../../../core/model.js';

export const Settings = defineSettings({
  showSoft: boolean({ default: false }),
});
