import { readItem, writeItem } from './local-store.js';
import { mergeSettings } from './merge-settings.js';

const SETTINGS_REVISION = '_dmikeSettingsImport';

/**
 * Read the browser's regular settings and the revision, if any, they already
 * incorporate. A copied preference from another namespace has no local revision.
 * @param {string} namespace
 * @returns {{revision: number, value: object|null}}
 */
export function readBrowserSettings(namespace) {
  try {
    const stored = JSON.parse(readItem(`${namespace}settings`));
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      const { [SETTINGS_REVISION]: stamp, ...value } = stored;
      const revision = stamp?.namespace === namespace && Number.isSafeInteger(stamp.revision) ? stamp.revision : 0;
      return { revision, value };
    }
  } catch { /* unreadable settings can be replaced */ }
  return { revision: 0, value: null };
}

/**
 * Combine committed import settings with ordinary edits made by a tab that
 * has not observed the import. The captured browser base identifies its delta.
 * @param {string} namespace
 * @param {import('./storage-adapter.js').ImportedSettings|null} imported
 * @returns {{revision: number, value: object|null}}
 */
export function readRevisionedSettings(namespace, imported) {
  const browser = readBrowserSettings(namespace);
  if (!imported || browser.revision >= imported.revision) return browser;
  return { revision: imported.revision, value: browser.value === null
    ? imported.value : mergeSettings(imported.browserBase, browser.value, imported.value) };
}

/**
 * Persist a regular settings edit synchronously, with the imported revision
 * incorporated into the value. The revision is storage-only metadata.
 * @param {string} namespace
 * @param {import('./storage-adapter.js').ImportedSettings|null} imported
 * @param {object} base
 * @param {object} value
 * @returns {boolean}
 */
export function writeRevisionedSettings(namespace, imported, base, value) {
  const { revision, value: stored } = readRevisionedSettings(namespace, imported);
  const settings = mergeSettings(base, value, stored);
  const data = revision ? { ...settings, [SETTINGS_REVISION]: { namespace, revision } } : settings;
  return writeItem(`${namespace}settings`, JSON.stringify(data));
}
