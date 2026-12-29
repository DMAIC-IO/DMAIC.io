/**
 * D.Mike — Cross-version import prompt startup concern.
 * Offers to take over data from an older D.Mike version on the same domain,
 * but only on a fresh install and only if the prompt was not already dismissed.
 */
import { createStartup } from '../core/create-startup.js';
import { importFromVersion } from '../core/cross-version-import.js';
import { buildCrossVersionImportDialog } from '../dialogs/cross-version-import/cross-version-import.js';
import { importErrorText } from '../core/import-file.js';
import { writeItem } from '../core/storage/local-store.js';
import { CROSS_VERSION_DISMISSED_KEY, findCrossVersionSource } from './cross-version-guard.js';

export { CROSS_VERSION_DISMISSED_KEY };

export default createStartup({
  id: 'cross-version-prompt',

  async run({ stateManager, dialog, notify, i18n, eventBus }) {
    const source = await findCrossVersionSource({ stateManager });
    if (!source) return;
    const importDialog = buildCrossVersionImportDialog({ i18n, eventBus });

    importDialog.open(dialog, { source }, {
      confirmLabel: i18n.t('crossVersion.takeover'),
      cancelLabel: i18n.t('crossVersion.dismiss'),
      onConfirm: async () => {
        try {
          // _isFreshInstall guard above guarantees this is the auto-created
          // empty placeholder project. Capture its id so we can replace it
          // with the migrated projects instead of leaving both behind.
          const placeholderId = stateManager.getActiveProjectId();

          const skipped = await importFromVersion(source, stateManager);

          const imported = stateManager.getProjects().filter(p => p.id !== placeholderId);
          if (imported.length > 0) {
            await stateManager.switchProject(imported[0].id);
            await stateManager.deleteProject(placeholderId);
          }

          writeItem(CROSS_VERSION_DISMISSED_KEY, '1');
          notify(i18n.t('crossVersion.success'), 'success');
          if (skipped.length) {
            // Shown after the reload, see migration-notice.js.
            try { sessionStorage.setItem('dmike_import_migrated', JSON.stringify({ skipped })); } catch { /* only the notice is missing */ }
          }
          setTimeout(() => location.reload(), 800);
        } catch (err) {
          console.error('[cross-version]', err);
          notify(importErrorText(err, i18n), 'error');
          return false;
        }
      },
    }).then(result => {
      if (result === null) writeItem(CROSS_VERSION_DISMISSED_KEY, '1');
    });
  },
});
