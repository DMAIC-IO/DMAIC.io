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
  const progress = /** @type {HTMLProgressElement|null} */ (document.getElementById('footer-offline-progress'));
  if (!button || !status || !controls || !progress) return;
  controls.hidden = false;

  const workerRegistration = await registration;
  await waitForOfflineWorker(workerRegistration);
  let worker = null;
  let state = 'checking';
  let percent = null;

  const canDownload = () => ['start', 'startTab', 'retry'].includes(state);
  const renderLabel = () => {
    if (state !== 'downloading') {
      button.textContent = i18n.t(`footer.offline.${state}`);
      return;
    }
    button.textContent = percent === null
      ? i18n.t('footer.offline.progressPending')
      : i18n.t('footer.offline.progress', { percent });
  };
  const render = () => {
    const actionable = canDownload();
    button.hidden = state === 'checking';
    button.tabIndex = actionable ? 0 : -1;
    button.setAttribute('aria-disabled', String(!actionable));
    if (!button.hidden) renderLabel();
    progress.hidden = state !== 'downloading';
    if (percent === null) progress.removeAttribute('value');
    else progress.value = percent;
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
    percent = null;
    render();
    try {
      if (current) {
        const ready = await requestOfflineFiles(current, 'offline-download', (value) => {
          if (worker !== current || state !== 'downloading') return;
          percent = value;
          progress.value = value;
          renderLabel();
        });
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
