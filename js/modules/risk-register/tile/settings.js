/**
 * D.Mike — Risk register tile: settings.
 */
import { defineSettings, number, boolean } from '../../../core/model.js';

export const Settings = defineSettings({
  showMatrix: boolean({ default: true }),
  topN: number({ integer: true, min: 1, max: 10, default: 5 }),
});
