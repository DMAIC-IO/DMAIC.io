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
import { prepareProjectImport, ImportError, importErrorText } from '../../core/import-file.js';
import { createImportBudget } from '../../core/import-limits.js';
import { importLimitProfile } from '../../core/import-limit-profiles.js';
import { downloadJSON, exportAllProjects, exportStamp, notifyExported, notifyExportFailed } from '../../core/export-all.js';

export { exportStamp };

/**
 * @param {object} kernel - { stateManager, eventBus, i18n }
 * @param {object} ui - { dialog, notify }
 * @param {import('../../core/import-limits.js').ImportLimits} [projectImportLimits]
 */
export function initActionButtons({ stateManager, eventBus, i18n }, { dialog, notify }, projectImportLimits) {
  initFullscreen();
  initExportImport({ stateManager, eventBus, i18n }, { dialog, notify }, projectImportLimits);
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

function initExportImport({ stateManager, eventBus, i18n }, { dialog, notify }, projectImportLimits) {
  const exportBtn = document.getElementById('export-btn');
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

  initProjectImport({ stateManager, eventBus, i18n, notify }, projectImportLimits);

  // Ctrl+S — export all projects as JSON (configurable via shortcut registry)
  document.addEventListener('keydown', async (e) => {
    if (shortcutRegistry.matches(e, 'global.exportProject')) {
      e.preventDefault();
      await exportAllProjects({ stateManager, eventBus, i18n, notify });
    }
  });
}

function initProjectImport({ stateManager, eventBus, i18n, notify }, limits) {
  const importBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('import-btn'));
  const input = /** @type {HTMLInputElement|null} */ (document.getElementById('import-file-input'));
  const progress = /** @type {HTMLProgressElement|null} */ (document.getElementById('project-import-progress'));
  const cancel = /** @type {HTMLButtonElement|null} */ (document.getElementById('project-import-cancel'));
  const controls = document.getElementById('project-import-controls');
  const status = document.getElementById('project-import-status');
  if (!input || !importBtn || !progress || !cancel || !controls || !status) return;
  /** @type {'idle'|'preparing'|'committing'} */
  let stage = 'idle';
  /** @type {AbortController|null} */
  let current = null;
  let statusKey = '';

  function renderStatus() {
    status.textContent = statusKey ? i18n.t(statusKey) : '';
  }

  function showStage(next, key = '') {
    const restoreFocus = document.activeElement === cancel && next === 'idle';
    stage = next;
    statusKey = key;
    controls.hidden = next === 'idle';
    cancel.hidden = next !== 'preparing';
    importBtn.disabled = next !== 'idle';
    status.classList.toggle('dmike-sr-only', next === 'idle');
    status.parentElement.classList.toggle('import-feedback--active', next !== 'idle');
    if (restoreFocus) importBtn.focus();
    renderStatus();
  }

  eventBus.on('language:changed', renderStatus);
  importBtn.addEventListener('click', () => input.click());
  cancel.addEventListener('click', () => { if (stage === 'preparing') current?.abort(); });

  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || stage !== 'idle') return;
    const controller = new AbortController();
    current = controller;
    const { signal } = controller;
    progress.removeAttribute('value');
    showStage('preparing', 'app.importPreparing');
    let completed = false;
    let cancelled = false;
    try {
      const expectedProject = stateManager.captureProjectImport();
      const project = importLimitProfile('project');
      const all = importLimitProfile('all');
      // Both export types use .json. The worker selects the exact profile once it knows the envelope.
      const fileBytes = project.fileBytes === undefined || all.fileBytes === undefined
        ? undefined : Math.max(project.fileBytes, all.fileBytes);
      const prepared = await prepareProjectImport(file, {
        budget: createImportBudget(limits ?? { fileBytes }, { signal }),
        profiles: limits ? undefined : { project, all },
        signal,
        onProgress: ({ readBytes, totalBytes }) => {
          if (totalBytes > 0) progress.value = readBytes * progress.max / totalBytes;
        },
      });
      const { data, multi, fileVersion } = prepared;
      const sourceMM = stripPatch(fileVersion);
      const targetMM = stripPatch(VERSION);
      const migrated = sourceMM !== targetMM;
      await stateManager.importPrepared(prepared, {
        expectedProject,
        signal,
        onCommitting: () => showStage('committing', 'app.importCommitting'),
      });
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
      completed = true;
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      cancelled = err instanceof ImportError && err.code === 'cancelled';
      if (!cancelled) {
        console.error('[import]', err);
        notify(importErrorText(err, i18n), 'error');
      }
    } finally {
      current = null;
      if (!completed) showStage('idle', cancelled ? 'app.importError.cancelled' : '');
      if (cancelled) notify(i18n.t('app.importError.cancelled'), 'warning');
    }
  });
}
