/**
 * D.Mike — Frame · Header action buttons (action-buttons.js)
 * Fullscreen toggle (#fullscreen-btn + icon swap) and Export/Import
 * (#export-btn / #import-btn / #import-file-input, single vs multi-project,
 * migration sessionStorage flag, Ctrl+S export). `downloadJSON` and
 * `exportAllProjects` now live in `core/export-all.js` (a second consumer —
 * the API consent gate — needed them too).
 * Moved verbatim from app.js (no behavior change).
 */
import { stripPatch }      from '../../core/version-utils.js';
import { VERSION }         from '../../core/version.js';
import { shortcutRegistry } from '../../core/shortcut-registry.js';
import { buildExportScopeDialog } from '../../dialogs/export-scope/export-scope.js';
import { prepareProjectImport, importErrorText } from '../../core/import-file.js';
import { createImportBudget } from '../../core/import-limits.js';
import { downloadJSON, exportAllProjects, exportStamp, notifyExported, notifyExportFailed } from '../../core/export-all.js';

export { exportStamp };

/** @param {object} kernel - { stateManager, eventBus, i18n }  @param {object} ui - { dialog, notify } */
export function initActionButtons({ stateManager, eventBus, i18n }, { dialog, notify }) {
  initFullscreen();
  initExportImport({ stateManager, eventBus, i18n }, { dialog, notify });
}

function initFullscreen() {
  const btn = document.getElementById('fullscreen-btn');
  const iconEnter = document.getElementById('fullscreen-icon-enter');
  const iconExit = document.getElementById('fullscreen-icon-exit');
  if (!btn) return;

  function updateIcon() {
    const isFs = Boolean(document.fullscreenElement);
    iconEnter.style.display = isFs ? 'none' : '';
    iconExit.style.display = isFs ? '' : 'none';
  }

  btn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });

  document.addEventListener('fullscreenchange', updateIcon);
}

function initExportImport({ stateManager, eventBus, i18n }, { dialog, notify }) {
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');
  const importInput = /** @type {HTMLInputElement|null} */ (document.getElementById('import-file-input'));

  const exportScopeDialog = buildExportScopeDialog({ i18n, eventBus });

  exportBtn?.addEventListener('click', async () => {
    if (stateManager.hasSecondVersion()) {
      await exportAllProjects({ stateManager, eventBus, i18n, notify });
      return;
    }
    const projects = stateManager.getProjects();
    const hasMultiple = projects.length > 1;

    if (!hasMultiple) {
      // Single project — export directly
      let json;
      try { json = stateManager.exportJSON(); } catch (err) { notifyExportFailed({ i18n, notify }, err); return; }
      const name = (stateManager.get('projectMeta.name') ?? 'projekt').replace(/[^a-z0-9_-]/gi, '_');
      downloadJSON(json, `${name}_${exportStamp()}.json`);
      eventBus.emit('project:exported');
      notifyExported({ stateManager, i18n, notify });
      return;
    }

    // Multiple projects — choose scope via dialog
    const scope = await exportScopeDialog.open(dialog, { projectCount: projects.length }, {
      confirmLabel: i18n.t('app.export'),
    });
    if (scope === null) return; // cancelled
    const date = exportStamp();
    if (scope === 'all') {
      let json;
      try { json = await stateManager.exportAllJSON(); } catch (err) { notifyExportFailed({ i18n, notify }, err); return; }
      downloadJSON(json, `qprovement_alle_projekte_${date}.json`);
    } else {
      let json;
      try { json = stateManager.exportJSON(); } catch (err) { notifyExportFailed({ i18n, notify }, err); return; }
      const name = (stateManager.get('projectMeta.name') ?? 'projekt').replace(/[^a-z0-9_-]/gi, '_');
      downloadJSON(json, `${name}_${date}.json`);
    }
    eventBus.emit('project:exported');
    notifyExported({ stateManager, i18n, notify });
  });

  importBtn?.addEventListener('click', () => importInput?.click());

  importInput?.addEventListener('change', async () => {
    const file = importInput.files[0];
    if (!file) return;
    try {
      const expectedProject = stateManager.captureProjectImport();
      const prepared = await prepareProjectImport(file, { budget: createImportBudget({}) });
      const { data, multi, fileVersion } = prepared;
      const sourceMM = stripPatch(fileVersion);
      const targetMM = stripPatch(VERSION);
      const migrated = sourceMM !== targetMM;
      await stateManager.importPrepared(prepared, { expectedProject });
      if (multi) {
        notify(i18n.t('app.importAllSuccess', { count: data.projects.length }), 'success');
      } else {
        notify(i18n.t('app.import'), 'success', 'status.ok');
      }
      if (migrated) {
        // Persist across the upcoming reload — toast is wiped otherwise.
        try {
          sessionStorage.setItem('dmike_import_migrated', JSON.stringify({ from: sourceMM, to: targetMM }));
        } catch { /* only the notice is missing */ }
      }
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      console.error('[import]', err);
      notify(importErrorText(err, i18n), 'error');
    }
    importInput.value = '';
  });

  // Ctrl+S — export all projects as JSON (configurable via shortcut registry)
  document.addEventListener('keydown', async (e) => {
    if (shortcutRegistry.matches(e, 'global.exportProject')) {
      e.preventDefault();
      await exportAllProjects({ stateManager, eventBus, i18n, notify });
    }
  });
}
