/**
 * D.Mike — Storage notice startup concern.
 * One standing notice while the browser does not store changes, and one while
 * another tab's version of the open project is stored. Both stay until their
 * cause is gone (`storage:status` of the StateManager).
 */
import { createStartup } from '../core/create-startup.js';
import { exportAllProjects } from '../core/export-all.js';

export default createStartup({
  id: 'storage-notice',

  run({ stateManager, eventBus, i18n, notify }) {
    const t = (key) => i18n.t(`app.storage.${key}`);
    /** @type {Element[]} */
    let shown = [];

    const keep = async () => {
      try { await stateManager.keepThisVersion(); } catch (err) {
        console.error('[storage-notice]', err);
        notify(t(/** @type {any} */ (err).code === 'partlyLoaded' ? 'keepPartlyLoaded' : 'keepFailed'), 'error', null, { duration: 10000 });
      }
    };
    const exportAll = () => exportAllProjects({ stateManager, eventBus, i18n, notify });
    const reload = () => { stateManager.prepareReload(); location.reload(); };

    const render = () => {
      for (const toast of shown) toast.remove();
      shown = [];
      const { unsaved, conflict, restorable } = stateManager.getStorageStatus();
      const resolving = stateManager.hasProjectConflict?.();
      if (unsaved && !resolving) {
        shown.push(notify(t(restorable ? 'restorable' : 'notSaved'), 'error', 'status.warning', {
          persistent: true,
          actions: [...(restorable ? [{ label: t('reload'), onClick: reload }] : []), { label: i18n.t('app.export'), onClick: exportAll }],
        }));
      }
      if (conflict && !resolving) {
        const message = conflict === 'changed' && stateManager.supportsRevisionedWrites ? 'draftConflict' : conflict;
        shown.push(notify(t(message), 'warning', 'status.warning', {
          persistent: true,
          actions: [
            { label: t(conflict === 'deleted' ? 'discard' : 'reload'), onClick: reload },
            stateManager.supportsRevisionedWrites
              ? { label: i18n.t('app.export'), onClick: exportAll }
              : { label: t('keep'), onClick: keep },
          ],
        }));
      }
    };

    eventBus.on('storage:status', render);
    eventBus.on('project:conflict', render);
    eventBus.on('language:changed', render);
    render();

    // The last chance: these edits exist only in this page.
    window.addEventListener('beforeunload', (e) => {
      if (stateManager.hasUnsavedEdits()) e.preventDefault();
    });
  },
});
