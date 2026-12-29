import { requestOfflineFiles, waitForOfflineWorker } from '../../core/service-worker.js';

/**
 * Wire the footer's optional download to the active worker. Without a worker,
 * the same control can prefetch the resources usable in the open tab.
 * @param {object} options
 * @param {import('../../core/i18n.js').I18n} options.i18n
 * @param {import('../../core/event-bus.js').EventBus} options.eventBus
 * @param {Promise<ServiceWorkerRegistration|null>} options.registration
 * @param {() => Promise<void>} options.prepareTab
 */
export async function initOfflineFooter({ i18n, eventBus, registration, prepareTab }) {
  const button = /** @type {HTMLButtonElement|null} */ (document.getElementById('footer-offline'));
  const status = document.getElementById('footer-offline-status');
  const controls = document.getElementById('footer-offline-controls');
  if (!button || !status || !controls) return;
  controls.hidden = false;

  const workerRegistration = await registration;
  await waitForOfflineWorker(workerRegistration);
  let worker = null;
  let state = 'checking';

  const canDownload = () => ['start', 'startTab', 'retry'].includes(state);
  const render = () => {
    const actionable = canDownload();
    button.hidden = state === 'checking';
    button.tabIndex = actionable ? 0 : -1;
    button.setAttribute('aria-disabled', String(!actionable));
    if (!button.hidden) button.textContent = i18n.t(`footer.offline.${state}`);
    status.textContent = state === 'retry' ? i18n.t('footer.offline.failed')
      : actionable || state === 'checking' ? '' : i18n.t(`footer.offline.${state}`);
  };

  const checkWorker = async () => {
    const current = workerRegistration?.active ?? null;
    worker = current;
    state = current ? 'checking' : 'startTab';
    render();
    if (!current) return;
    const ready = await requestOfflineFiles(current, 'offline-status');
    if (worker !== current || state !== 'checking') return;
    state = ready ? 'ready' : 'start';
    render();
  };

  button.addEventListener('click', async () => {
    if (!canDownload()) return;
    const current = worker;
    state = 'downloading';
    render();
    try {
      if (current) {
        const ready = await requestOfflineFiles(current, 'offline-download');
        if (worker !== current) return;
        state = ready ? 'ready' : 'retry';
      } else {
        await prepareTab();
        if (worker !== current) return;
        state = 'tabReady';
      }
    } catch {
      if (worker !== current) return;
      state = 'retry';
    }
    render();
  });
  eventBus.on('language:changed', render);
  if (workerRegistration) {
    navigator.serviceWorker.addEventListener('controllerchange', checkWorker);
    window.addEventListener('online', () => { void workerRegistration.update().catch(() => {}); });
  }
  await checkWorker();
}
