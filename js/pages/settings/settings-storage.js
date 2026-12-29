/**
 * D.Mike — settings section "Storage" (settings-storage.js)
 *
 * Lists the data older versions left in this browser and lets the user delete
 * it. The app never deletes old version data on its own; this is the only
 * place that does. The confirm
 * comes from the core (`data-confirm-delete` on the buttons), so the handlers
 * here delete without asking. DOM-free, like settings-api.js, so it is
 * testable without Alpine.
 */
import { findOtherVersions, deleteVersionData, measureVersionBytes } from '../../core/cross-version-import.js';

/** @typedef {import('../../core/cross-version-import.js').OtherVersion} OtherVersion */

/**
 * Build the Alpine data of the section; spread into the settings page's data().
 * @param {object} deps
 * @param {{ t: (key: string, params?: object) => string, getLanguage?: () => string }} deps.i18n
 * @param {(message: string, kind?: string) => void} [deps.notify]
 * @param {() => Promise<OtherVersion[]>} [deps.find]
 * @param {(source: OtherVersion) => Promise<void>} [deps.remove]
 * @param {(source: OtherVersion) => Promise<number>} [deps.measure] bytes a version occupies
 * @returns {object} Alpine data members of the section
 */
export function storageSettingsData({
  i18n, notify, find = findOtherVersions, remove = deleteVersionData, measure = measureVersionBytes,
}) {
  let refreshRun = 0;
  return {
    /** Older versions with data, newest first; `bytes` arrives after measuring. */
    oldVersions: /** @type {Array<OtherVersion & {bytes?: number|null}>} */ ([]),

    /**
     * Re-read the list, e.g. when the tab is opened, then measure each
     * version. A later refresh discards the sizes of an earlier one.
     * @returns {Promise<void>}
     */
    async storageRefresh() {
      const run = ++refreshRun;
      const list = await find();
      if (run !== refreshRun) return;
      this.oldVersions = list;
      const sizes = await Promise.all(list.map((v) => measure(v).catch(() => null)));
      if (run !== refreshRun) return;
      this.oldVersions = list.map((v, i) => ({ ...v, bytes: sizes[i] }));
    },

    /**
     * @param {{projectCount:number, bytes?:number|null}} v
     * @returns {string} "4 Projekte (1,2 MB)"; without a size yet "4 Projekte"
     */
    oldVersionCountText(v) {
      const count = i18n.t('crossVersion.projectsCount', { count: v.projectCount });
      return typeof v.bytes === 'number' ? `${count} (${this.formatBytes(v.bytes)})` : count;
    },

    /**
     * What deleting everything would free; empty until the sizes are measured.
     * @returns {string}
     */
    oldVersionsTotalText() {
      const sized = this.oldVersions.filter((/** @type {{bytes?:number|null}} */ v) => typeof v.bytes === 'number');
      if (sized.length === 0) return '';
      const total = sized.reduce((/** @type {number} */ sum, /** @type {{bytes:number}} */ v) => sum + v.bytes, 0);
      return i18n.t('settings.storageTotal', { size: this.formatBytes(total) });
    },

    /**
     * Bytes in the app language: under 1 KB in B, under 1 MB in KB
     * (one decimal below 10), else MB with one decimal.
     * @param {number} bytes
     * @returns {string}
     */
    formatBytes(bytes) {
      const lang = i18n.getLanguage?.() || 'de';
      const fmt = (/** @type {number} */ n, /** @type {number} */ digits) =>
        n.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
      if (bytes < 1024) return `${fmt(bytes, 0)} B`;
      const kb = bytes / 1024;
      if (kb < 1024) return `${fmt(kb, kb < 10 ? 1 : 0)} KB`;
      return `${fmt(kb / 1024, 1)} MB`;
    },

    /**
     * @param {OtherVersion} source
     * @returns {Promise<void>}
     */
    async deleteOldVersion(source) {
      await this._deleteVersions([source]);
    },

    /** @returns {Promise<void>} */
    async deleteAllOldVersions() {
      await this._deleteVersions(this.oldVersions);
    },

    /**
     * @param {OtherVersion[]} list
     * @returns {Promise<void>}
     */
    async _deleteVersions(list) {
      try {
        for (const source of list) await remove(source);
        notify?.(i18n.t('settings.storageDeleted'), 'success');
      } catch (err) {
        console.error('[settings-storage]', err);
        notify?.(i18n.t('settings.storageDeleteFailed'), 'error');
      }
      await this.storageRefresh();
    },
  };
}
