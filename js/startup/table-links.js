/**
 * D.Mike — Linked tables startup concern.
 * Keeps linked worksheet columns current (core/table-link/link-sync.js) for
 * the app lifetime. Writes through the agent surface as a kernel service.
 */
import { createStartup } from '../core/create-startup.js';
import { installTableLinks } from '../core/table-link/link-sync.js';

export default createStartup({
  id: 'table-links',

  run({ stateManager, eventBus, i18n, workspace, instances, moduleRegistry, moduleResources }) {
    installTableLinks({ stateManager, eventBus, i18n, workspace, instances, moduleRegistry, moduleResources });
  },
});
